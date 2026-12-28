import { execFile } from 'node:child_process';
import { lstat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)janmornt\/janmornt\.github\.io(?:\.git)?\/?$/i;
const syncHelp = 'Run git pull --ff-only in this checkout, then reload the dashboard.';
const authHelp = 'Check your connection and GitHub access with git push --dry-run origin main.';

// Never send raw Git diagnostics to the browser. They can include authenticated URLs.
function git(root, args, { index, input, failure = 'Git could not complete the operation. Check this checkout in a terminal.' } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, {
      cwd: root, windowsHide: true, timeout: 90_000, maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', GIT_OPTIONAL_LOCKS: '0',
        ...(index ? { GIT_INDEX_FILE: index } : {}),
      },
    }, (error, stdout) => {
      if (error) reject(new Error(error.code === 'ENOENT' ? 'Install Git and restart the dashboard.' : failure));
      else resolve(stdout.trimEnd());
    });
    // A Git error can close stdin before the last chunk is written.
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
  });
}

export async function gitState(root) {
  const [status, fetchUrl, pushUrl] = await Promise.all([
    git(root, ['status', '--porcelain=v2', '--branch', '--untracked-files=normal', '-z']),
    git(root, ['remote', 'get-url', '--all', 'origin']).catch(() => ''),
    git(root, ['remote', 'get-url', '--push', '--all', 'origin']).catch(() => ''),
  ]);
  const records = status.split('\0');
  const field = key => records.find(r => r.startsWith(key))?.slice(key.length) ?? '';
  return {
    branch: field('# branch.head '), head: field('# branch.oid '),
    clean: records.every(record => !record || record.startsWith('# ')),
    // Also reject multiple push destinations and URLs rewritten by Git configuration.
    originOk: origin.test(fetchUrl) && origin.test(pushUrl),
  };
}

async function checkCheckout(root, expectedHead) {
  const state = await gitState(root);
  if (!state.originOk) throw new Error('Set origin to https://github.com/janmornt/janmornt.github.io.git with no extra push destinations.');
  if (state.branch !== 'main') throw new Error('Switch to the main branch before publishing.');
  if (!state.clean) throw new Error('Commit or stash your local changes, including untracked files, before publishing.');
  if (!/^[0-9a-f]{40}$/.test(state.head) || state.head !== expectedHead) {
    throw new Error('This checkout changed. Reload the dashboard before publishing.');
  }
}

function allowed(path) {
  if (path === 'index.html' || path === 'blog/index.html') return true;
  if (/^blog\/images\/[0-9a-f]{64}\.(png|jpg|webp|gif)$/.test(path)) return true;
  const slug = /^blog\/([^/]+)\/index\.html$/.exec(path)?.[1]
    ?? /^\.blog-admin\/posts\/([^/]+)\.md$/.exec(path)?.[1];
  return slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
    && !/^(images|con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug);
}

async function validate(root, changes) {
  const entries = Object.entries(changes);
  if (!entries.length) throw new Error('There are no changes to publish.');
  for (const [path, data] of entries) {
    if (!allowed(path) || !(data === null || typeof data === 'string' || Buffer.isBuffer(data))) {
      throw new Error('Invalid blog publication path or content.');
    }
    const parts = path.split('/');
    let current = root;
    for (const part of parts) {
      current = join(current, part);
      const stat = await lstat(current).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!stat) break;
      if (stat.isSymbolicLink()) throw new Error('Blog publication paths cannot contain symbolic links.');
    }
  }
  return entries;
}

export async function publish(root, changes, expectedHead, message) {
  const entries = await validate(root, changes);
  await checkCheckout(root, expectedHead);
  const remote = await git(root, ['ls-remote', '--exit-code', 'origin', 'refs/heads/main'], {
    failure: 'Could not read origin/main. ' + authHelp,
  });
  if (remote.split('\t')[0] !== expectedHead) throw new Error('GitHub and this checkout differ. ' + syncHelp);

  // Build the exact tree in a disposable index. A rejected push leaves the
  // user's branch, files and staging area unchanged, so retrying is safe.
  const dir = await mkdtemp(join(tmpdir(), 'blog-publish-'));
  const index = join(dir, 'index');
  let head;
  try {
    await git(root, ['read-tree', expectedHead], { index });
    let input = '';
    for (const [path, data] of entries) {
      const oid = data === null ? '0'.repeat(40)
        : await git(root, ['hash-object', '-w', '--path=' + path, '--stdin'], { index, input: data });
      input += (data === null ? '0' : '100644') + ' ' + oid + '\t' + path + '\0';
    }
    await git(root, ['update-index', '-z', '--index-info'], { index, input });
    const tree = await git(root, ['write-tree'], { index });
    if (tree === await git(root, ['rev-parse', expectedHead + '^{tree}'])) {
      throw new Error('This version is already published.');
    }
    head = await git(root, ['commit-tree', tree, '-p', expectedHead], {
      index, input: message + '\n',
      failure: 'Cannot create the commit. Check your Git user.name, user.email and signing settings.',
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  await checkCheckout(root, expectedHead);
  await git(root, ['push', '--no-follow-tags', '--recurse-submodules=no', 'origin', head + ':refs/heads/main'], {
    failure: 'Push not confirmed. ' + authHelp + ' ' + syncHelp,
  });
  try {
    await checkCheckout(root, expectedHead);
    await git(root, ['merge', '--ff-only', '--no-overwrite-ignore', head]);
  } catch {
    throw new Error('Published to GitHub, but this checkout could not be updated. Preserve local changes. ' + syncHelp);
  }
  return { head };
}
