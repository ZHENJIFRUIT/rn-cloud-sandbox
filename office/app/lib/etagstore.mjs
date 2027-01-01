// RN-OFFICE-008 — browser-side ETag cache for makeClient({ etagStore }). Pure: the storage object (localStorage-like) is passed in.
// Only public GitHub GET bodies are kept (makeClient decides what may be stored). Limits: 2 MB in total (oldest-used entries are
// deleted first), an entry above 512 KB is not stored. Storage that is missing, disabled or full never throws: it just caches nothing.
export const PREFIX = 'rn.etag:';
export const MAX_TOTAL = 2 * 1024 * 1024;
export const MAX_ENTRY = 512 * 1024;
const size = (text) => new TextEncoder().encode(text).length; // bytes, not UTF-16 units

export function makeEtagStore(storage, { maxTotal = MAX_TOTAL, maxEntry = MAX_ENTRY } = {}) {
  const keys = () => { const out = []; for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k?.startsWith(PREFIX)) out.push(k); } return out; };
  const read = (k) => { try { const o = JSON.parse(storage.getItem(k)); return o && typeof o.etag === 'string' && typeof o.at === 'number' && 'body' in o ? o : null; } catch { return null; } };
  const drop = (k) => { try { storage.removeItem(k); } catch { /* ignore */ } };
  return {
    get(key) {
      try { const o = read(PREFIX + key); if (!o) drop(PREFIX + key); return o; } catch { return null; }
    },
    set(key, entry) {
      try {
        const k = PREFIX + key;
        const text = JSON.stringify({ etag: entry.etag, at: entry.at, body: entry.body });
        if (size(text) > maxEntry) { drop(k); return false; }
        const others = keys().filter((x) => x !== k).map((x) => ({ k: x, at: read(x)?.at ?? -1, n: size(storage.getItem(x) ?? '') })).sort((a, b) => a.at - b.at);
        let total = others.reduce((a, o) => a + o.n, 0) + size(text);
        while (total > maxTotal && others.length) { const o = others.shift(); drop(o.k); total -= o.n; }
        storage.setItem(k, text);
        return true;
      } catch {
        try { drop(PREFIX + key); } catch { /* ignore */ }
        return false;
      }
    },
    clear() { for (const k of keys()) drop(k); },
    bytes() { try { return keys().reduce((a, k) => a + size(storage.getItem(k) ?? ''), 0); } catch { return 0; } },
  };
}
