import * as spotify from './spotify.js';
const $ = (s) => document.querySelector(s);
const main = $('#main');
let albums = JSON.parse(localStorage.getItem('albums') || '{}');
let editions = [], tab = 'new', query = '', results = null;

function h(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null));
  return e;
}
const say = (text) => { $('#msg').textContent = text; $('#msg').hidden = !text; };
const persist = () => { localStorage.setItem('albums', JSON.stringify(albums)); render(); };
const byDate = (k) => (a, b) => (b[k] || '').localeCompare(a[k] || '');

function card(a) {
  const mine = albums[a.id], rating = mine?.rating || 0;
  const rate = (n) => {
    if (n === rating) { // tapping the current rating clears it
      const { rating: _, listened: __, ...rest } = mine;
      albums[a.id] = rest;
    } else albums[a.id] = { added: new Date().toISOString(), ...a, ...mine, rating: n, listened: mine?.listened || new Date().toISOString() };
    persist();
  };
  const stars = h('div', { className: 'stars' }, ...[1, 2, 3, 4, 5].map((n) => {
    const b = h('button', { textContent: '★', className: n <= rating ? 'on' : '', onclick: () => rate(n) });
    b.setAttribute('aria-label', `Rate ${a.title} ${n} out of 5`);
    b.setAttribute('aria-pressed', n === rating);
    return b;
  }));
  // Saved on every keystroke, without a re-render so the keyboard stays open.
  const notes = mine && h('textarea', { className: 'notes', rows: 2, value: mine.notes || '', placeholder: 'Notes', ariaLabel: `Notes on ${a.title}`,
    oninput: (e) => { mine.notes = e.target.value; localStorage.setItem('albums', JSON.stringify(albums)); } });
  const toggle = mine
    ? h('button', { textContent: 'Remove', onclick: () => {
        if ((rating || mine.notes) && !confirm(`Remove ${a.title} and its rating and notes?`)) return;
        delete albums[a.id]; persist(); } })
    : h('button', { textContent: 'Listen later', onclick: () => { albums[a.id] = { ...a, added: new Date().toISOString() }; persist(); } });
  return h('article', { className: 'album' },
    a.img ? h('img', { src: a.img, alt: '', loading: 'lazy' }) : h('div', { className: 'noart' }),
    h('div', {}, h('strong', { textContent: a.title }), h('span', { textContent: [a.artist, a.year].filter(Boolean).join(' · ') }),
      notes, stars,
      h('div', { className: 'actions' },
        h('a', { className: 'btn', href: 'https://open.spotify.com/album/' + encodeURIComponent(a.id), target: '_blank', rel: 'noopener', textContent: 'Open in Spotify' }),
        toggle)));
}
const list = (items, empty) => items.length ? items.map(card) : [h('p', { className: 'dim', textContent: empty })];

async function search(q) {
  query = q.trim();
  if (!query) return;
  say('Searching…');
  try { results = await spotify.searchAlbums(query); say(''); } catch (e) { results = null; say(e.message); }
  render();
}

const views = {
  new: () => editions.length
    ? [h('p', { className: 'dim', textContent: 'Open an edition, then search for an album here or paste its Spotify link into Search.' }),
       ...editions.map((ed) => h('article', { className: 'album' }, h('div', {},
         h('strong', { textContent: ed.title }), h('span', { textContent: ed.date }),
         h('div', { className: 'actions' }, h('a', { className: 'btn', href: ed.url, target: '_blank', rel: 'noopener', textContent: 'Read on MopsNews' })))))]
    : [h('p', { className: 'dim', textContent: 'No editions loaded yet.' }),
       h('a', { className: 'btn', href: 'https://mopsnews.me/', target: '_blank', rel: 'noopener', textContent: 'Open MopsNews' })],
  search: () => {
    const input = h('input', { type: 'search', value: query, placeholder: 'Album, artist or Spotify link', ariaLabel: 'Album or artist' });
    return [h('form', { onsubmit: (e) => { e.preventDefault(); search(input.value); } }, input, h('button', { className: 'primary', textContent: 'Search' })),
      ...(results ? list(results, 'No albums found.') : [])];
  },
  queue: () => list(Object.values(albums).filter((a) => !a.rating).sort(byDate('added')), 'Nothing waiting. Save an album with “Listen later”.'),
  done: () => list(Object.values(albums).filter((a) => a.rating).sort(byDate('listened')), 'Rate your first album and it will count towards 1,000.'),
  settings: () => {
    const id = h('input', { value: spotify.clientId(), placeholder: 'Spotify Client ID', ariaLabel: 'Spotify Client ID', autocapitalize: 'off', spellcheck: false });
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: restore });
    return [h('h2', { textContent: 'Spotify' }),
      h('p', { textContent: spotify.connected() ? 'Connected.' : 'Not connected.' }),
      spotify.connected()
        ? h('button', { textContent: 'Disconnect', onclick: () => { spotify.disconnect(); render(); } })
        : h('div', {}, h('p', { className: 'dim' }, 'Redirect URI to add in the Spotify Dashboard: ', h('code', { textContent: spotify.redirectUri() })),
            h('form', { onsubmit: (e) => { e.preventDefault(); if (id.value.trim()) spotify.connect(id.value.trim()); } }, id, h('button', { className: 'primary', textContent: 'Connect' }))),
      h('h2', { textContent: 'Backup' }),
      h('p', { className: 'dim', textContent: 'Your ratings are stored only in this browser. Save a backup now and then.' }),
      h('div', { className: 'actions' }, h('button', { textContent: 'Save backup', onclick: backup }), h('button', { textContent: 'Restore backup', onclick: () => file.click() }), file)];
  },
};

function backup() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(albums, null, 1)], { type: 'application/json' }));
  h('a', { href: url, download: 'albums-backup.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function restore(e) {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    const ok = data && !Array.isArray(data) && Object.entries(data).every(([k, a]) => a && a.id === k && typeof a.title === 'string');
    if (!ok) throw 0;
    albums = { ...albums, ...data }; persist(); say('Backup restored.');
  } catch { say('That file is not an albums backup.'); }
}

function go(t) { tab = t; say(''); render(); scrollTo(0, 0); }
function render() {
  const n = Object.values(albums).filter((a) => a.rating).length;
  $('#count').textContent = n.toLocaleString('en-GB'); $('#bar').value = n;
  document.querySelectorAll('nav button').forEach((b) => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  main.replaceChildren(...views[tab]());
}
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => go(b.dataset.tab); });

render();
navigator.storage?.persist?.();
try { if (await spotify.finishConnect()) { go('search'); say('Spotify connected.'); } } catch (e) { go('settings'); say(e.message); }
try { editions = (await (await fetch('editions.json', { cache: 'no-cache' })).json()).editions; if (tab === 'new') render(); } catch { /* the New tab links to the site instead */ }
