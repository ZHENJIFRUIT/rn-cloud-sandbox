// RN 101 3D HQ (RN-OFFICE-004) — verified loading of the MAYA GLB works, and the pure helpers that place them.
// No DOM, no bare 'three' import: fetch, crypto.subtle, the GLTF parser and THREE are all passed in, so every rule
// here is tested in node with fakes. Rules:
//   * only files listed in assets/MANIFEST.json can be loaded (a name is looked up, never used as a path);
//   * the bytes are fetched as an ArrayBuffer, size and sha256 must equal the manifest before anything is parsed;
//   * a GLB with any "uri" key (external or data) is refused; the GLB container must be self-consistent;
//   * every failure is final for the session (no retry loop) and the caller keeps its built-in geometry.
export const ASSET_FILES = { ext: 'facade-sign-staff.glb', '1F': 'lobby.glb', '2F': 'staff-floor.glb', '3F': 'chairman-office.glb' };
// Where each floor model sits. The GLB floors are modelled with the entrance at z 0 and the back wall at the largest z, so
// they are turned half a turn to put their back wall on the floor's back wall (z −9) with the desks facing north.
// z = (model depth − 9): lobby and staff floor are 12 m deep, the chairman's office 7.2 m.
export const FLOOR_AT = { '1F': { x: 0, y: 0, z: 3, ry: Math.PI }, '2F': { x: 0, y: 0, z: 3, ry: Math.PI }, '3F': { x: 0, y: 0, z: -1.8, ry: Math.PI } };
// 2F workstations of staff-floor.glb in floor coordinates (x mirrored, z = 3 − model z by the half turn above). With that
// model loaded each seat group (figure, screen face, STOP sign, hit proxy) moves onto the matching desk.
export const GLB_SEATS = {
  NOVA: { x: 0, z: -7.2, screen: { y: 2.1, z: -1.52, sx: 3 / 3.2 } },
  CLAUDE: { x: -1.5, z: -2 }, CODEX: { x: -4.5, z: -2 },
  DOT: { x: 1.5, z: -4.4 }, MAYA: { x: -1.5, z: -4.4 }, MUSE: { x: -4.5, z: -4.4 },
};
// Furniture-specific labels move with the model to sit above the matching furniture (floor coordinates, as GLB_SEATS):
// reception desks, NOVA command desk, meeting table, chairman's desk, sofa + coffee table. Titles and lift labels stay.
export const GLB_LABELS = {
  '1F': { reception: [0, 2.3, -4.5] },
  '2F': { 'nova-desk': [0, 3.3, -7.2], meeting: [7, 2.2, -3] },
  '3F': { chairman: [-1.6, 2.3, -7], mailbox: [0.6, 2.9, -8.5], briefing: [2.1, 1.8, -4.4] },
};
// RN-OFFICE-011: where the receptionist stands (behind the MAYA counter), and tap areas that differ from the built-in floor.
export const GLB_NPC = { '1F': { x: 0, z: -4.5 } };
export const GLB_HOT = { '3F': { manager: { x: -1.6, y: 0.75, z: -7.2 } } };
// Where a visitor steps out of the lift (the nearest walkable spot is taken). 1F: the lift doors modelled in the lobby.
export const ARRIVE = { model: { '1F': { x: -5.3, z: -7.8 }, '3F': { x: 0.4, z: -5.4 } }, // 3F: clear of the wall the phone camera looks over
  entrance: { x: 0, z: 1.4 }, lift: { x: 10.2, z: -7.9 } };
export const SIGN_AT = { x: 0, y: 2.4, z: 9.4, scale: 1.2 }; // sign centre (local y 3 × 1.2) lands on the 6 m signage line
export const FALLBACK_NOTE = '素材未載入，使用內建模型';
export const MAX_GLB_BYTES = 512_000;
const NAME = /^[a-z0-9][a-z0-9-]{0,40}\.glb$/;

export const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

// Facts from the decoded JSON chunk of a GLB (a "uri" key at any depth, escaped spellings included, is refused).
export function inspectGlb(buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < 28) return { ok: false, reason: 'BAD_GLB' };
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2 || dv.getUint32(8, true) !== buf.byteLength) return { ok: false, reason: 'BAD_GLB' };
  const jl = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a || 20 + jl > buf.byteLength) return { ok: false, reason: 'BAD_GLB' };
  let json;
  try { json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl))); } catch { return { ok: false, reason: 'BAD_GLB' }; }
  let uri = false;
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { if (k === 'uri') uri = true; walk(y); } };
  walk(json);
  if (uri) return { ok: false, reason: 'EXTERNAL_URI' };
  return { ok: true, json };
}

// deps: { fetchFn(url, init) → Response, subtle (crypto.subtle or undefined), parse(ArrayBuffer) → Promise<{scene}>, base }
export function createAssetLoader({ fetchFn, subtle, parse, base = './assets/' } = {}) {
  let manifestP = null;
  const cache = new Map(); // file → Promise<{ ok, gltf? | reason }>
  const failed = [];       // [{ file, reason }]
  const loaded = [];
  const manifest = () => (manifestP ??= (async () => {
    try {
      const res = await fetchFn(`${base}MANIFEST.json`, { cache: 'no-store' });
      if (!res.ok) return null;
      const m = await res.json();
      if (!m || m.format !== 'rn101-assets/1' || !Array.isArray(m.assets)) return null;
      return m;
    } catch { return null; }
  })());
  async function run(file) {
    if (typeof file !== 'string' || !NAME.test(file)) return { ok: false, reason: 'NOT_LISTED' };
    const m = await manifest();
    if (!m) return { ok: false, reason: 'NO_MANIFEST' };
    const a = m.assets.find((x) => x && x.file === file);
    if (!a || !Number.isInteger(a.bytes) || a.bytes <= 0 || a.bytes > MAX_GLB_BYTES || !/^[0-9a-f]{64}$/.test(a.sha256 ?? '')) return { ok: false, reason: 'NOT_LISTED' };
    if (!subtle || typeof subtle.digest !== 'function') return { ok: false, reason: 'NO_SUBTLE' };
    let buf;
    try {
      const res = await fetchFn(`${base}${a.file}`, { cache: 'no-store' });
      if (!res.ok) return { ok: false, reason: 'FETCH_FAILED' };
      buf = await res.arrayBuffer();
    } catch { return { ok: false, reason: 'FETCH_FAILED' }; }
    if (!(buf instanceof ArrayBuffer) || buf.byteLength !== a.bytes) return { ok: false, reason: 'SIZE_MISMATCH' };
    let hex;
    try { hex = toHex(await subtle.digest('SHA-256', buf)); } catch { return { ok: false, reason: 'NO_SUBTLE' }; }
    if (hex !== a.sha256) return { ok: false, reason: 'HASH_MISMATCH' };
    const info = inspectGlb(buf);
    if (!info.ok) return info;
    try {
      const gltf = await parse(buf);
      if (!gltf?.scene) return { ok: false, reason: 'PARSE_FAILED' };
      return { ok: true, gltf };
    } catch { return { ok: false, reason: 'PARSE_FAILED' }; }
  }
  return {
    // Resolves once per file for the whole session; a failure is remembered and never retried.
    load(file) {
      if (!cache.has(file)) {
        cache.set(file, run(file).then((r) => { if (r.ok) loaded.push(file); else failed.push({ file: String(file), reason: r.reason }); return r; }));
      }
      return cache.get(file);
    },
    status: () => ({ loaded: [...loaded], failed: failed.map((f) => ({ ...f })) }),
  };
}

// Copy the meshes of `root` that pass `keep(node)` into one mesh per material (geometry baked into the root's space,
// position + normal only, non-indexed). The cached glTF scene is never touched: geometry and materials are copied,
// so disposing the result cannot affect a later rebuild. `merge` is BufferGeometryUtils.mergeGeometries.
export function bakeMerged(THREE, merge, root, keep = () => true) {
  root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byMat = new Map();
  const m4 = new THREE.Matrix4();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry || !keep(o)) return;
    let g = o.geometry.clone();
    g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (g.index) g = g.toNonIndexed();
    const mat = o.material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat).push(g);
  });
  const out = new THREE.Group();
  out.name = 'maya-baked';
  for (const [mat, geos] of byMat) {
    const g = merge(geos);
    for (const x of geos) x.dispose();
    if (!g) continue;
    const mm = mat.clone();
    mm.vertexColors = false; mm.map = null;
    const mesh = new THREE.Mesh(g, mm);
    out.add(mesh);
  }
  return out;
}

// A figure body subtree from the facade GLB: `<seat>-body` with its own materials. No animation clip is ever kept
// or played — the returned object is a plain Object3D clone (clone() does not carry glTF animations).
export function cloneBody(THREE, gltfScene, seat) {
  const node = gltfScene.getObjectByName(`${seat.toLowerCase()}-body`);
  if (!node) return null;
  const c = node.clone(true);
  const seen = new Map();
  c.traverse((o) => {
    if (!o.isMesh) return;
    o.material = seen.get(o.material) ?? (seen.set(o.material, o.material.clone()), seen.get(o.material));
  });
  c.position.set(0, c.position.y, 0);
  c.rotation.set(0, Math.PI, 0); // the GLB faces +z; the desks face north (−z)
  return { node: c, head: c.getObjectByName(`${seat.toLowerCase()}-head`), armL: c.getObjectByName(`${seat.toLowerCase()}-arm-l`), armR: c.getObjectByName(`${seat.toLowerCase()}-arm-r`), materials: [...new Set(seen.values())] };
}

// Only `sign-*` nodes of the facade GLB become the exterior sign, merged per material.
export function buildSign(THREE, merge, gltfScene) {
  const g = bakeMerged(THREE, merge, gltfScene, (o) => /^sign-/.test(o.name) || /^sign-/.test(o.parent?.name ?? ''));
  g.name = 'maya-sign';
  g.position.set(SIGN_AT.x, SIGN_AT.y, SIGN_AT.z); g.scale.setScalar(SIGN_AT.scale);
  return g;
}
