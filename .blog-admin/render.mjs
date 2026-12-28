import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import MarkdownIt from 'markdown-it';
import TurndownService from 'turndown';

const md = new MarkdownIt({ html: false });
md.validateLink = value => {
  try {
    return ['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(value, 'https://example.org/').protocol);
  } catch {
    return false;
  }
};
const { escapeHtml } = md.utils;
const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
const calendar = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
});

// Only Markdown images and links count as uploads. A URL in a code sample must
// never cause an unselected draft image to be copied into a public commit.
export function imagePaths(body) {
  const paths = new Set();
  for (const block of md.parse(body, {})) {
    for (const token of block.children ?? []) {
      if (token.type !== 'image' && token.type !== 'link_open') continue;
      const path = token.attrGet(token.type === 'image' ? 'src' : 'href').split(/[?#]/)[0];
      if (/^\/blog\/images\/[a-f0-9]{64}\.(?:png|jpg|gif|webp)$/.test(path)) paths.add(path);
    }
  }
  return [...paths];
}

function checkSlug(slug) {
  if (typeof slug !== 'string' || slug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
      || /^(?:images|con|nul|prn|aux|com[1-9]|lpt[1-9])$/.test(slug)) {
    throw new Error('Invalid or reserved post URL.');
  }
}

function dateLabel(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date))
      || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new Error('Choose a valid post date.');
  }
  return calendar.format(new Date(date));
}

function match(text, pattern, part) {
  const result = text.match(pattern);
  if (!result) throw new Error(`Cannot find ${part} in the site template. No files changed.`);
  return result;
}

function sourcePath(slug) {
  return `.blog-admin/posts/${slug}.md`;
}

async function load(root, slug) {
  checkSlug(slug);
  const html = await readFile(join(root, 'blog', slug, 'index.html'), 'utf8');
  const heading = match(html, /<article\b[^>]*>[\s\S]*?<h1\b[^>]*>([^<]*)<\/h1>/, 'post title')[1];
  const title = heading.replace(/&(?:#\d+|#x[\da-f]+|\w+);/gi, entity => md.utils.unescapeAll(entity));
  const [, timestamp, minutes] = match(html, /<time datetime="([^"]+)"[^>]*>[^<]*<\/time> · (\d+) min read/, 'post date');
  const date = timestamp.slice(0, 10);
  dateLabel(date);
  let body;
  try {
    body = await readFile(join(root, sourcePath(slug)), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    // The original Astro export ships only rendered HTML.
    const prose = match(html, /<div class="prose"[^>]*>([\s\S]*?)<\/div><div class="end"/, 'post content')[1];
    body = turndown.turndown(prose);
  }
  return { slug, title, date, body, timestamp, minutes };
}

async function catalogue(root, blog) {
  const folders = await readdir(join(root, 'blog'), { withFileTypes: true });
  const slugs = folders.filter(entry => entry.isDirectory() && entry.name !== 'images').map(entry => entry.name);
  // Preserve the published order on dates with several posts.
  const order = [...blog.matchAll(/<a href="\/blog\/([^/"]+)\/" class="story"/g)].map(m => m[1]);
  if (order.some(slug => !slugs.includes(slug))) throw new Error('A listed blog post is missing its folder.');
  slugs.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const posts = await Promise.all(slugs.map(async slug => {
    try {
      return await load(root, slug);
    } catch (error) {
      // Deleting a post may leave an empty folder in the working copy.
      if (error.code === 'ENOENT' && !order.includes(slug)) return null;
      throw error;
    }
  }));
  return posts.filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
}

export async function readPosts(root) {
  const blog = await readFile(join(root, 'blog', 'index.html'), 'utf8');
  const posts = await catalogue(root, blog);
  return posts.map(({ slug, title, date, body }) => ({ slug, title, date, body }));
}

function prepare(post, previous) {
  const html = md.render(post.body);
  const words = html.replace(/<[^>]*>/g, ' ').match(/\S+/g)?.length ?? 0;
  const minutes = Math.max(1, Math.ceil(words / 200));
  const timestamp = previous?.date === post.date ? previous.timestamp : post.date;
  return { ...post, timestamp, minutes, html };
}

// Reuse the site's actual navigation, theme, fonts, ribbon and footer, even
// when the last article has been removed. Only replace the blog-specific parts.
function article(blog, post) {
  const title = escapeHtml(post.title);
  const ribbon = match(blog, /<span class="artwork ribbon"[^>]*><img [^>]+><\/span>/, 'ribbon artwork')[0];
  const style = match(blog, /<style>[\s\S]*?<\/style>/, 'blog styles')[0];
  const main = match(blog, /<main\b[^>]*>[\s\S]*?<\/main>/, 'blog content')[0];
  const pageTitle = match(blog, /<title>[^<]*<\/title>/, 'page title')[0];
  const scope = 'data-astro-cid-zg7dkzxc';
  const css = `<style>.end[${scope}]{text-align:center;margin-top:44px}.options[${scope}]{justify-content:space-between;display:flex}h1[${scope}]{overflow-wrap:anywhere;letter-spacing:-.05em;font-size:clamp(2.15rem,5.3vw,3.6rem)}p[${scope}].kicker{margin:20px 0 38px}</style>`;
  const content = `<main id="main" class="wrap"><article class="narrow" ${scope}>`
    + `<div class="options" ${scope}><a class="back" href="/blog/" ${scope}>All posts</a></div>`
    + `<h1 ${scope}>${title}</h1><p class="kicker" ${scope}>Aeijaei · `
    + `<time datetime="${escapeHtml(post.timestamp)}" ${scope}>${dateLabel(post.date)}</time> · ${post.minutes} min read</p>`
    + `<div class="prose" ${scope}>${post.html}</div><div class="end" ${scope}>${ribbon}</div></article></main>`;
  return blog.replace(pageTitle, () => `<title>${title} — Aeijaei</title>`)
    .replace(style, () => css).replace(main, () => content);
}

export async function renderArticle(root, post) {
  const blog = await readFile(join(root, 'blog', 'index.html'), 'utf8');
  return article(blog, prepare(post));
}

function blogIndex(blog, posts) {
  const [section, start, scope] = match(blog, /(<div class="published" (data-astro-cid-\w+)>)[\s\S]*?<\/div>(?=<\/div><\/main>)/, 'blog listing');
  const links = posts.map(post =>
    `<a href="/blog/${post.slug}/" class="story" ${scope}><div ${scope}><p class="kicker" ${scope}>`
    + `${dateLabel(post.date)} · ${post.minutes} min read</p><h2 ${scope}>${escapeHtml(post.title)}</h2></div></a>`
  ).join('');
  const empty = `<p class="empty" ${scope}>No posts yet.</p>`;
  return blog.replace(section, () => start + (links || empty) + '</div>');
}

function homeIndex(home, posts) {
  const [section, start, scope] = match(home, /(<section id="writing" (data-astro-cid-\w+)><div class="section-title"[^>]*>[\s\S]*?<\/div>)[\s\S]*?<\/section>/, 'latest posts');
  const links = posts.slice(0, 3).map(post =>
    `<a class="post" href="/blog/${post.slug}/" ${scope}><h3 ${scope}>${escapeHtml(post.title)}</h3>`
    + `<time class="kicker" datetime="${escapeHtml(post.timestamp)}" ${scope}>${dateLabel(post.date)}</time></a>`
  ).join('');
  return home.replace(section, () => start + (links || '<p class="kicker">No posts yet.</p>') + '</section>');
}

export async function buildChanges(root, post, { remove = false } = {}) {
  checkSlug(post.slug);
  const blog = await readFile(join(root, 'blog', 'index.html'), 'utf8');
  const home = await readFile(join(root, 'index.html'), 'utf8');
  const posts = await catalogue(root, blog);
  const index = posts.findIndex(p => p.slug === post.slug);
  const path = `blog/${post.slug}/index.html`;
  const source = sourcePath(post.slug);
  const changes = {};
  if (remove) {
    if (index < 0) throw new Error('This post no longer exists.');
    posts.splice(index, 1);
    changes[path] = null;
    changes[source] = null;
  } else {
    const next = prepare(post, posts[index]);
    if (index < 0) posts.unshift(next);
    else posts[index] = next;
    posts.sort((a, b) => b.date.localeCompare(a.date));
    changes[path] = article(blog, next);
    changes[source] = post.body;
  }
  changes['blog/index.html'] = blogIndex(blog, posts);
  changes['index.html'] = homeIndex(home, posts);
  return changes;
}
