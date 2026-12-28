import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPosts, renderArticle, buildChanges, imagePaths } from './render.mjs';

const site = fileURLToPath(new URL('../', import.meta.url));
const sample = { slug: 'first-post', date: '2026-12-25', title: 'First "post" & more', body: 'Hello **world**.' };

async function apply(root, changes) {
  for (const [path, content] of Object.entries(changes)) {
    const dest = join(root, path);
    if (content === null) {
      await rm(dest, { force: true });
    } else {
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, content);
    }
  }
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'render-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const blog = await readFile(join(site, 'blog/index.html'), 'utf8');
  await apply(root, {
    'index.html': await readFile(join(site, 'index.html'), 'utf8'),
    'blog/index.html': blog.replace(/(<div class="published" [^>]*>)[\s\S]*?(?=<\/div><\/div><\/main>)/, '$1'),
  });
  return root;
}

test('edits retain URL and source, including Markdown formatting. Legacy HTML remains editable', async t => {
  const root = await fixture(t);
  const first = await buildChanges(root, sample);
  assert.deepEqual(await readPosts(root), []); // Building changes has no side effects.
  assert.match(first['index.html'], /First &quot;post&quot; &amp; more/);
  assert.match(first['blog/index.html'], /25 Dec 2026 · 1 min read/);
  assert.match(first['blog/first-post/index.html'], /Hello <strong>world<\/strong>\./);
  delete first['.blog-admin/posts/first-post.md'];
  await apply(root, first);
  assert.deepEqual(await readPosts(root), [sample]);
  const edited = { ...sample, title: '$& <hello>', body: '## Edit\n\n-  text   \n\n[unused]: https://example.org/' };
  const changes = await buildChanges(root, edited);
  assert.doesNotMatch(changes['blog/first-post/index.html'], /unused/);
  assert.match(changes['blog/index.html'], /\$&amp; &lt;hello&gt;/);
  assert.equal(changes['index.html'].match(/href="\/blog\/first-post\/"/g).length, 1);
  await apply(root, changes);
  assert.deepEqual(await readPosts(root), [edited]);
});

test('posts sort by date with newest additions first on the same date, and only the newest three on home', async t => {
  const root = await fixture(t);
  for (const [slug, date] of [['old', '01'], ['a', '02'], ['b', '02'], ['latest', '03']]) {
    await apply(root, await buildChanges(root, { ...sample, slug, date: '2026-01-' + date }));
  }
  const posts = await readPosts(root);
  assert.deepEqual(posts.map(p => p.slug), ['latest', 'b', 'a', 'old']);
  const changes = await buildChanges(root, { ...posts[2], title: 'Edited' });
  assert.doesNotMatch(changes['index.html'], /href="\/blog\/old\/"/);
  assert.match(changes['blog/index.html'], /href="\/blog\/old\/"/);
  assert.match(changes['index.html'], /href="\/blog\/b\/"[\s\S]*href="\/blog\/a\/"/);
  assert.match(changes['index.html'], /section id="about"/);
});

test('deleting the last article then adding a new one works', async t => {
  const root = await fixture(t);
  await apply(root, await buildChanges(root, sample));
  const changes = await buildChanges(root, sample, { remove: true });
  assert.equal(changes['.blog-admin/posts/first-post.md'], null);
  assert.equal(changes['blog/first-post/index.html'], null);
  assert.doesNotMatch(changes['blog/index.html'], /first-post/);
  await apply(root, changes);
  assert.deepEqual(await readPosts(root), []);
  await apply(root, await buildChanges(root, sample));
  assert.deepEqual(await readPosts(root), [sample]);
});

test('preview escapes HTML, limits URL protocols and identifies only actual uploaded images', async t => {
  const root = await fixture(t);
  const path = '/blog/images/' + '1'.repeat(64) + '.jpg';
  const body = [
    '<script>alert(1)</script>',
    '[bad](javascript:alert(1))',
    '![bad](data:image/png;base64,ABCD)',
    '[good](https://example.com/)',
    '![cloud](https://example.com/a.png)',
    '![mountain](' + path + ')',
    '![other][image]',
    '[image]: ' + path,
    '`![code](' + path.replace('jpg', 'png') + ')`',
  ].join('\n\n');
  const html = await renderArticle(root, { ...sample, body, title: '"><script>bad</script>' });
  assert.doesNotMatch(html, /<script>(bad|alert)|href="javascript:|src="data:/);
  assert.match(html, /<a href="https:\/\/example.com\/">good<\/a>/);
  assert.match(html, /<img src="https:\/\/example.com\/a.png"/);
  assert.deepEqual(imagePaths(body), [path]);
  const large = '/blog/images/' + '2'.repeat(64) + '.png';
  assert.deepEqual(imagePaths('[![thumb](' + path + ')](' + large + '?full=1)'), [large, path]);
  assert.deepEqual(imagePaths('[enlarge](' + large + ')'), [large]);
});

test('invalid URLs, dates and changed site layouts stop a publish', async t => {
  const root = await fixture(t);
  for (const slug of ['../../../foo', 'nul', 'images', 'a\\b', 'com1', 'a" onclick="']) {
    await assert.rejects(buildChanges(root, { ...sample, slug }), /Invalid/);
  }
  await assert.rejects(buildChanges(root, { ...sample, date: '2026-02-30' }), /date/);
  await writeFile(join(root, 'index.html'), 'A different layout');
  await assert.rejects(buildChanges(root, sample), /latest posts/);
});
