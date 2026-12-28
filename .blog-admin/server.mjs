import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { realpathSync } from 'node:fs';
import { mkdir, readFile, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as git from './git.mjs';
import * as renderer from './render.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const imageRoute = /^\/blog\/images\/([a-f0-9]{64}\.(?:jpg|png|webp|gif))$/;
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2',
};
const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "font-src 'self'; img-src 'self' https: data:; frame-src 'self'; connect-src 'self'; " +
  "frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

class ClientError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function requireValue(condition, message, status) {
  if (!condition) throw new ClientError(message, status);
}

const hash = data => createHash('sha256').update(data).digest('hex');
const validSlug = slug => slug.length <= 100 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) &&
  !/^(images|con|nul|prn|aux|com[1-9]|lpt[1-9])$/.test(slug);
const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date);

async function optional(read, fallback) {
  try { return await read(); }
  catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function bytes(req, limit) {
  const parts = [];
  let length = 0;
  for await (const part of req) {
    length += part.length;
    requireValue(length <= limit, 'File or text exceeds the size limit.', 413);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function imageType(data) {
  const starts = hex => data.subarray(0, hex.length / 2).equals(Buffer.from(hex, 'hex'));
  if (starts('89504e470d0a1a0a') && data.toString('latin1', 12, 16) === 'IHDR') return '.png';
  if (starts('ffd8ff') && data.length > 10) return '.jpg';
  if (starts('52494646') && data.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  if (data.length >= 13 && /^GIF8[79]a/.test(data.toString('latin1', 0, 6))) return '.gif';
  throw new ClientError('Choose a PNG, JPEG, GIF or WebP image.', 415);
}

function postFields(input) {
  const { slug = '', title = '', date = '', body = '' } = input;
  requireValue([slug, title, date, body].every(field => typeof field === 'string'), 'Invalid post.');
  requireValue(slug.length <= 100 && title.length <= 250 && date.length <= 10 &&
    Buffer.byteLength(body) <= 1024 * 1024, 'Post is too long. Limit the title to 250 characters and body to 1 MiB.');
  return { slug, title, date, body };
}

function publicFile(url) {
  if (/^\/(?:blog\/|(?:blog|projects)\/[a-z0-9-]+\/)?(?:index\.html)?$/.test(url)) {
    return url.endsWith('/') ? url + 'index.html' : url;
  }
  if (/^\/(?:_astro|brand|licenses)\/[\w-][\w.-]+$/.test(url) && types[extname(url)]) return url;
  if (imageRoute.test(url)) return url;
}

// Only the local process resolves editor routes and draft images.
async function serve(root, url, res) {
  if (/^\/(blog|(?:blog|projects)\/[a-z0-9-]+)$/.test(url)) {
    res.writeHead(302, { Location: url + '/' });
    return res.end();
  }
  let file = publicFile(url);
  if (/^\/admin(?:\/(?:index\.html|style\.css|app\.js)?)?$/.test(url)) {
    res.setHeader('Content-Security-Policy', policy);
    file = '/.blog-admin/ui/' + (url.split('/')[2] || 'index.html');
  }
  requireValue(file, 'Page not found.', 404);
  let path = join(root, file);
  const image = imageRoute.exec(file);
  if (image && !await optional(() => realpath(path))) path = join(root, '.blog-admin/local/images', image[1]);
  requireValue(await optional(() => realpath(path)) === path, 'Page not found.', 404);
  const data = await readFile(path);
  res.writeHead(200, { 'Content-Type': types[extname(path)], 'Content-Length': data.length });
  res.end(data);
}

export function createBlogServer({ root = project, vcs = git, site = renderer } = {}) {
  root = realpathSync.native(root);
  const drafts = join(root, '.blog-admin/local/drafts');
  const images = join(root, '.blog-admin/local/images');
  const draftPath = id => {
    requireValue(typeof id === 'string' && uuid.test(id), 'Invalid draft ID.');
    return join(drafts, id + '.json');
  };
  const readDraft = async id => JSON.parse(await readFile(draftPath(id), 'utf8'));
  const allDrafts = async () => {
    const files = await optional(() => readdir(drafts), []);
    return Promise.all(files.filter(name => name.endsWith('.json') && uuid.test(name.slice(0, -5)))
      .map(name => readDraft(name.slice(0, -5))));
  };
  async function checkVersion({ id, updatedAt }, create = false) {
    const draft = await optional(() => readDraft(id));
    requireValue(draft ? draft.updatedAt === updatedAt : create && updatedAt === '',
      'This draft changed in another window. Copy unsaved text and refresh.', 409);
    return draft;
  }

  async function save(input) {
    const previous = await checkVersion(input, true);
    const { id, originalSlug } = input;
    const fields = postFields(input);
    requireValue(typeof originalSlug === 'string' && (!originalSlug ||
      (validSlug(originalSlug) && fields.slug === originalSlug)), 'The published URL is fixed.');
    requireValue(!previous || originalSlug === previous.originalSlug, 'The source post cannot change.');
    let source = previous?.source ?? '';
    if (!previous && originalSlug) {
      requireValue(!(await allDrafts()).some(d => d.originalSlug === originalSlug),
        'An edit already exists. Copy unsaved changes before refreshing.', 409);
      // Preserve the version seen when the editor opened. A pull in another
      // window may prevent publishing, but must never prevent saving locally.
      requireValue(typeof input.source === 'string' && /^[a-f0-9]{64}$/.test(input.source),
        'Copy your edits and reopen the original post before saving.', 409);
      source = input.source;
    }
    const updatedAt = new Date(Math.max(Date.now(), previous ? Date.parse(previous.updatedAt) + 1 : 0)).toISOString();
    const draft = { id, ...fields, originalSlug, source, updatedAt };
    await mkdir(drafts, { recursive: true });
    const tmp = join(drafts, randomUUID() + '.tmp');
    await writeFile(tmp, JSON.stringify(draft), { flag: 'wx' });
    await rename(tmp, draftPath(id));
    return { draft };
  }

  async function release(input, remove) {
    const current = await vcs.gitState(root);
    requireValue(input.head === current.head, 'The repository changed. Refresh and check your post.', 409);
    const posts = await site.readPosts(root);
    let post;
    if (remove) {
      post = posts.find(p => p.slug === input.slug);
      requireValue(post, 'Post not found.', 404);
      requireValue(!(await allDrafts()).some(d => d.originalSlug === input.slug),
        'Discard the draft for this post before deleting it.', 409);
    } else {
      const draft = await checkVersion(input);
      post = postFields(draft);
      post.title = post.title.trim();
      requireValue(validSlug(post.slug), 'Use a short URL with lowercase letters, numbers and single hyphens.');
      requireValue(post.title && post.body.trim() && validDate(post.date), 'Enter a title, date and article text.');
      const existing = posts.find(p => p.slug === post.slug);
      if (draft.originalSlug) {
        // A different post may have been published since this draft was saved.
        requireValue(post.slug === draft.originalSlug && existing && hash(JSON.stringify(existing)) === draft.source,
          'The original article changed. Copy your edits and start from the latest published version.', 409);
      } else {
        requireValue(!existing, 'That URL already belongs to another post.', 409);
      }
    }
    const changes = await site.buildChanges(root, post, { remove });
    if (!remove) {
      for (const url of site.imagePaths(post.body)) {
        const match = imageRoute.exec(url);
        requireValue(match, 'Invalid local image. Upload the image again.');
        if (await optional(() => realpath(join(root, url)))) continue;
        const data = await optional(() => readFile(join(images, match[1])));
        requireValue(data && hash(data) + imageType(data) === match[1], 'Missing local image. Upload the image again.');
        changes[url.slice(1)] = data;
      }
    }
    let result;
    try {
      result = await vcs.publish(root, changes, input.head, (remove ? 'Remove' : 'Publish') + ' blog post ' + post.slug);
    } catch (error) {
      throw new ClientError(error.message, 409);
    }
    if (!remove) {
      try { await unlink(draftPath(input.id)); }
      catch { return { ...result, warning: 'Published, but the local draft could not be removed.' }; }
    }
    return result;
  }

  async function api(req, url) {
    const action = url.slice('/admin/api/'.length);
    if (action === 'state' && req.method === 'GET') {
      const [posts, drafts, git] = await Promise.all([site.readPosts(root), allDrafts(), vcs.gitState(root)]);
      return { posts: posts.map(post => ({ ...post, source: hash(JSON.stringify(post)) })), drafts, git };
    }
    requireValue(req.method === 'POST', 'Use POST.', 405);
    const mime = req.headers['content-type']?.split(';')[0];
    if (action === 'upload') {
      const data = await bytes(req, 8 * 1024 * 1024);
      const ext = imageType(data);
      requireValue(types[ext] === mime, 'File type does not match its contents.', 415);
      const name = hash(data) + ext;
      await mkdir(images, { recursive: true });
      await writeFile(join(images, name), data);
      return { path: '/blog/images/' + name };
    }
    requireValue(mime === 'application/json', 'Expected JSON.', 415);
    const raw = await bytes(req, 2 * 1024 * 1024);
    let input;
    try { input = JSON.parse(raw); } catch { throw new ClientError('Invalid JSON.'); }
    requireValue(input && typeof input === 'object' && !Array.isArray(input), 'Invalid request.');
    switch (action) {
      case 'preview': {
        const post = postFields(input);
        if (!validSlug(post.slug)) post.slug = 'preview';
        if (!validDate(post.date)) post.date = new Date().toISOString().slice(0, 10);
        post.title = post.title.trim() || 'Untitled';
        return { html: await site.renderArticle(root, post) };
      }
      case 'save': return save(input);
      case 'discard':
        await checkVersion(input);
        await unlink(draftPath(input.id));
        return { ok: true };
      case 'publish': return release(input, false);
      case 'remove': return release(input, true);
      default: throw new ClientError('Unknown operation.', 404);
    }
  }

  let busy = false;
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const json = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    try {
      const host = '127.0.0.1:' + req.socket.localPort;
      const url = req.url.split('?')[0];
      requireValue(req.headers.host === host, 'Use the local 127.0.0.1 address.', 403);
      if (!url.startsWith('/admin/api/')) {
        requireValue(['GET', 'HEAD'].includes(req.method), 'Read-only route.', 405);
        return await serve(root, url, res);
      }
      const origin = req.headers.origin;
      requireValue(req.headers['x-blog-admin'] === '1' &&
        (origin === 'http://' + host || (req.method === 'GET' && !origin)), 'Open the editor on this computer.', 403);
      const locked = url !== '/admin/api/preview';
      requireValue(!locked || !busy, 'Another action is in progress. Try again shortly.', 409);
      if (locked) busy = true;
      try { json(200, await api(req, url)); }
      finally { if (locked) busy = false; }
    } catch (error) {
      if (error instanceof ClientError) return json(error.status, { error: error.message });
      console.error(error);
      json(500, { error: 'The local editor encountered an error. Check the server terminal.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4321);
  const server = createBlogServer();
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? 'Port ' + port + ' is already in use. Stop the other server or set PORT.' : error);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => console.log('Blog editor running at http://127.0.0.1:' + server.address().port + '/admin/'));
}
