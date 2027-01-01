// Authorization Code with PKCE. No client secret and no scopes: search is public data.
const KEY = 'spotify';
const load = () => JSON.parse(localStorage.getItem(KEY) || '{}');
const save = (v) => localStorage.setItem(KEY, JSON.stringify(v));
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
export const clientId = () => load().clientId || '';
export const connected = () => !!load().refresh;
export const disconnect = () => save({ clientId: clientId() });

const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(48)));

export async function connect(id) {
  const verifier = random(), state = random();
  save({ clientId: id, verifier, state });
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: redirectUri(), state,
    code_challenge_method: 'S256', code_challenge: b64(new Uint8Array(hash)),
  }));
}

async function token(params) {
  const s = load();
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', body: new URLSearchParams({ client_id: s.clientId, ...params }),
  });
  if (!r.ok) {
    if (r.status < 500 && r.status !== 429) disconnect();
    throw new Error(r.status < 500 && r.status !== 429
      ? 'Your Spotify connection has expired. Connect again in Settings.'
      : 'Spotify sign-in is unavailable right now. Try again shortly.');
  }
  const t = await r.json();
  save({ clientId: s.clientId, access: t.access_token, refresh: t.refresh_token || s.refresh,
    expires: Date.now() + (t.expires_in - 60) * 1000 });
}

// Returns true if this page load was the return trip from Spotify.
export async function finishConnect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return false;
  history.replaceState(null, '', redirectUri());
  const s = load();
  if (!s.state || q.get('state') !== s.state) throw new Error('Spotify sign-in could not be verified. Try connecting again.');
  if (q.has('error')) throw new Error('Spotify sign-in was cancelled.');
  await token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: s.verifier });
  return true;
}

let refreshing;
let quotaHit = false;
const cache = new Map();
export async function searchAlbums(query) {
  if (!connected()) throw new Error('Connect Spotify in Settings first.');
  if (cache.has(query)) return cache.get(query);
  if (quotaHit) throw new Error('Your Spotify request quota is used up. Try again later.');
  const linked = (query.match(/(?:open\.spotify\.com\/(?:intl-[\w-]+\/)?album\/|spotify:album:)([A-Za-z0-9]+)/) || [])[1];
  for (let attempt = 0; ; attempt++) {
    if (Date.now() > load().expires) {
      refreshing ||= token({ grant_type: 'refresh_token', refresh_token: load().refresh }).finally(() => { refreshing = null; });
      await refreshing;
    }
    const r = await fetch('https://api.spotify.com/v1/' + (linked ? 'albums/' + linked : 'search?' + new URLSearchParams({ q: query, type: 'album', limit: 10 })),
      { headers: { Authorization: 'Bearer ' + load().access } });
    if (r.ok) {
      const items = (linked ? [await r.json()] : (await r.json()).albums.items).filter(Boolean).map((a) => ({
        id: a.id, title: a.name, artist: a.artists.map((x) => x.name).join(', '),
        year: (a.release_date || '').slice(0, 4), img: (a.images[1] || a.images[0] || {}).url || '',
      }));
      cache.set(query, items);
      return items;
    }
    if (r.status === 401 && attempt < 1) { save({ ...load(), expires: 0 }); continue; }
    if (r.status === 401) { disconnect(); throw new Error('Your Spotify connection has expired. Connect again in Settings.'); }
    if (r.status === 429) {
      const body = await r.text();
      if (body.includes('QUOTA_EXCEEDED')) { quotaHit = true; throw new Error('Your Spotify request quota is used up. Try again later.'); }
      const wait = Number(r.headers.get('Retry-After')) || 2;
      if (attempt < 2 && wait <= 10) { await new Promise((ok) => setTimeout(ok, wait * 1000)); continue; }
      throw new Error(`Spotify is limiting requests. Try again in ${wait} seconds.`);
    }
    if (r.status === 403) throw new Error('Spotify refused access. Check that the app owner has Premium and that your account is listed under User Management in the Spotify Dashboard.');
    if (r.status === 404) throw new Error('Spotify could not find that album.');
    throw new Error(r.status >= 500 ? 'Spotify is having problems. Try again shortly.' : `Spotify could not run that search (error ${r.status}).`);
  }
}
