// RN SELECT progressive enhancement. No network, no cookies, no tracking: favourites and browsing history are kept
// only in this browser's localStorage. Without JavaScript every page still works except those two lists.
(() => {
  const FAV = 'rnsel.fav.v1';
  const HIS = 'rnsel.his.v1';
  const MAX = { [FAV]: 200, [HIS]: 50 };
  const ID = /^RS-\d{4}$/;
  // Storage can be missing or blocked (private mode, quota): every read and write is guarded and lists are re-validated.
  const read = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && ID.test(x)).slice(0, MAX[k]) : []; } catch { return []; } };
  const write = (k, a) => { try { localStorage.setItem(k, JSON.stringify(a.slice(0, MAX[k]))); return true; } catch { return false; } };
  let storageOk = true;
  try { const t = '__rnsel'; localStorage.setItem(t, '1'); localStorage.removeItem(t); } catch { storageOk = false; }

  // Browsing history: a product page records its id at the front (most recent first, no duplicates).
  const view = document.querySelector('[data-view]');
  if (view && storageOk && ID.test(view.dataset.view)) write(HIS, [view.dataset.view, ...read(HIS).filter((x) => x !== view.dataset.view)]);

  // Favourite buttons (cards and the product page). Hidden until storage is known to work.
  const paint = () => {
    const favs = new Set(read(FAV));
    for (const b of document.querySelectorAll('[data-fav]')) {
      const on = favs.has(b.dataset.fav);
      b.setAttribute('aria-pressed', String(on));
      const label = b.querySelector('[data-fav-label]');
      if (label) label.textContent = on ? '已收藏' : '加入收藏';
    }
  };
  if (storageOk) {
    for (const b of document.querySelectorAll('[data-fav]')) {
      b.hidden = false;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        const id = b.dataset.fav;
        const favs = read(FAV);
        write(FAV, favs.includes(id) ? favs.filter((x) => x !== id) : [id, ...favs]);
        paint();
        if (document.querySelector('[data-local="favorites"]')) showLocal();
      });
    }
    paint();
  }

  // Favourites / history pages: show the saved cards in saved order; ids no longer on the site are ignored.
  const local = document.querySelector('[data-local]');
  function showLocal() {
    if (!local) return;
    const key = local.dataset.local === 'favorites' ? FAV : HIS;
    const ids = storageOk ? read(key) : [];
    const grid = local.querySelector('[data-local-grid]');
    const cards = new Map([...grid.children].map((el) => [el.dataset.id, el]));
    for (const el of cards.values()) el.hidden = true;
    let shown = 0;
    for (const id of ids) { const el = cards.get(id); if (el) { el.hidden = false; grid.appendChild(el); shown++; } }
    local.querySelector('[data-local-empty]').hidden = shown > 0;
    local.querySelector('[data-local-tools]').hidden = shown === 0;
  }
  if (local) {
    showLocal();
    local.querySelector('[data-local-clear]').addEventListener('click', () => { write(local.dataset.local === 'favorites' ? FAV : HIS, []); paint(); showLocal(); });
  }

  // Search page: filters the cards already in the page by ?q= (all words must match; full/half width and case folded).
  const sp = document.querySelector('[data-search-page]');
  if (sp) {
    const norm = (s) => s.normalize('NFKC').toLowerCase().trim();
    const input = sp.querySelector('input');
    const count = sp.querySelector('[data-count]');
    const empty = sp.querySelector('[data-empty]');
    const cards = [...sp.querySelectorAll('[data-search-grid] .card')].map((el) => ({ el, hay: norm(el.dataset.hay || '') }));
    const q = new URLSearchParams(location.search).get('q') || '';
    input.value = q.slice(0, 40);
    const top = document.getElementById('q-top');
    if (top) top.value = input.value;
    const apply = () => {
      const terms = norm(input.value).split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const c of cards) { const hit = terms.every((t) => c.hay.includes(t)); c.el.hidden = !hit; if (hit) shown++; }
      count.textContent = terms.length ? `「${input.value.trim()}」找到 ${shown} 件` : `全部 ${cards.length} 件`;
      empty.hidden = shown > 0;
    };
    input.addEventListener('input', apply);
    apply();
  }
})();
