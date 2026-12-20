// RN SELECT progressive enhancement: on-page search and the recommended-products carousel over the cards already in the HTML. No network, no storage,
// no tracking. Without JavaScript every card stays visible and category links still work.
(() => {
  const box = document.querySelector('[data-search]');
  if (!box) return;
  const input = box.querySelector('input');
  const count = box.querySelector('[data-count]');
  const empty = box.querySelector('[data-empty]');
  const extras = [...document.querySelectorAll('[data-hide-on-search]')];
  const norm = (s) => s.normalize('NFKC').toLowerCase().trim();
  // Both sides normalised the same way (full-width ↔ half-width, case), so typed text matches the card text.
  const cards = [...document.querySelectorAll('#grid .card')].map((el) => ({ el, hay: norm(el.dataset.hay || '') }));
  const apply = () => {
    const terms = norm(input.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const c of cards) {
      const hit = terms.every((t) => c.hay.includes(t));
      c.el.hidden = !hit;
      if (hit) shown++;
    }
    for (const e of extras) e.hidden = terms.length > 0;
    count.textContent = terms.length ? `找到 ${shown} 件` : `共 ${cards.length} 件`;
    empty.hidden = shown > 0;
  };
  box.hidden = false;
  input.addEventListener('input', apply);
  apply();
})();

// Carousel: auto-advances only when the visitor has not asked for reduced motion; always pausable (button), and
// stops for good once the visitor touches, scrolls, hovers or focuses it. Hidden tabs do not advance.
(() => {
  const rail = document.querySelector('[data-rail]');
  const btn = document.querySelector('[data-rail-toggle]');
  if (!rail || !btn || rail.children.length < 2) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let paused = false;
  let i = 0;
  const set = (p) => { paused = p; btn.setAttribute('aria-pressed', String(p)); btn.textContent = p ? '繼續輪播' : '暫停輪播'; rail.dataset.state = p ? 'paused' : 'playing'; };
  btn.hidden = false;
  set(false);
  btn.addEventListener('click', () => set(!paused));
  for (const ev of ['pointerdown', 'wheel', 'focusin', 'mouseenter']) rail.addEventListener(ev, () => set(true), { passive: true });
  setInterval(() => {
    if (paused || document.hidden) return;
    i = (i + 1) % rail.children.length;
    rail.scrollTo({ left: rail.children[i].offsetLeft - rail.offsetLeft, behavior: 'smooth' });
  }, 4500);
})();
