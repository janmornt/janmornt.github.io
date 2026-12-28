import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBlogServer } from './server.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'blog-editor-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('../blog', import.meta.url), join(root, 'blog'), {
    recursive: true, filter: path => !/[\\/]images$/.test(path),
  });
  await cp(new URL('../index.html', import.meta.url), join(root, 'index.html'));
  await mkdir(join(root, '.blog-admin/ui'), { recursive: true });
  await writeFile(join(root, '.blog-admin/ui/index.html'), 'local dashboard');
  const repo = {
    head: 'a'.repeat(40),
    async gitState() { return { head: repo.head, clean: true, branch: 'main', originOk: true }; },
    async publish(path, changes, head) {
      assert.equal(path, await realpath(root));
      assert.equal(head, repo.head);
      if (repo.failure) throw new Error('Cannot push.');
      repo.changes = changes;
      repo.head = 'b'.repeat(40);
      return { head: repo.head };
    },
  };
  const server = createBlogServer({ root, vcs: repo });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  async function api(action, data, status = 200, headers = {}) {
    const response = await fetch(base + '/admin/api/' + action, {
      method: data ? 'POST' : 'GET',
      headers: { Origin: base, 'X-Blog-Admin': '1', 'Content-Type': 'application/json', ...headers },
      body: Buffer.isBuffer(data) ? data : JSON.stringify(data),
    });
    const value = await response.json();
    assert.equal(response.status, status, JSON.stringify(value).slice(0, 150));
    return value;
  }
  function draft(fields = {}) {
    return { id: randomUUID(), head: repo.head, updatedAt: '', originalSlug: '',
      slug: 'my-post', date: '2026-12-20', title: 'My post', body: 'Hello', ...fields };
  }
  return { api, base, draft, repo, root };
}

test('editor is local, requires same-origin requests and never serves arbitrary files', async t => {
  const { base, api } = await fixture(t);
  for (const path of ['/', '/blog/', '/admin', '/admin/']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    if (path.startsWith('/admin')) assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  }
  for (const path of ['/.git/config', '/.blog-admin/ui/index.html', '/admin/local/drafts/t.json', '/_astro/..%2F.git/config']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  const wrongHost = request(base + '/', { headers: { Host: 'other.invalid' } });
  wrongHost.end();
  const [res] = await once(wrongHost, 'response');
  assert.equal(res.statusCode, 403);
  res.resume();
  await api('state', undefined, 403, { 'X-Blog-Admin': '' });
  await api('save', {}, 403, { Origin: 'https://other.invalid' });
  await api('save', {}, 403, { Origin: 'null' });
  await api('save', {}, 415, { 'Content-Type': 'text/plain' });
  await api('save', { id: '../x' }, 400);
  const { html } = await api('preview', { title: '<test>', body: '**bold**' });
  assert.match(html, /&lt;test&gt;/);
  assert.match(html, /<strong>bold<\/strong>/);
});

test('saving, editing and discarding drafts uses optimistic versions', async t => {
  const { api, draft, repo } = await fixture(t);
  const { draft: first } = await api('save', draft({ slug: '', title: '' }));
  const { draft: next } = await api('save', { ...first, title: 'hello' });
  assert.notEqual(first.updatedAt, next.updatedAt);
  await api('save', first, 409);
  await api('discard', first, 409);
  await api('publish', { ...first, head: repo.head }, 409);
  await api('publish', { ...next, head: repo.head }, 400);
  assert.deepEqual((await api('state')).drafts, [next]);
  await api('discard', next);
  assert.deepEqual((await api('state')).drafts, []);
  assert.equal(repo.changes, undefined);
});

test('publish only referenced images, keep the draft on failure and reject stale commits', async t => {
  const { api, draft, repo, base } = await fixture(t);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aHkAAAAASUVORK5CYII=', 'base64');
  await api('upload', png, 415, { 'Content-Type': 'image/jpeg' });
  await api('upload', Buffer.from('not a picture'), 415, { 'Content-Type': 'image/png' });
  const { path } = await api('upload', png, 200, { 'Content-Type': 'image/png' });
  const other = await api('upload', Buffer.concat([png, png]), 200, { 'Content-Type': 'image/png' });
  assert.match(path, /^\/blog\/images\/[0-9a-f]{64}\.png$/);
  assert.deepEqual(Buffer.from(await (await fetch(base + path)).arrayBuffer()), png);
  const { draft: saved } = await api('save', draft({ body: '![cat](' + path + ')' }));
  await api('publish', { ...saved, head: 'c'.repeat(40) }, 409);
  repo.failure = true;
  await api('publish', { ...saved, head: repo.head }, 409);
  assert.equal((await api('state')).drafts.length, 1);
  repo.failure = false;
  await api('publish', { ...saved, head: repo.head });
  assert.equal((await api('state')).drafts.length, 0);
  assert.deepEqual(repo.changes[path.slice(1)], png);
  assert.equal(repo.changes[other.path.slice(1)], undefined);
  assert.equal(repo.changes['.blog-admin/posts/my-post.md'], saved.body);
  assert.match(repo.changes['blog/my-post/index.html'], /alt="cat"/);
});

test('avoid silently replacing an existing post or losing another device’s changes', async t => {
  const { api, draft, repo, root } = await fixture(t);
  const { posts: [post] } = await api('state');
  if (!post) return t.skip('No published post in this checkout');
  const { draft: duplicate } = await api('save', draft({ slug: post.slug }));
  await api('publish', { ...duplicate, head: repo.head }, 409);
  const input = draft({ ...post, originalSlug: post.slug });
  const { draft: edit } = await api('save', input);
  await api('save', { ...edit, slug: 'new-url' }, 400);
  await api('remove', { slug: post.slug, head: repo.head }, 409);
  repo.head = 'c'.repeat(40);
  await mkdir(join(root, '.blog-admin/posts'), { recursive: true });
  await writeFile(join(root, '.blog-admin/posts', post.slug + '.md'), 'A newer article');
  await api('publish', { ...edit, head: repo.head }, 409);
  await api('discard', edit);
  await api('remove', { slug: post.slug, head: repo.head });
  assert.equal(repo.changes['blog/' + post.slug + '/index.html'], null);
});

test('the first local save survives a pull, while publication rejects out-of-date article edits', async t => {
  const { api, draft, repo, root } = await fixture(t);
  const { posts: [post] } = await api('state');
  const newPost = draft();
  repo.head = 'c'.repeat(40);
  const { draft: saved } = await api('save', newPost);
  assert.equal(saved.body, newPost.body);
  if (!post) return;
  await mkdir(join(root, '.blog-admin/posts'), { recursive: true });
  await writeFile(join(root, '.blog-admin/posts', post.slug + '.md'), 'Edited on laptop');
  const { draft: edit } = await api('save', draft({ ...post, originalSlug: post.slug, body: 'Edited on PC' }));
  assert.equal(edit.body, 'Edited on PC');
  await api('publish', { ...edit, head: repo.head }, 409);
  assert.equal(repo.changes, undefined);
});

test('an unchanged source can publish after another commit, and parallel writes are rejected', async t => {
  const { api, draft, repo } = await fixture(t);
  const { posts: [post] } = await api('state');
  const input = draft(post ? { ...post, originalSlug: post.slug, title: 'Edited article' } : {});
  const { draft: edit } = await api('save', input);
  repo.head = 'c'.repeat(40);
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const publish = repo.publish;
  repo.publish = async (...args) => {
    started.resolve();
    await finish.promise;
    return publish(...args);
  };
  const pending = api('publish', { ...edit, head: repo.head });
  await Promise.race([started.promise, pending]);
  try {
    await api('discard', edit, 409);
    await api('publish', { ...edit, head: repo.head }, 409);
  } finally {
    finish.resolve();
    await pending;
  }
  assert.equal((await api('state')).drafts.length, 0);
});
