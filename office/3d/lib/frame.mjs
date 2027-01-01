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

// Distance at which a subject of w × h metres takes `fillW` of the width and at most `fillH` of the height.
export function distanceFor({ w, h, fillW, fillH }, aspect, fovDeg) {
  const t = Math.tan((fovDeg * Math.PI) / 360); // tan(vertical fov / 2)
  const byW = w / (fillW * 2 * t * aspect);
  const byH = h / (fillH * 2 * t);
  return Math.max(byW, byH);
}
// Share of the screen width the subject takes at distance d (what the tests assert ≥ 0.6 in portrait).
export function widthShare(w, d, aspect, fovDeg) {
  return w / (2 * d * Math.tan((fovDeg * Math.PI) / 360) * aspect);
}

// model: true only while that floor's MAYA model is mounted; any other case is framed for the built-in layout.
export function frameFor(view, aspect, { model = false } = {}) {
  const s0 = SUBJECT[view] ?? SUBJECT['2F'];
  const s = model || view === 'ext' ? s0 : { ...s0, ...BUILTIN[view] };
  const a = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 1;
  const fov = fovFor(a);
  const base = len(s.dir);
  // Never closer than the default preset distance on a wide screen; pull back only as far as the framing needs.
  const dist = Math.max(distanceFor(s, a, fov), a >= PORTRAIT_ASPECT ? base * 0.85 : 0);
  const unit = s.dir.map((x) => x / base);
  return { fov, dist, dir: unit, target: s.target.slice(), maxDist: Math.max(s.maxDist, dist * 1.4), share: widthShare(s.w, dist, a, fov), model };
}
