// RN OWNER CENTER V1.0 — read-only collector for the PUBLIC sandbox repository (GET requests only).
// Same code in Node (CLI/CI, optional server-side token) and in the browser (never a token; 60 requests/hour/IP).
// Every source is fetched independently: one failure marks that source unavailable, it never aborts the rest and
// is never replaced by a stale local copy. A truncated listing or tree is an error, not a partial answer.
import { CANON_BRANCH, LEDGER_BRANCH, SEATS } from './core.mjs';

export const API = 'https://api.github.com';
export const MAX_PAGES = 30;
export const BOARD_ISSUE = 2;

export class FetchError extends Error {
  constructor(code, status = null) { super(code); this.code = code; this.status = status; }
}

// RN-OFFICE-008: only GET responses of this public repository may be cached (by ETag), nothing else.
export const CACHE_PREFIX = 'repos/ZHENJIFRUIT/rn-cloud-sandbox/';

// etagStore (optional, browsers only): { get(key) → {etag, body, at} | null, set(key, {etag, body, at}) }. Without it the
// client behaves exactly as before. With it, a cached ETag is sent as If-None-Match; a 304 means GitHub just confirmed the
// data did not change, so the cached body IS the current data (and the call is not counted against the read limit).
// The cache is never used for a source that failed to read: it only answers a 304.
export function makeClient({ fetchImpl = globalThis.fetch, token = null, etagStore = null, now = () => Date.now() } = {}) {
  const rate = { remaining: null, limit: null, reset: null, calls: 0, calls200: 0, calls304: 0 };
  const store = (fn) => { try { return fn(); } catch { return null; } }; // a broken store never breaks a read
  async function get(path) {
    const headers = { accept: 'application/vnd.github+json' };
    if (token) headers.authorization = `Bearer ${token}`;
    const cacheable = !!etagStore && path.startsWith(CACHE_PREFIX);
    const hit = cacheable ? store(() => etagStore.get(path)) : null;
    if (hit && typeof hit.etag === 'string' && hit.etag && hit.body !== undefined) headers['if-none-match'] = hit.etag;
    let res;
    try { res = await fetchImpl(`${API}/${path}`, { headers, cache: 'no-store' }); } catch { throw new FetchError('NETWORK'); }
    rate.calls++;
    if (res.status === 304) rate.calls304++; else if (res.ok) rate.calls200++;
    const h = (k) => res.headers?.get?.(k) ?? null;
    if (h('x-ratelimit-remaining') != null) { rate.remaining = Number(h('x-ratelimit-remaining')); rate.limit = Number(h('x-ratelimit-limit')); rate.reset = Number(h('x-ratelimit-reset')); }
    if (res.status === 404) throw new FetchError('NOT_FOUND', 404);
    if ((res.status === 403 || res.status === 429) && rate.remaining === 0) throw new FetchError('RATE_LIMITED', res.status);
    if (res.status === 304 && headers['if-none-match']) {
      store(() => etagStore.set(path, { etag: hit.etag, body: hit.body, at: now() })); // mark as recently used
      return structuredClone(hit.body);
    }
    if (!res.ok) throw new FetchError(`HTTP_${res.status}`, res.status);
    let body;
    try { body = await res.json(); } catch { throw new FetchError('INVALID_JSON'); }
    const etag = h('etag');
    if (cacheable && etag) store(() => etagStore.set(path, { etag, body: structuredClone(body), at: now() }));
    return body;
  }
  async function list(path) {
    const out = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const batch = await get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      if (!Array.isArray(batch)) throw new FetchError('INVALID_PAYLOAD');
      out.push(...batch);
      if (batch.length < 100) return out;
    }
    throw new FetchError('TRUNCATED');
  }
  return { get, list, rate };
}

const b64 = (s) => {
  const clean = String(s ?? '').replace(/\s/g, '');
  if (typeof Buffer !== 'undefined') return Buffer.from(clean, 'base64').toString('utf8');
  return new TextDecoder().decode(Uint8Array.from(atob(clean), (ch) => ch.charCodeAt(0)));
};
const slim = (c) => ({ id: c.id, user: { login: c.user?.login ?? '' }, created_at: c.created_at, updated_at: c.updated_at, body: c.body ?? '', html_url: c.html_url });
const fail = (e) => ({ ok: false, error: e instanceof FetchError ? e.code : 'ERROR' });

async function readTree(client, repo, branch, now) {
  const b = await client.get(`repos/${repo}/branches/${encodeURIComponent(branch)}`);
  const commit = b?.commit?.sha;
  const tree = b?.commit?.commit?.tree?.sha;
  if (!/^[0-9a-f]{40}$/.test(commit ?? '') || !/^[0-9a-f]{40}$/.test(tree ?? '')) throw new FetchError('INVALID_PAYLOAD');
  const t = await client.get(`repos/${repo}/git/trees/${tree}?recursive=1`);
  if (!t || !Array.isArray(t.tree) || typeof t.truncated !== 'boolean') throw new FetchError('INVALID_PAYLOAD');
  if (t.truncated) throw new FetchError('TRUNCATED');
  // Every entry must be well formed; a malformed listing must not look like "no STOP file".
  const okEntry = (x) => x && typeof x.path === 'string' && x.path !== '' && ['blob', 'tree', 'commit'].includes(x.type) && /^[0-9a-f]{40}$/.test(x.sha ?? '');
  if (!t.tree.every(okEntry)) throw new FetchError('INVALID_PAYLOAD');
  const blobs = Object.fromEntries(t.tree.filter((x) => x.type === 'blob').map((x) => [x.path, x.sha]));
  return { ok: true, fetchedAt: now(), commit, paths: Object.keys(blobs), blobs };
}

async function readJsonBlob(client, repo, sha) {
  const blob = await client.get(`repos/${repo}/git/blobs/${sha}`);
  if (blob?.encoding !== 'base64') throw new FetchError('INVALID_PAYLOAD');
  try { return JSON.parse(b64(blob.content)); } catch { throw new FetchError('INVALID_JSON'); }
}

// Returns the raw sources core.project() expects. Comment bodies stay in memory for parsing; the snapshot that
// project() returns carries none of them.
export async function collect({ repo, fetchImpl, token = null, now = () => new Date().toISOString(), etagStore = null } = {}) {
  const client = makeClient({ fetchImpl, token, etagStore });
  const src = { repo, collectedAt: now(), board: null, inboxes: null, ledger: null, trees: {}, grants: {} };
  try {
    const comments = await client.list(`repos/${repo}/issues/${BOARD_ISSUE}/comments`);
    src.board = { ok: true, fetchedAt: now(), comments: comments.map(slim) };
  } catch (e) { src.board = fail(e); }
  try {
    const issues = await client.list(`repos/${repo}/issues?state=all`);
    const inbox = issues.filter((i) => !i.pull_request && /^\[RN-INBOX\] [A-Z]+$/.test(i.title ?? ''));
    const out = [];
    for (const i of inbox) out.push({ number: i.number, title: i.title, comments: (await client.list(`repos/${repo}/issues/${i.number}/comments`)).map(slim) });
    src.inboxes = { ok: true, fetchedAt: now(), issues: out };
  } catch (e) { src.inboxes = fail(e); }
  for (const branch of [CANON_BRANCH, LEDGER_BRANCH]) {
    try { src.trees[branch] = await readTree(client, repo, branch, now); } catch (e) { src.trees[branch] = fail(e); }
  }
  const lt = src.trees[LEDGER_BRANCH];
  if (lt.ok && lt.blobs['dispatch/ledger.json']) {
    try {
      const data = await readJsonBlob(client, repo, lt.blobs['dispatch/ledger.json']);
      if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.entries)) throw new FetchError('INVALID_PAYLOAD');
      src.ledger = { ok: true, fetchedAt: now(), commit: lt.commit, data };
    } catch (e) { src.ledger = fail(e); }
  } else src.ledger = lt.ok ? { ok: false, error: 'NOT_FOUND' } : { ok: false, error: lt.error };
  const ct = src.trees[CANON_BRANCH];
  if (ct.ok) {
    for (const seat of SEATS) {
      const sha = ct.blobs[`duty/${seat}.json`];
      if (!sha) continue;
      try {
        const grant = await readJsonBlob(client, repo, sha);
        if (!grant || typeof grant !== 'object' || Array.isArray(grant)) throw new FetchError('INVALID_PAYLOAD');
        src.grants[seat] = { ok: true, grant };
      } catch (e) { src.grants[seat] = fail(e); }
    }
  }
  // Blob maps are only needed above; keep the source object small.
  for (const t of Object.values(src.trees)) delete t.blobs;
  src.rate = { ...client.rate };
  return src;
}
