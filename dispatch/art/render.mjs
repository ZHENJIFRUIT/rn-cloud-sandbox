#!/usr/bin/env node
// RN-INFRA-013: trusted renderer for rn-art-scene/1. Node only, no network, no GPU, no browser, no new package:
// three.js r171 (vendored, MIT, sha256 pinned in test/art-render.test.mjs) builds the geometry and exports the GLB
// with its own GLTFExporter; a small deterministic software rasterizer draws preview.png from the same Three.js
// meshes. The output is a pure function of scene.json, so check-outputs re-renders and compares bytes: a GLB or
// PNG that this renderer did not produce from the delivered scene.json is refused.
//   node dispatch/art/render.mjs --dir <drafts/eventId>   reads scene.json, writes scene.glb, preview.png,
//                                                         render-manifest.json (exit 0 ok, 7 refused)
import { readFileSync, writeFileSync, lstatSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import * as THREE from './vendor/three/three.core.min.js';
import { GLTFExporter } from './vendor/three/GLTFExporter.js';
import { validateScene, SCENE_LIMITS } from './scene-spec.mjs';

export const RENDERER = 'rn-art-render/1 (three r171 GLTFExporter + rn software raster)';
export const PREVIEW = { width: 640, height: 480, ss: 2 };
export const RENDER_LIMITS = { ms: 20_000, glbBytes: 5_000_000, pngBytes: 2_000_000 };
export const RENDER_FILES = ['scene.glb', 'preview.png', 'render-manifest.json'];
const sha = (b) => createHash('sha256').update(b).digest('hex');

// GLTFExporter reads its assembled Blob with FileReader, which Node lacks. Scoped, minimal, array-buffer only.
class NodeFileReader {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.(); }); }
  readAsDataURL() { throw new Error('data URLs are not used by the trusted renderer'); }
}

function geometry(o) {
  const n = o.segments ?? 16; const s = o.size;
  switch (o.shape) {
    case 'box': return new THREE.BoxGeometry(s[0], s[1], s[2]);
    case 'plane': return new THREE.PlaneGeometry(s[0], s[1]).rotateX(-Math.PI / 2); // floor-like, faces +Y
    case 'sphere': return new THREE.SphereGeometry(s[0], n, n / 2);
    case 'cylinder': return new THREE.CylinderGeometry(s[0], s[1], s[2], n);
    case 'cone': return new THREE.ConeGeometry(s[0], s[1], n);
    case 'torus': return new THREE.TorusGeometry(s[0], s[1], Math.max(6, n / 2), n);
    case 'capsule': return new THREE.CapsuleGeometry(s[0], s[1], Math.max(2, n / 4), n);
    default: throw new Error('shape');
  }
}
const rad = (v) => v.map((d) => (d * Math.PI) / 180);

export function buildScene(spec) {
  const scene = new THREE.Scene();
  scene.name = ''; // unnamed root: no object id can collide with it when tracks are bound by name
  const mats = {};
  for (const [name, m] of Object.entries(spec.materials)) {
    mats[name] = new THREE.MeshStandardMaterial({
      name, color: new THREE.Color(m.color), emissive: new THREE.Color(m.emissive ?? '#000000'),
      roughness: m.roughness ?? 0.8, metalness: m.metalness ?? 0,
    });
  }
  const byId = {}; let triangles = 0;
  for (const o of spec.objects) {
    const g = geometry(o);
    triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const mesh = new THREE.Mesh(g, mats[o.material]);
    mesh.name = o.id;
    if (o.position) mesh.position.fromArray(o.position);
    if (o.rotation) mesh.rotation.set(...rad(o.rotation));
    if (o.scale) mesh.scale.fromArray(o.scale);
    (o.parent ? byId[o.parent] : scene).add(mesh);
    byId[o.id] = mesh;
  }
  const clips = (spec.animations ?? []).map((c) => new THREE.AnimationClip(c.name, c.duration, c.tracks.map((t) => {
    if (t.property === 'rotation') {
      // Quaternions interpolate along the shortest path, so a 360° turn between two keys would vanish. Split each
      // interval into steps of at most 90° per axis (linear in Euler angles) before converting.
      const times = [t.times[0]]; const eul = [t.values[0]];
      for (let i = 1; i < t.times.length; i++) {
        const a = t.values[i - 1]; const b = t.values[i];
        const n = Math.max(1, Math.ceil(Math.max(...a.map((x, k) => Math.abs(b[k] - x))) / 90));
        for (let j = 1; j <= n; j++) {
          times.push(t.times[i - 1] + ((t.times[i] - t.times[i - 1]) * j) / n);
          eul.push(a.map((x, k) => x + ((b[k] - x) * j) / n));
        }
      }
      const q = eul.flatMap((v) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...rad(v))).toArray());
      return new THREE.QuaternionKeyframeTrack(`${t.target}.quaternion`, times, q);
    }
    return new THREE.VectorKeyframeTrack(`${t.target}.${t.property}`, t.times, t.values.flat());
  })));
  return { scene, clips, triangles };
}

export function exportGlb(scene, clips) {
  const prev = globalThis.FileReader;
  globalThis.FileReader = NodeFileReader;
  return new GLTFExporter().parseAsync(scene, { binary: true, animations: clips, onlyVisible: true })
    .then((b) => roundGlbJson(new Uint8Array(b))).finally(() => { globalThis.FileReader = prev; });
}

// Node 22 and Node 24 can differ in the last digits of derived doubles (sRGB -> linear colour, node transforms).
// Round every float the exporter writes into material and node JSON to a fixed 6 decimals, then repack the JSON
// chunk, so the same scene.json yields identical GLB bytes on every Node version. Binary data is untouched.
export const GLB_DECIMALS = 6;
const r6 = (x) => { const v = Math.round(x * 1e6) / 1e6; return Object.is(v, -0) ? 0 : v; };
const roundDeep = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? v : r6(v)) : Array.isArray(v) ? v.map(roundDeep)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roundDeep(x)])) : v);
export function roundGlbJson(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength); const jl = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
  for (const k of ['materials', 'nodes']) if (json[k]) json[k] = roundDeep(json[k]);
  let jb = Buffer.from(JSON.stringify(json), 'utf8');
  jb = Buffer.concat([jb, Buffer.alloc((4 - (jb.length % 4)) % 4, 0x20)]);
  const rest = b.subarray(20 + jl);
  const out = Buffer.concat([b.subarray(0, 20), jb, rest]);
  out.writeUInt32LE(out.length, 8); out.writeUInt32LE(jb.length, 12);
  return new Uint8Array(out);
}

function clipNear(poly) {
  const out = []; const d = (q) => q[2] + q[3];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]; const q = poly[(i + 1) % poly.length]; const dp = d(p); const dq = d(q);
    if (dp >= 0) out.push(p);
    if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push(p.map((x, k) => x + (q[k] - x) * t)); }
  }
  return out;
}

const toSrgb = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));

export function rasterize(scene, spec, { width, height, ss } = PREVIEW, deadline = Infinity) {
  const W = width * ss; const H = height * ss;
  scene.updateMatrixWorld(true);
  const cam = new THREE.PerspectiveCamera(spec.camera.fov, width / height, 0.05, 500);
  cam.position.fromArray(spec.camera.position);
  cam.lookAt(new THREE.Vector3().fromArray(spec.camera.target));
  cam.updateMatrixWorld(true);
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const bg = new THREE.Color(spec.background);
  const rgb = new Float32Array(W * H * 3);
  for (let p = 0; p < W * H; p++) { rgb[3 * p] = bg.r; rgb[3 * p + 1] = bg.g; rgb[3 * p + 2] = bg.b; }
  const depth = new Float32Array(W * H).fill(Infinity);
  const L = new THREE.Vector3().fromArray(spec.light.direction).normalize();
  const v = new THREE.Vector3(); const nrm = new THREE.Vector3(); const clip = new THREE.Vector4(); const nm = new THREE.Matrix3();
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (Date.now() > deadline) throw new Error('RENDER_TIME_LIMIT');
    const g = mesh.geometry; const pos = g.attributes.position; const nor = g.attributes.normal; const m = mesh.material;
    nm.getNormalMatrix(mesh.matrixWorld);
    const count = pos.count; const cv = new Float64Array(count * 4); const col = new Float32Array(count * 3);
    for (let k = 0; k < count; k++) {
      v.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrixWorld);
      clip.set(v.x, v.y, v.z, 1).applyMatrix4(vp);
      cv[4 * k] = clip.x; cv[4 * k + 1] = clip.y; cv[4 * k + 2] = clip.z; cv[4 * k + 3] = clip.w;
      nrm.fromBufferAttribute(nor, k).applyMatrix3(nm).normalize();
      const lit = spec.light.ambient + spec.light.intensity * Math.max(0, nrm.dot(L));
      col[3 * k] = m.color.r * lit + m.emissive.r; col[3 * k + 1] = m.color.g * lit + m.emissive.g; col[3 * k + 2] = m.color.b * lit + m.emissive.b;
    }
    const vert = (k) => [cv[4 * k], cv[4 * k + 1], cv[4 * k + 2], cv[4 * k + 3], col[3 * k], col[3 * k + 1], col[3 * k + 2]];
    const idx = g.index ? g.index.array : null; const tris = (idx ? idx.length : count) / 3;
    for (let t = 0; t < tris; t++) {
      const a = idx ? idx[3 * t] : 3 * t; const b = idx ? idx[3 * t + 1] : 3 * t + 1; const c = idx ? idx[3 * t + 2] : 3 * t + 2;
      // Clip against the near plane (z >= -w in clip space) so triangles that pass behind the camera keep their
      // visible part (Sutherland–Hodgman; a triangle becomes at most a quad, drawn as a fan).
      const poly = clipNear([vert(a), vert(b), vert(c)]);
      for (let i = 1; i + 1 < poly.length; i++) drawTri(poly[0], poly[i], poly[i + 1]);
    }
  });
  function drawTri(p0, p1, p2) {
    const S = [p0, p1, p2].map((q) => [((q[0] / q[3] + 1) / 2) * W, ((1 - q[1] / q[3]) / 2) * H, q[2] / q[3], q[4], q[5], q[6]]);
    const [A, B, C] = S;
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
    if (!(area < 0)) return; // back face or degenerate (screen y points down, so front faces have negative area)
    const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))); const x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))); const y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const wa = ((C[0] - B[0]) * (py - B[1]) - (C[1] - B[1]) * (px - B[0])) / area;
        const wb = ((A[0] - C[0]) * (py - C[1]) - (A[1] - C[1]) * (px - C[0])) / area;
        const wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        const z = wa * A[2] + wb * B[2] + wc * C[2];
        const p = y * W + x;
        if (z < -1 || z > 1 || z >= depth[p]) continue;
        depth[p] = z;
        for (let ch = 0; ch < 3; ch++) rgb[3 * p + ch] = wa * A[3 + ch] + wb * B[3 + ch] + wc * C[3 + ch];
      }
    }
  }
  const out = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    out[y * (1 + width * 3)] = 0; // PNG filter: none
    for (let x = 0; x < width; x++) {
      for (let ch = 0; ch < 3; ch++) {
        let s = 0;
        for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) s += rgb[3 * ((y * ss + j) * W + x * ss + i) + ch];
        out[y * (1 + width * 3) + 1 + x * 3 + ch] = toSrgb(s / (ss * ss));
      }
    }
  }
  return encodePng(width, height, out);
}

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(width, height, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function clipsExact(glb) {
  const b = Buffer.from(glb.buffer, glb.byteOffset, glb.byteLength); const jl = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jl).toString('utf8')); const bin = 28 + jl;
  for (const a of j.animations ?? []) for (const s of a.samplers) {
    const acc = j.accessors[s.input]; const bv = j.bufferViews[acc.bufferView];
    const t = new Float32Array(b.buffer.slice(b.byteOffset + bin + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0), b.byteOffset + bin + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0) + acc.count * 4));
    for (let i = 1; i < t.length; i++) if (!(t[i] > t[i - 1])) return false;
  }
  return true;
}

// Structural check of a GLB, independent of the byte comparison: embedded binary buffer only, no URI, image,
// texture, sampler, extension, camera, light or skin.
const GLB_KEYS = ['asset', 'scene', 'scenes', 'nodes', 'meshes', 'materials', 'accessors', 'bufferViews', 'buffers', 'animations'];
export function inspectGlb(bytes) {
  const b = Buffer.from(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength ?? bytes.length);
  const bad = (reason) => ({ ok: false, reason });
  if (b.length < 28 || b.length > RENDER_LIMITS.glbBytes) return bad('GLB_SIZE');
  if (b.readUInt32LE(0) !== 0x46546c67 || b.readUInt32LE(4) !== 2 || b.readUInt32LE(8) !== b.length) return bad('GLB_HEADER');
  const jl = b.readUInt32LE(12);
  if (b.readUInt32LE(16) !== 0x4e4f534a || 20 + jl + 8 > b.length) return bad('GLB_JSON_CHUNK');
  let json;
  try { json = JSON.parse(b.subarray(20, 20 + jl).toString('utf8')); } catch { return bad('GLB_JSON'); }
  const bl = b.readUInt32LE(20 + jl);
  if (b.readUInt32LE(24 + jl) !== 0x004e4942 || 28 + jl + bl !== b.length) return bad('GLB_BIN_CHUNK');
  if (!Object.keys(json).every((k) => GLB_KEYS.includes(k))) return bad('GLB_KEYS');
  if (!Array.isArray(json.buffers) || json.buffers.length !== 1 || Object.keys(json.buffers[0]).join() !== 'byteLength') return bad('GLB_EXTERNAL_BUFFER');
  if (JSON.stringify(json).includes('"uri"')) return bad('GLB_URI');
  const nodes = json.nodes?.length ?? 0;
  for (const a of json.animations ?? []) {
    if (!a.channels?.length || a.channels.some((c) => !Number.isInteger(c.target?.node) || c.target.node < 0 || c.target.node >= nodes)) return bad('GLB_ANIMATION_TARGET');
  }
  return { ok: true, nodes: json.nodes?.length ?? 0, meshes: json.meshes?.length ?? 0, animations: json.animations?.length ?? 0 };
}

// scene.json bytes → { ok, errs, files: { name: bytes }, manifest }. Deterministic for the same input.
export async function renderScene(sceneBytes) {
  const deadline = Date.now() + RENDER_LIMITS.ms;
  const v = validateScene(sceneBytes);
  if (!v.ok) return { ok: false, errs: v.errs };
  let glb; let png; let triangles;
  try {
    const built = buildScene(v.spec); const { scene, clips } = built; triangles = built.triangles;
    if (triangles > SCENE_LIMITS.triangles) return { ok: false, errs: ['TOO_MANY_TRIANGLES'] };
    glb = await exportGlb(scene, clips);
    png = rasterize(scene, v.spec, PREVIEW, deadline);
  } catch (e) { return { ok: false, errs: [e.message === 'RENDER_TIME_LIMIT' ? e.message : 'RENDER_FAILED'] }; }
  if (Date.now() > deadline) return { ok: false, errs: ['RENDER_TIME_LIMIT'] };
  // glTF animation inputs are float32 and must strictly increase, including subdivided rotation keys.
  if (!clipsExact(glb)) return { ok: false, errs: ['ANIMATION_TIMES_NOT_REPRESENTABLE'] };
  const gi = inspectGlb(glb);
  if (!gi.ok) return { ok: false, errs: [gi.reason] };
  if (png.length > RENDER_LIMITS.pngBytes) return { ok: false, errs: ['PNG_TOO_BIG'] };
  const manifest = {
    format: 'rn-art-render/1', renderer: RENDERER, task: v.spec.task, title: v.spec.title, author: 'MAYA', original: true,
    source: { file: 'scene.json', sha256: v.sha256, bytes: v.bytes },
    outputs: {
      'scene.glb': { sha256: sha(glb), bytes: glb.length, nodes: gi.nodes, meshes: gi.meshes, animations: gi.animations },
      'preview.png': { sha256: sha(png), bytes: png.length, width: PREVIEW.width, height: PREVIEW.height },
    },
    triangles, externalResources: 0,
    license: 'Original work for RN 101; no third-party model, texture, image or font. three.js r171 (MIT) is the renderer only.',
  };
  const mbytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  return { ok: true, errs: [], files: { 'scene.glb': glb, 'preview.png': png, 'render-manifest.json': mbytes }, manifest };
}

async function main(argv) {
  const out = (o) => { process.stdout.write(`${JSON.stringify(o)}\n`); process.exit(o.ok ? 0 : 7); };
  const i = argv.indexOf('--dir'); const dir = i >= 0 ? argv[i + 1] : null;
  if (!dir) out({ ok: false, errs: ['USAGE'] });
  const src = join(dir, 'scene.json');
  try { if (!lstatSync(src).isFile()) out({ ok: false, errs: ['SCENE_NOT_A_FILE'] }); } catch { out({ ok: false, errs: ['NO_SCENE'] }); }
  for (const f of RENDER_FILES) if (existsSync(join(dir, f)) && !lstatSync(join(dir, f)).isFile()) out({ ok: false, errs: [`NOT_A_FILE:${f}`] });
  const r = await renderScene(readFileSync(src));
  if (!r.ok) out(r);
  for (const [f, b] of Object.entries(r.files)) writeFileSync(join(dir, f), b);
  out({ ok: true, files: Object.fromEntries(Object.entries(r.files).map(([f, b]) => [f, sha(b)])), triangles: r.manifest.triangles });
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
