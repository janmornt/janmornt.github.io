const $ = id => document.getElementById(id);
const icons = {
  external: 'M6 18 18 6M7 6h11v11',
  plus: 'M12 4v16M4 12h16',
  back: 'M20 12H4m7-7-7 7 7 7',
  up: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  edit: 'M15 5 19 9M3 21l5-1L21 7a1.5 1.5 0 0 0 0-2l-2-2a1.5 1.5 0 0 0-2 0L4 16Z',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  branch: 'M6 3v12m3 3a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM6 15c9 0 12-3 12-6m3-3a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  date: 'M4 5h16v16H4ZM4 10h16M8 3v4m8-4v4',
  eye: 'M2 12S6 5 12 5s10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  quote: 'M4 8h6v6l-4 4M4 8v6h6m4-6h6v6l-4 4m-2-10v6h6',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  code: 'M8 6 2 12l6 6m8-12 6 6-6 6',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  image: 'M3 4h18v16H3ZM3 16l5-5 5 5 3-3 5 5M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Z',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', icons[name]);
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('fill', 'none');
  svg.append(path);
  return svg;
}
document.querySelectorAll('[data-icon]').forEach(el => el.append(icon(el.dataset.icon)));

let state, draft, dirty = false, busy = false, filter = 'all', automaticSlug = false;
const title = $('title'), body = $('body'), slug = $('slug'), date = $('date');
const dialog = $('confirm');
function notify(message = '', error = false) {
  $('notice').textContent = message;
  $('notice').classList.toggle('error', error);
  $('notice').hidden = !message;
  if (message) $('notice').scrollIntoView({ block: 'nearest' });
}
async function api(action, value) {
  const headers = { 'X-Blog-Admin': '1' };
  const options = { headers };
  if (value !== undefined) {
    options.method = 'POST';
    const file = value instanceof File;
    headers['Content-Type'] = file ? value.type : 'application/json';
    options.body = file ? value : JSON.stringify(value);
  }
  const response = await fetch('/admin/api/' + action, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}

async function run(action) {
  if (busy || dialog.open) return;
  busy = true;
  $('library').inert = $('editor').inert = true;
  notify();
  try { await action(); }
  catch (error) {
    notify(error.message === 'Failed to fetch' ? 'Cannot reach the local server. Start it again and retry.' : error.message, true);
    if (draft) $('status').textContent = dirty ? 'Unsaved changes' : draft.updatedAt ? 'Draft saved locally' : draft.originalSlug ? 'Editing published post' : 'New draft';
  } finally {
    busy = false;
    $('library').inert = $('editor').inert = false;
  }
}
function ask(heading, message, label, danger = false) {
  $('dialog-title').textContent = heading;
  $('explain').textContent = message;
  $('accept').textContent = label;
  $('accept').className = danger ? 'danger' : 'primary';
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true }));
}
$('cancel').onclick = () => dialog.close();
$('accept').onclick = () => dialog.close('ok');

function element(tag, style, ...parts) {
  const el = document.createElement(tag);
  el.className = style;
  el.append(...parts);
  return el;
}
function row(post) {
  const local = !!post.id;
  const editDraft = !local && state.drafts.find(d => d.originalSlug === post.slug);
  const name = post.title.trim() || 'Untitled';
  const label = post.slug ? '/blog/' + post.slug + '/' : 'No URL yet';
  const byline = element('button', 'byline plain', name, element('small', '', label));
  const status = local ? (post.originalSlug ? 'Draft edit' : 'Draft') : 'Published';
  const badge = element('span', local ? 'badge draft' : 'badge', document.createElement('i'), status);
  const day = post.date ? new Date(post.date + 'T00:00:00').toLocaleDateString('en-GB', {day:'numeric',month:'short',year:'numeric'}) : 'No date';
  const edit = element('button', 'edit plain', icon('edit'), editDraft ? 'Resume' : 'Edit');
  byline.onclick = edit.onclick = () => openPost(editDraft || post);
  const trash = element('button', 'plain trash', icon('trash'));
  trash.title = local ? 'Discard draft' : 'Delete published post';
  trash.setAttribute('aria-label', trash.title + ' — ' + name);
  trash.onclick = () => run(async () => {
    if (editDraft) throw new Error('Discard the draft edit before deleting this published post.');
    const yes = local
      ? await ask('Discard draft?', 'This removes “' + name + '” from this device. Published content stays unchanged.', 'Discard draft', true)
      : await ask('Delete published post?', 'This pushes a deletion to GitHub. “' + name + '” will disappear from the site, including /blog/' + post.slug + '/. Its history and images remain in Git.', 'Delete post', true);
    if (!yes) return;
    notify(local ? 'Discarding draft…' : 'Pushing deletion to GitHub…');
    if (local) await api('discard', {id: post.id, updatedAt: post.updatedAt});
    else await api('remove', {slug: post.slug, head: state.git.head});
    await refresh();
    notify(local ? 'Draft discarded.' : 'Deletion pushed. GitHub Pages may take a few minutes to update.');
  });
  return element('div','row',byline,badge,element('time','',day),element('div','flex',edit,trash));
}
function renderList() {
  if (!state) return;
  const drafts = [...state.drafts].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
  const lists = {draft: drafts, published: state.posts, all: [...drafts, ...state.posts]};
  for (const button of $('tabs').children) {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', key === filter);
    button.querySelector('small').textContent = lists[key].length;
  }
  const query = $('search').value.trim().toLowerCase();
  const visible = lists[filter].filter(p => (p.title + ' ' + p.slug).toLowerCase().includes(query));
  $('posts').replaceChildren(...visible.map(row));
  if (!visible.length) $('posts').append(element('div','empty',query ? 'No matching posts.' : filter === 'draft' ? 'No drafts on this device.' : 'No posts here yet.'));
  $('summary').textContent = visible.length + (visible.length === 1 ? ' post' : ' posts');
}
async function refresh() {
  state = await api('state');
  const {branch,head,clean,originOk} = state.git;
  const warning = !originOk ? ' · Check origin' : branch !== 'main' ? ' · Switch to main to publish' : !clean ? ' · Uncommitted changes' : '';
  $('git').replaceChildren(icon('branch'),branch + ' · ' + head.slice(0,7) + warning);
  $('new').disabled = false;
  renderList();
}
for (const button of $('tabs').children) button.onclick = () => { filter = button.dataset.filter; renderList(); };
$('search').oninput = renderList;
function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset()*60000).toISOString().slice(0,10);
}
function slugify(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/['’]/g,'')
    .replace(/[^a-z0-9]+/g,'-').slice(0,100).replace(/^-|-$/g,'');
}
function fields() {
  return {title:title.value,slug:slug.value,date:date.value,body:body.value};
}
function stats() {
  const words = body.value.trim().match(/\S+/g)?.length || 0;
  $('count').textContent = words + (words === 1 ? ' word' : ' words') + ' · ' + Math.max(1,Math.ceil(words / 200)) + ' min read';
  title.style.height = 'auto';
  title.style.height = title.scrollHeight + 'px';
}
function mode(preview) {
  $('frame').hidden = !preview;
  body.hidden = $('format').hidden = preview;
  $('write').setAttribute('aria-pressed', !preview);
  $('preview').setAttribute('aria-pressed', preview);
  $('hint').textContent = preview ? 'Article preview' : 'Markdown';
  title.readOnly = preview;
  date.disabled = preview;
  slug.readOnly = preview || !!draft.originalSlug;
  if (!preview) $('frame').removeAttribute('srcdoc');
}
function openPost(post = {}) {
  notify();
  draft = post.id ? {...post} : {
    id:crypto.randomUUID(), updatedAt:'', originalSlug:post.slug || '',
    title:'', body:'', slug:'', date:today(), ...post,
  };
  dirty = false;
  automaticSlug = !draft.originalSlug && (!draft.slug || draft.slug === slugify(draft.title));
  for (const input of [title, slug, date, body]) input.value = draft[input.id];
  slug.title = draft.originalSlug ? 'The published address stays the same to preserve existing links.' : 'Lowercase letters, numbers and hyphens';
  $('status').textContent = draft.updatedAt ? 'Draft saved locally' : draft.originalSlug ? 'Editing published post' : 'New draft';
  $('library').hidden = true;
  $('editor').hidden = false;
  mode(false);
  stats();
  window.scrollTo(0,0);
  title.focus({preventScroll:true});
  title.setSelectionRange(0,0);
  body.scrollTop = 0;
}
$('new').onclick = () => openPost();
function changed(event) {
  dirty = true;
  $('status').textContent = 'Unsaved changes';
  if (event?.target === slug) automaticSlug = !slug.value;
  if (event?.target === title) {
    title.value = title.value.replace(/[\r\n]+/g, ' ');
    if (automaticSlug) slug.value = slugify(title.value);
  }
  stats();
}
for (const input of [title, slug, date, body]) input.oninput = changed;
title.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } };
window.addEventListener('resize', () => { if (draft) stats(); });
window.addEventListener('beforeunload', event => {
  if (dirty || busy && draft) { event.preventDefault(); event.returnValue = true; }
});
async function save() {
  $('status').textContent = 'Saving…';
  const result = await api('save', {...draft,...fields()});
  draft = result.draft;
  dirty = false;
  $('status').textContent = 'Draft saved locally';
}
$('save').onclick = () => run(save);
async function library() {
  dirty = false;
  draft = null;
  $('editor').hidden = true;
  $('library').hidden = false;
  $('frame').removeAttribute('srcdoc');
  $('new').disabled = true;
  $('posts').replaceChildren();
  await refresh();
}
$('back').onclick = () => run(async () => {
  if (dirty && !await ask('Leave without saving?', 'Any changes since your last save will be lost.', 'Leave without saving', true)) return;
  await library();
});
$('brand').onclick = event => { event.preventDefault(); if (draft) $('back').click(); else run(refresh); };
$('write').onclick = () => mode(false);
$('preview').onclick = () => run(async () => {
  const {html} = await api('preview',fields());
  // A preview is read-only. Hide site navigation that needs JavaScript or leaves the article.
  $('frame').srcdoc = html.replace('</head>', '<style>header.header,footer,.skip,.options{display:none!important}main.wrap{padding-top:28px!important}a{pointer-events:none}</style></head>');
  mode(true);
});
$('publish').onclick = () => run(async () => {
  if (!title.value.trim() || !body.value.trim() || !date.value) throw new Error('Add a title, post date and body before publishing.');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug.value)) throw new Error('Enter a post URL using lowercase letters, numbers and hyphens.');
  if (!draft.originalSlug && state.posts.some(p => p.slug === slug.value)) throw new Error('A post already uses this URL. Choose a different one.');
  if (!dirty && !draft.updatedAt && draft.originalSlug) throw new Error('There are no changes to publish.');
  const label = draft.originalSlug ? 'Publish changes' : 'Publish post';
  if (!await ask(label + '?', '“' + title.value.trim() + '” and its images will be public at https://janmornt.github.io/blog/' + slug.value + '/. This pushes a commit to GitHub now.', label)) return;
  if (dirty || !draft.updatedAt) await save();
  $('status').textContent = 'Pushing to GitHub…';
  const result = await api('publish', {id:draft.id,updatedAt:draft.updatedAt,head:state.git.head});
  filter = 'all';
  $('search').value = '';
  await library();
  notify(result.warning || 'Pushed to GitHub. It may take a few minutes for the live blog to update.');
});

function insert(left, right, fallback) {
  const start = body.selectionStart, end = body.selectionEnd;
  const selected = body.value.slice(start,end) || fallback;
  body.setRangeText(left + selected + right, start, end, 'end');
  body.setSelectionRange(start + left.length,start + left.length + selected.length);
  body.focus();
  changed();
}
const formats = {
  bold:['**','**','bold text'],italic:['_','_','italic text'],link:['[','](https://)','link text'],
  code:['`','`','code'],heading:['## ','','Heading'],quote:['> ','','Quote'],list:['- ','','List item'],
};
function format(key) {
  const [prefix,suffix,fallback] = formats[key];
  const newline = ['heading','quote','list'].includes(key) && body.selectionStart && body.value[body.selectionStart-1] !== '\n';
  insert((newline ? '\n' : '') + prefix,suffix,fallback);
}
for (const button of document.querySelectorAll('[data-action]')) button.onclick = () => format(button.dataset.action);
$('image').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  await run(async () => {
    if (file.size > 8*1024*1024) throw new Error('Choose an image up to 8 MiB.');
    const result = await api('upload',file);
    insert('![','](' + result.path + ')','Image description');
  });
  body.focus();
};
window.addEventListener('keydown',event => {
  if (!draft || dialog.open || busy || !(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  if (key === 's') { event.preventDefault(); $('save').click(); }
  const shortcut = {b:'bold',i:'italic',k:'link'}[key];
  if (shortcut && event.target === body) { event.preventDefault(); format(shortcut); }
});
run(refresh);
