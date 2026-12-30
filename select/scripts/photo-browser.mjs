// Pure selection guard used by the strict browser photo check.
// Valid complete card inventory must lead to per-SKU detail visits even when a photo is missing;
// missing card/detail photos are separately reported as failures.
export function validPhotoCardInventory(cards, expected) {
  if (!Number.isSafeInteger(expected) || expected < 1 || !Array.isArray(cards) || cards.length !== expected) return false;
  return cards.every(c => c && typeof c.id === 'string' && /^RS-[0-9]{4}$/.test(c.id) && c.href === 'p/' + c.id + '.html')
    && new Set(cards.map(c => c.id)).size === expected;
}
