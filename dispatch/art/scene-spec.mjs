// RN-INFRA-013: declarative 3D scene format MAYA writes as JSON (rn-art-scene/1). Pure; no I/O.
// MAYA never writes or runs JavaScript for a scene: she writes data, this module validates it with an exact
// key allowlist and numeric bounds, and the trusted renderer (render.mjs) turns it into Three.js geometry.
// There is no field for a URL, path, texture, image, font, script, shader or external model, so none can be
// referenced; any unknown key (including __proto__/constructor) is refused.
import { createHash } from 'node:crypto';

export const SCENE_FORMAT = 'rn-art-scene/1';
export const SCENE_LIMITS = {
  bytes: 200_000, objects: 300, materials: 32, clips: 8, tracks: 48, keys: 48, duration: 30,
  triangles: 60_000, coord: 50, size: 20, depth: 8,
  keyGap: 0.01, // seconds between keys: far above float32 resolution at 30 s, even after rotation subdivision
};
export const SHAPES = {
  // shape → [size arity, triangles(segments)]
  box: [3, () => 12],
  plane: [2, () => 2],
  sphere: [1, (n) => 2 * n * (n / 2)],
  cylinder: [3, (n) => 4 * n],
  cone: [2, (n) => 3 * n],
  torus: [2, (n) => 2 * n * Math.max(6, n / 2)],
  capsule: [2, (n) => 2 * n * (n + 2)],
};
// RegExp.test coerces arrays to strings (["box"] → "box"), so every pattern check requires a real string first.
const strRe = (re) => ({ test: (v) => typeof v === 'string' && re.test(v) });
const ID = strRe(/^[a-z][a-z0-9-]{0,31}$/);
const HEX = strRe(/^#[0-9a-f]{6}$/);
const TITLE = strRe(/^[\p{L}\p{N} ._()-]{1,80}$/u);
const TASK = strRe(/^RN101-ART-\d{3}$/);

function keysExactly(o, required, optional = []) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.getPrototypeOf(o) !== Object.prototype) return false;
  const k = Object.keys(o);
  return required.every((x) => k.includes(x)) && k.every((x) => required.includes(x) || optional.includes(x));
}
const finite = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const vec = (v, n, lo, hi) => Array.isArray(v) && v.length === n && v.every((x) => finite(x, lo, hi));

export function estimateTriangles(o) {
  const n = o.segments ?? 16;
  return SHAPES[o.shape][1](n);
}

export function validateScene(input) {
  // Fail closed: any unexpected exception on hostile data is a refusal, never a crash of the caller.
  try { return validateSceneInner(input); } catch { return { ok: false, errs: ['SCENE_INVALID'] }; }
}

function validateSceneInner(input) {
  const errs = [];
  const fail = (e) => { if (errs.length < 20) errs.push(e); };
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(`${input}`, 'utf8');
  const sha256 = createHash('sha256').update(buf).digest('hex');
  const done = (extra = {}) => ({ ok: !errs.length, errs, bytes: buf.length, sha256, ...extra });
  if (buf.length > SCENE_LIMITS.bytes) { fail('SCENE_TOO_BIG'); return done(); }
  let spec;
  try { spec = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf)); } catch { fail('NOT_JSON'); return done(); }
  const C = SCENE_LIMITS.coord;
  if (!keysExactly(spec, ['format', 'title', 'task', 'author', 'original', 'background', 'camera', 'light', 'materials', 'objects'], ['animations'])) {
    fail('SCENE_KEYS'); return done();
  }
  if (spec.format !== SCENE_FORMAT) fail('FORMAT');
  if (typeof spec.title !== 'string' || !TITLE.test(spec.title)) fail('TITLE');
  if (typeof spec.task !== 'string' || !TASK.test(spec.task)) fail('TASK');
  if (spec.author !== 'MAYA') fail('AUTHOR');
  if (spec.original !== true) fail('ORIGINAL_REQUIRED');
  if (typeof spec.background !== 'string' || !HEX.test(spec.background)) fail('BACKGROUND');
  const cam = spec.camera;
  if (!keysExactly(cam, ['position', 'target', 'fov']) || !vec(cam.position, 3, -C, C) || !vec(cam.target, 3, -C, C) || !finite(cam.fov, 15, 90)) fail('CAMERA');
  const li = spec.light;
  if (!keysExactly(li, ['ambient', 'direction', 'intensity']) || !finite(li.ambient, 0, 1) || !vec(li.direction, 3, -1, 1) ||
      Math.hypot(...(Array.isArray(li.direction) ? li.direction : [0])) < 0.1 || !finite(li.intensity, 0, 3)) fail('LIGHT');
  const mats = spec.materials;
  if (!keysExactly(mats, Object.keys(mats ?? {})) || Object.keys(mats ?? {}).length < 1 || Object.keys(mats).length > SCENE_LIMITS.materials) fail('MATERIALS');
  else for (const [name, m] of Object.entries(mats)) {
    if (!ID.test(name) || !keysExactly(m, ['color'], ['emissive', 'roughness', 'metalness']) || !HEX.test(m.color) ||
        (m.emissive !== undefined && !HEX.test(m.emissive)) || (m.roughness !== undefined && !finite(m.roughness, 0, 1)) ||
        (m.metalness !== undefined && !finite(m.metalness, 0, 1))) fail(`MATERIAL:${name.slice(0, 32)}`);
  }
  const objs = spec.objects; const ids = new Map(); let triangles = 0;
  if (!Array.isArray(objs) || objs.length < 1 || objs.length > SCENE_LIMITS.objects) fail('OBJECTS');
  else objs.forEach((o, n) => {
    const at = `OBJECT:${n}`;
    if (!keysExactly(o, ['id', 'shape', 'size', 'material'], ['segments', 'position', 'rotation', 'scale', 'parent'])) return fail(at);
    if (!ID.test(o.id) || ids.has(o.id)) return fail(`${at}:ID`);
    if (typeof o.shape !== 'string' || !Object.hasOwn(SHAPES, o.shape)) return fail(`${at}:SHAPE`);
    if (!vec(o.size, SHAPES[o.shape][0], 0.001, SCENE_LIMITS.size)) return fail(`${at}:SIZE`);
    if (o.segments !== undefined && (!Number.isInteger(o.segments) || o.segments < 4 || o.segments > 48 || o.segments % 2)) return fail(`${at}:SEGMENTS`);
    if (typeof o.material !== 'string' || !mats || !Object.hasOwn(mats, o.material)) return fail(`${at}:MATERIAL`);
    if (o.position !== undefined && !vec(o.position, 3, -C, C)) return fail(`${at}:POSITION`);
    if (o.rotation !== undefined && !vec(o.rotation, 3, -360, 360)) return fail(`${at}:ROTATION`);
    if (o.scale !== undefined && !vec(o.scale, 3, 0.01, 10)) return fail(`${at}:SCALE`);
    let depth = 0;
    if (o.parent !== undefined) {
      if (!ids.has(o.parent)) return fail(`${at}:PARENT`); // parents must come earlier: no cycles
      depth = ids.get(o.parent) + 1;
      if (depth > SCENE_LIMITS.depth) return fail(`${at}:DEPTH`);
    }
    ids.set(o.id, depth);
    triangles += estimateTriangles(o);
  });
  if (triangles > SCENE_LIMITS.triangles) fail('TOO_MANY_TRIANGLES');
  const clips = spec.animations ?? [];
  if (!Array.isArray(clips) || clips.length > SCENE_LIMITS.clips) fail('ANIMATIONS');
  else {
    const names = new Set();
    clips.forEach((c, n) => {
      const at = `CLIP:${n}`;
      if (!keysExactly(c, ['name', 'duration', 'tracks']) || !ID.test(c.name) || names.has(c.name) ||
          !finite(c.duration, 0.1, SCENE_LIMITS.duration) || !Array.isArray(c.tracks) || !c.tracks.length ||
          c.tracks.length > SCENE_LIMITS.tracks) return fail(at);
      names.add(c.name);
      // glTF stores keyframe times only: the declared duration must be the last keyframe of some track.
      const lasts = c.tracks.map((t) => (Array.isArray(t?.times) ? t.times.at(-1) : undefined));
      if (!lasts.some((x) => typeof x === 'number' && x === c.duration)) return fail(`${at}:DURATION`);
      const seen = new Set();
      c.tracks.forEach((t, k) => {
        const tk = `${at}:TRACK:${k}`;
        if (!keysExactly(t, ['target', 'property', 'times', 'values']) || !ids.has(t.target) ||
            !['position', 'rotation', 'scale'].includes(t.property) || seen.has(`${t.target}.${t.property}`)) return fail(tk);
        seen.add(`${t.target}.${t.property}`);
        const lim = { position: [-C, C], rotation: [-720, 720], scale: [0.01, 10] }[t.property];
        if (!Array.isArray(t.times) || t.times.length < 2 || t.times.length > SCENE_LIMITS.keys ||
            !t.times.every((x, j) => finite(x, 0, c.duration) && (j === 0 || x - t.times[j - 1] >= SCENE_LIMITS.keyGap)) ||
            !Array.isArray(t.values) || t.values.length !== t.times.length ||
            !t.values.every((v) => vec(v, 3, lim[0], lim[1]))) return fail(`${tk}:KEYS`);
      });
    });
  }
  return done({ spec: errs.length ? undefined : spec, triangles });
}
