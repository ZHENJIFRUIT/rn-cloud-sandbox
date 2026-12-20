// RN SELECT progressive enhancement: on-page search over the cards already in the HTML. No network, no storage,
// no tracking. Without JavaScript every card stays visible and category links still work.
(() => {
  const box = document.querySelector('[data-search]');
  if (!box) return;
  const input = box.querySelector('input');
  const count = box.querySelector('[data-count]');
  const empty = box.querySelector('[data-empty]');
  const featured = document.getElementById('featured');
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
    if (featured) featured.closest('section').hidden = terms.length > 0;
    count.textContent = terms.length ? `找到 ${shown} 件` : `共 ${cards.length} 件`;
    empty.hidden = shown > 0;
  };
  box.hidden = false;
  input.addEventListener('input', apply);
  apply();
})();
