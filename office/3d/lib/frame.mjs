// RN 101 3D HQ (RN-OFFICE-004) — default camera framing from the screen aspect ratio. Pure: no DOM, no Three.js.
// The camera keeps the direction of the RN-OFFICE-003 presets and only changes its distance (and fov on narrow
// portrait screens) so the main subject fills a fixed share of the screen: on an iPhone held upright the furniture
// takes at least 60 % of the width instead of leaving wide empty margins, and the exterior always fits whole.
export const PORTRAIT_ASPECT = 0.8;
export const fovFor = (aspect) => (aspect < PORTRAIT_ASPECT ? 62 : 45);
// (ext: w counts the front face, which is nearer the camera than the look-at point, so it is larger than the 26.4 m wall.)
// subject: width × height (m) of what must be in view; fill: share of the screen width (portrait) the subject takes.
// dir: camera offset from the look-at target, as in the presets (its length is the landscape default distance).
export const SUBJECT = {
  ext: { w: 36, h: 15, fillW: 0.9, fillH: 0.85, dir: [0, 4, 42], target: [0, 5, 0], maxDist: 80 },
  '1F': { w: 16.5, h: 13, fillW: 0.72, fillH: 0.8, dir: [0, 16.2, 15], target: [0, 0.8, 0], maxDist: 40 },
  '2F': { w: 21, h: 13, fillW: 0.72, fillH: 0.8, dir: [0, 16.2, 15], target: [0, 0.8, 0], maxDist: 40 },
  '3F': { w: 9.5, h: 9, fillW: 0.72, fillH: 0.8, dir: [0, 16.2, 15], target: [0, 0.8, 0], maxDist: 40 },
};
// The built-in floors (no MAYA model mounted, e.g. the file failed verification) fill the whole 26 m shell, so they are
// framed for that width; only a mounted model is framed tighter.
export const BUILTIN = {
  '1F': { w: 26, h: 18, fillW: 0.85, fillH: 0.85 },
  '2F': { w: 26, h: 18, fillW: 0.85, fillH: 0.85 },
  '3F': { w: 26, h: 18, fillW: 0.85, fillH: 0.85 },
};
const len = (v) => Math.hypot(v[0], v[1], v[2]);

// RN-OFFICE-005: on a portrait screen the floors are turned 90° about the y axis (camera on the +x side, the room's long
// side runs up/down the screen) and looked at from a steeper angle, so the floor depth takes more of the screen height.
// The lift hall (x +10, z -8.7) is inside the framed box and stays in view; the floor label sits at the front edge.
// BOX: the world-space bounding box (x/z in metres, hgt above the floor) of each floor as built, lift frame included:
// the MAYA rooms' GLB bounds plus the fixed lift frame. The built-in fallback fills the 26 m shell.
export const PORTRAIT_FLOOR_FOV = 30; // narrow lens: less perspective growth toward the camera, so the floor keeps more height
export const PORTRAIT_DIR = [9, 21, 0];
export const BOX = {
  model: {
    '1F': { x0: -8, x1: 11.63, z0: -9, z1: 3, hgt: 4.5 },
    '2F': { x0: -10, x1: 11.63, z0: -9.1, z1: 3, hgt: 3.6 },
    '3F': { x0: -5, x1: 11.63, z0: -8.95, z1: -1.74, hgt: 3.6 },
  },
  builtin: {
    '1F': { x0: -13.1, x1: 13, z0: -9.1, z1: 9, hgt: 3.1 },
    '2F': { x0: -13.1, x1: 13, z0: -9.1, z1: 9, hgt: 3.1 },
    '3F': { x0: -13.1, x1: 13, z0: -9.1, z1: 9, hgt: 3.1 },
  },
  fillW: 0.96, fillH: 0.92,
};
// The lift label is a camera-facing sprite (2.5 m wide) beside the lift frame; the fit box grows by its reach on the
// screen-right (-z) side so the label is never clipped (RN-OFFICE-005 review).
export const LABEL_MARGIN = 2.4;
export const fitBox = (b) => ({ ...b, z0: b.z0 - LABEL_MARGIN });
const centre = (b) => [(b.x0 + b.x1) / 2, b.hgt / 2, (b.z0 + b.z1) / 2];
// Screen extent (fractions of the screen width / height, centred) of a box seen from `dist` along unit `dir` at `target`.
export function projectBox(box, { dir, target, dist, fov }, aspect) {
  const f = dir.map((x) => -x), r0 = [-f[2], 0, f[0]]; // f × (0,1,0)
  const rl = len(r0), r = r0.map((x) => x / rl);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]; // r × f
  const t = Math.tan((fov * Math.PI) / 360);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const cx of [box.x0, box.x1]) for (const cz of [box.z0, box.z1]) for (const cy of [0, box.hgt]) {
    const v = [cx - target[0] - dir[0] * dist, cy - target[1] - dir[1] * dist, cz - target[2] - dir[2] * dist];
    const fw = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
    const nx = (v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) / (fw * t * aspect), ny = (v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / (fw * t);
    x0 = Math.min(x0, nx); x1 = Math.max(x1, nx); y0 = Math.min(y0, ny); y1 = Math.max(y1, ny);
  }
  return { wShare: (x1 - x0) / 2, hShare: (y1 - y0) / 2, maxAbsX: Math.max(-x0, x1), maxAbsY: Math.max(-y0, y1) };
}
// Smallest distance at which the box fits (width ≤ fillW, height ≤ fillH, nothing past the screen edge).
export function portraitFrame(view, aspect, model) {
  const box = fitBox((model ? BOX.model : BOX.builtin)[view] ?? BOX.model['2F']);
  const fov = PORTRAIT_FLOOR_FOV, base = len(PORTRAIT_DIR), dir = PORTRAIT_DIR.map((x) => x / base), target = centre(box);
  const fits = (dist) => { const p = projectBox(box, { dir, target, dist, fov }, aspect); return p.wShare <= BOX.fillW && p.hShare <= BOX.fillH && p.maxAbsX <= 0.98 && p.maxAbsY <= 0.96; };
  let lo = 3, hi = 200;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
  return { fov, dist: hi, dir, target, ...projectBox(box, { dir, target, dist: hi, fov }, aspect) };
}

// Distance at which a subject of w × h metres takes `fillW` of the width and at most `fillH` of the height.
export function distanceFor({ w, h, fillW, fillH }, aspect, fovDeg) {
  const t = Math.tan((fovDeg * Math.PI) / 360); // tan(vertical fov / 2)
  const byW = w / (fillW * 2 * t * aspect);
  const byH = h / (fillH * 2 * t);
  return Math.max(byW, byH);
}
// Share of the screen width the subject takes at distance d.
export function widthShare(w, d, aspect, fovDeg) {
  return w / (2 * d * Math.tan((fovDeg * Math.PI) / 360) * aspect);
}

// model: true only while that floor's MAYA model is mounted; any other case is framed for the built-in layout.
export function frameFor(view, aspect, { model = false } = {}) {
  const s0 = SUBJECT[view] ?? SUBJECT['2F'];
  const s = model || view === 'ext' ? s0 : { ...s0, ...BUILTIN[view] };
  const a = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 1;
  if (a < PORTRAIT_ASPECT && view !== 'ext' && BOX.model[view]) {
    const p = portraitFrame(view, a, model);
    return { fov: p.fov, dist: p.dist, dir: p.dir, target: p.target, maxDist: Math.max(s.maxDist, p.dist * 1.4), share: p.wShare, hShare: p.hShare, turned: true, model };
  }
  const fov = fovFor(a);
  const base = len(s.dir);
  // Never closer than the default preset distance on a wide screen; pull back only as far as the framing needs.
  const dist = Math.max(distanceFor(s, a, fov), a >= PORTRAIT_ASPECT ? base * 0.85 : 0);
  const unit = s.dir.map((x) => x / base);
  return { fov, dist, dir: unit, target: s.target.slice(), maxDist: Math.max(s.maxDist, dist * 1.4), share: widthShare(s.w, dist, a, fov), turned: false, model };
}
