// RN 101 3D HQ (RN-OFFICE-006) — floor-title text and the label-avoidance algorithm. Pure: no DOM, no Three.js.
// The floor title is no longer a 3D sprite at a fixed point (it sat behind the wall or on top of other labels); it is a
// screen label pinned to the top-left of the 3D view that follows the current view. The other 3D labels are arranged
// on the screen each frame: a label whose sight line hits a wall is pulled to the wall face, and overlapping boxes are
// moved apart in priority order (status box > room name > everything else).
export const FLOOR_TITLE = { '1F': 'RN 101｜1F 接待大廳', '2F': 'RN 101｜2F AI 員工辦公區', '3F': 'RN 101｜3F MANAGER ROOM' };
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

// RN-OFFICE-007: an anchor this far outside the screen (half a screen width sideways, half a screen height up/down)
// hides its label instead of squeezing it onto an edge; it comes back when the anchor returns. Pure.
export function farOffscreen(p, screen) {
  const hx = screen.w / 2, hy = screen.h / 2;
  return p.x < -hx || p.x > screen.w + hx || p.y < -hy || p.y > screen.h + hy;
}

const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
// boxes: [{ id, x, y, w, h, pri, fixed? }]. fixed boxes (DOM status boxes, the floor title) never move and are placed first.
// Others are placed by priority (high first; ties by id): clamped into `bounds`, then, while they cover a placed box by
// more than the aim, moved up / down / sideways in growing steps, taking the first free spot (else the least-bad one).
// RN-OFFICE-007: the candidate spots grow from the CLAMPED position (an anchor far off screen would otherwise make every
// candidate clamp to the same edge spot); the reported dx / dy are still measured from the ORIGINAL anchor.
// The search reuses one scratch box, so a frame with few labels allocates almost nothing beyond the result rows.
// Returns [{ id, x, y, dx, dy, overlap }] in input order; (x, y) is the new centre.
export function avoidOverlap(boxes, { bounds = { x0: 0, y0: 0, x1: 1e9, y1: 1e9 }, limit = MAX_OVERLAP } = {}) {
  const cx = (b, x) => Math.min(Math.max(x, bounds.x0 + b.w / 2), Math.max(bounds.x1 - b.w / 2, bounds.x0 + b.w / 2));
  const cy = (b, y) => Math.min(Math.max(y, bounds.y0 + b.h / 2), Math.max(bounds.y1 - b.h / 2, bounds.y0 + b.h / 2));
  const placed = [], res = new Map();
  const order = [...boxes].sort((a, b) => (b.fixed ? 1 : 0) - (a.fixed ? 1 : 0) || b.pri - a.pri || String(a.id).localeCompare(String(b.id)));
  const cost = (c) => { let m = 0; for (let i = 0; i < placed.length; i++) { const o = overlapRatio(c, placed[i]); if (o > m) m = o; } return m; };
  const scratch = { x: 0, y: 0, w: 0, h: 0 };
  for (const b of order) {
    if (b.fixed) { placed.push(b); res.set(b.id, { id: b.id, x: b.x, y: b.y, dx: 0, dy: 0, overlap: 0 }); continue; }
    const baseX = cx(b, b.x), baseY = cy(b, b.y);
    scratch.w = b.w; scratch.h = b.h; scratch.x = baseX; scratch.y = baseY;
    let bestX = baseX, bestY = baseY, bestCost = cost(scratch);
    if (bestCost > AIM) {
      search: for (let k = 1; k <= 14; k++) {
        const s = k * 0.5;
        for (let d = 0; d < DIRS.length; d++) {
          scratch.x = cx(b, baseX + DIRS[d][0] * s * b.w * 0.5); scratch.y = cy(b, baseY + DIRS[d][1] * s * b.h);
          const c = cost(scratch);
          if (c < bestCost - 1e-9) { bestX = scratch.x; bestY = scratch.y; bestCost = c; if (c <= AIM) break search; }
        }
      }
    }
    placed.push({ x: bestX, y: bestY, w: b.w, h: b.h });
    res.set(b.id, { id: b.id, x: bestX, y: bestY, dx: bestX - b.x, dy: bestY - b.y, overlap: bestCost });
  }
  return boxes.map((b) => res.get(b.id));
}
