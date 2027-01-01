// RN 101 3D HQ (RN-OFFICE-006) — floor-title text and the label-avoidance algorithm. Pure: no DOM, no Three.js.
// The floor title is no longer a 3D sprite at a fixed point (it sat behind the wall or on top of other labels); it is a
// screen label pinned to the top-left of the 3D view that follows the current view. The other 3D labels are arranged
// on the screen each frame: a label whose sight line hits a wall is pulled to the wall face, and overlapping boxes are
// moved apart in priority order (status box > room name > everything else).
export const FLOOR_TITLE = { '1F': 'RN 101｜1F 接待大廳', '2F': 'RN 101｜2F AI 員工辦公區', '3F': 'RN 101｜3F 董事長辦公室' };
// Exterior (and any unknown view): no title.
export const floorTitle = (view) => FLOOR_TITLE[view] ?? '';
export const PRI = { status: 3, room: 2, other: 1 };
export const MAX_OVERLAP = 0.2; // share of the smaller box that another box may cover
const AIM = 0.12;               // the arranger aims lower than the limit so rounding never tips a pair over it

// Box: { x, y, w, h } — centre and size in px (y down).
export function overlapRatio(a, b) {
  const ox = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2);
  const oy = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
  if (ox <= 0 || oy <= 0) return 0;
  return (ox * oy) / Math.min(a.w * a.h, b.w * b.h);
}
export const worstOverlap = (boxes) => {
  let m = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) m = Math.max(m, overlapRatio(boxes[i], boxes[j]));
  return m;
};
export const insideBounds = (b, r) => b.x - b.w / 2 >= r.x0 - 0.5 && b.x + b.w / 2 <= r.x1 + 0.5 && b.y - b.h / 2 >= r.y0 - 0.5 && b.y + b.h / 2 <= r.y1 + 0.5;

// boxes: [{ id, x, y, w, h, pri, fixed? }]. fixed boxes (DOM status boxes, the floor title) never move and are placed first.
// Others are placed by priority (high first; ties by id): clamped into `bounds`, then, while they cover a placed box by
// more than the aim, moved up / down / sideways in growing steps, taking the first free spot (else the least-bad one).
// Returns [{ id, x, y, dx, dy, overlap }] in input order; (x, y) is the new centre.
export function avoidOverlap(boxes, { bounds = { x0: 0, y0: 0, x1: 1e9, y1: 1e9 }, limit = MAX_OVERLAP } = {}) {
  const clamp = (b) => {
    const x = Math.min(Math.max(b.x, bounds.x0 + b.w / 2), Math.max(bounds.x1 - b.w / 2, bounds.x0 + b.w / 2));
    const y = Math.min(Math.max(b.y, bounds.y0 + b.h / 2), Math.max(bounds.y1 - b.h / 2, bounds.y0 + b.h / 2));
    return { ...b, x, y };
  };
  const placed = [], res = new Map();
  const order = [...boxes].sort((a, b) => (b.fixed ? 1 : 0) - (a.fixed ? 1 : 0) || b.pri - a.pri || String(a.id).localeCompare(String(b.id)));
  const cost = (c) => placed.reduce((m, p) => Math.max(m, overlapRatio(c, p)), 0);
  for (const b of order) {
    if (b.fixed) { placed.push(b); res.set(b.id, { id: b.id, x: b.x, y: b.y, dx: 0, dy: 0, overlap: 0 }); continue; }
    let best = clamp(b), bestCost = cost(best);
    if (bestCost > AIM) {
      const cands = [];
      for (let k = 1; k <= 14; k++) {
        const s = k * 0.5;
        for (const [ux, uy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          cands.push(clamp({ ...b, x: b.x + ux * s * b.w * 0.5, y: b.y + uy * s * b.h }));
        }
      }
      for (const c of cands) {
        const k = cost(c);
        if (k < bestCost - 1e-9) { best = c; bestCost = k; if (k <= AIM) break; }
      }
    }
    placed.push(best);
    res.set(b.id, { id: b.id, x: best.x, y: best.y, dx: best.x - b.x, dy: best.y - b.y, overlap: bestCost });
  }
  return boxes.map((b) => res.get(b.id));
}
