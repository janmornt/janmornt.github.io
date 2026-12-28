import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gitState, publish } from './git.mjs';

// Ignore user aliases, hooks, SSH overrides and URL rewrites in the isolated test process.
for (const key of Object.keys(process.env)) if (key.startsWith('GIT_')) delete process.env[key];
Object.assign(process.env, {
  GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file:ssh',
});

const url = 'git@github.com:janmornt/janmornt.github.io.git';
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

async function checkout(t) {
  const base = await mkdtemp(join(tmpdir(), 'blog git test-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  process.env.GIT_CONFIG_GLOBAL = join(base, 'empty.gitconfig');
  await writeFile(process.env.GIT_CONFIG_GLOBAL, '');
  const root = join(base, 'checkout');
  const bare = join(base, 'remote.git');
  git(base, 'init', '--bare', '-b', 'main', bare);
  git(base, 'init', '-b', 'main', root);
  for (const [key, value] of Object.entries({
    'user.name': 'Test Editor', 'user.email': 'test@example.invalid',
    'commit.gpgsign': 'false', 'core.autocrlf': 'false', 'ssh.variant': 'simple',
  })) git(root, 'config', key, value);
  await mkdir(join(root, 'blog'));
  await writeFile(join(root, 'index.html'), 'Before');
  await writeFile(join(root, 'blog', 'index.html'), 'Before');
  await writeFile(join(root, '.gitignore'), '.local/\n');
  git(root, 'add', '.');
  git(root, 'commit', '-m', 'Initial');
  git(root, 'push', bare, 'main');
  // Fake SSH accepts only the two expected commands and speaks Git locally.
  const fakeSsh = join(base, 'ssh.mjs');
  await writeFile(fakeSsh, `
    import { spawnSync } from 'node:child_process';
    import { existsSync } from 'node:fs';
    const [host, cmd] = process.argv.slice(2);
    const service = cmd?.split(' ')[0];
    if (host !== 'git@github.com' || !['git-upload-pack', 'git-receive-pack'].includes(service)) process.exit(1);
    if (service === 'git-receive-pack' && existsSync(${JSON.stringify(join(base, 'reject'))})) process.exit(2);
    const result = spawnSync('git', [service.slice(4), ${JSON.stringify(bare)}], { stdio: 'inherit' });
    process.exit(result.status ?? 1);
  `);
  git(root, 'config', 'core.sshCommand', 'node "' + fakeSsh.replaceAll('\\', '/') + '"');
  git(root, 'remote', 'add', 'origin', url);
  return { base, bare, root, head: git(root, 'rev-parse', 'HEAD') };
}

test('publishes only selected paths and fast-forwards a clean checkout, including deletes', async t => {
  const { root, bare, head } = await checkout(t);
  assert.deepEqual(await gitState(root), { branch: 'main', head, clean: true, originOk: true });
  await mkdir(join(root, '.local'));
  await writeFile(join(root, '.local', 'draft'), 'secret');
  const image = 'blog/images/' + 'a'.repeat(64) + '.png';
  const bytes = Buffer.from([0, 255, 13, 10, 0]);
  const changes = {
    'index.html': 'Home', 'blog/index.html': 'Updated',
    'blog/new-post/index.html': 'Words', '.blog-admin/posts/new-post.md': '## Hello',
    [image]: bytes,
  };
  const published = await publish(root, changes, head, 'Add new post');
  assert.equal(git(bare, 'rev-parse', 'main'), published.head);
  assert.equal(git(root, 'rev-parse', 'HEAD'), published.head);
  assert.equal(git(bare, 'rev-parse', 'main^'), head);
  assert.deepEqual(git(bare, 'diff', '--name-only', head, 'main').split('\n'), Object.keys(changes).sort());
  assert.deepEqual(await readFile(join(root, image)), bytes);
  assert.equal((await gitState(root)).clean, true);
  const deleted = await publish(root, {
    'blog/new-post/index.html': null, '.blog-admin/posts/new-post.md': null,
    '.blog-admin/posts/legacy.md': null,
  }, published.head, 'Remove post');
  assert.equal(git(bare, 'rev-parse', 'main'), deleted.head);
  assert.equal(git(root, 'ls-files', 'blog/new-post', '.blog-admin/posts'), '');
  assert.equal((await gitState(root)).clean, true);
});

test('rejects unsafe paths, stale edits, wrong origins, wrong branches and unrelated changes', async t => {
  const { root, bare, head } = await checkout(t);
  const attempt = (changes = { 'index.html': 'New' }, expected = head) => publish(root, changes, expected, 'Update');
  for (const path of ['../index.html', 'blog/../index.html', 'blog/con/index.html', '.git/config',
    'blog/demo\\bad/index.html', 'blog/images/test.gif', '.blog-admin/server.mjs']) {
    await assert.rejects(attempt({ [path]: 'bad' }), /Invalid/);
  }
  await assert.rejects(attempt(undefined, 'a'.repeat(40)), /checkout changed/);
  git(root, 'remote', 'set-url', '--push', 'origin', 'https://example.invalid/third-party');
  await assert.rejects(attempt(), /Set origin/);
  git(root, 'remote', 'set-url', '--add', '--push', 'origin', url);
  assert.equal((await gitState(root)).originOk, false);
  git(root, 'config', '--unset-all', 'remote.origin.pushurl');
  git(root, 'switch', '-c', 'other');
  await assert.rejects(attempt(), /main branch/);
  git(root, 'switch', 'main');
  await writeFile(join(root, 'unrelated.txt'), 'unfinished work');
  await assert.rejects(attempt(), /Commit or stash/);
  git(root, 'add', 'unrelated.txt');
  await assert.rejects(attempt(), /Commit or stash/);
  assert.equal(git(root, 'diff', '--cached', '--name-only'), 'unrelated.txt');
  assert.equal(git(bare, 'rev-parse', 'main'), head);
});

test('a rejected push and divergent origin leave the branch, files and staging area untouched', async t => {
  const { root, bare, base, head } = await checkout(t);
  const attempt = () => publish(root, { 'index.html': 'New' }, head, 'Update');
  await writeFile(join(base, 'reject'), '1');
  await assert.rejects(attempt(), /Push not confirmed/);
  assert.equal(git(bare, 'rev-parse', 'main'), head);
  const different = git(root, 'commit-tree', 'HEAD^{tree}', '-p', head, '-m', 'Elsewhere');
  git(root, 'push', bare, different + ':refs/heads/main');
  await assert.rejects(attempt(), /GitHub and this checkout differ/);
  assert.equal(git(bare, 'rev-parse', 'main'), different);
  assert.equal(await readFile(join(root, 'index.html'), 'utf8'), 'Before');
  assert.deepEqual(await gitState(root), { branch: 'main', head, clean: true, originOk: true });
});
