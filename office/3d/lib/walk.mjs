// RN-OFFICE-011 — walking for the local visitor figure. Pure: no DOM, no Three.js, no network (test/office011-scene.test.mjs).
// The walkable area is derived from the floor geometry that is really on screen (MAYA model or built-in), so no list of
// obstacles has to be kept in step with the models. Units are metres in floor coordinates (x → east, z → south).
export const CELL = 0.25;
export const AREA = { x0: -13, x1: 13, z0: -9, z1: 9 };
export const SPEED = 2.6, TURN = 10; // m/s, rad/s
const NX = Math.round((AREA.x1 - AREA.x0) / CELL), NZ = Math.round((AREA.z1 - AREA.z0) / CELL);
const LOW = 0.2, HIGH = 1.7; // anything between these heights is in the way; lamps and ceilings are not
const FLOOR_Y = 0.15;
const idx = (i, j) => j * NX + i;
const cellOf = (x, z) => [Math.floor((x - AREA.x0) / CELL), Math.floor((z - AREA.z0) / CELL)];
const centre = (k) => ({ x: AREA.x0 + ((k % NX) + 0.5) * CELL, z: AREA.z0 + (Math.floor(k / NX) + 0.5) * CELL });
const inside = (i, j) => i >= 0 && j >= 0 && i < NX && j < NZ;

// tris: flat [x,y,z × 3, …] in floor coordinates. circles: [{x,z,r}] extra obstacles (figures).
export function buildGrid(tris, circles = []) {
  const floor = new Uint8Array(NX * NZ), hard = new Uint8Array(NX * NZ);
  const put = (a, x, z) => { const [i, j] = cellOf(x, z); if (inside(i, j)) a[idx(i, j)] = 1; };
  for (let t = 0; t + 8 < tris.length; t += 9) {
    const ax = tris[t], ay = tris[t + 1], az = tris[t + 2], bx = tris[t + 3], by = tris[t + 4], bz = tris[t + 5], cx = tris[t + 6], cy = tris[t + 7], cz = tris[t + 8];
    const lo = Math.min(ay, by, cy), hi = Math.max(ay, by, cy);
    const isFloor = hi <= FLOOR_Y && lo >= -FLOOR_Y && hi - lo < 0.02;
    if (!isFloor && !(hi > LOW && lo < HIGH)) continue;
    const a = isFloor ? floor : hard;
    const det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(det) > 1e-6) {
      const [i0, j0] = cellOf(Math.min(ax, bx, cx), Math.min(az, bz, cz)), [i1, j1] = cellOf(Math.max(ax, bx, cx), Math.max(az, bz, cz));
      for (let j = Math.max(0, j0); j <= Math.min(NZ - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(NX - 1, i1); i++) {
        const p = centre(idx(i, j));
        const u = ((p.x - ax) * (cz - az) - (cx - ax) * (p.z - az)) / det, v = ((bx - ax) * (p.z - az) - (p.x - ax) * (bz - az)) / det;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) a[idx(i, j)] = 1;
      }
    }
    if (!isFloor) for (const [px, pz, qx, qz] of [[ax, az, bx, bz], [bx, bz, cx, cz], [cx, cz, ax, az]]) { // thin walls
      const n = Math.max(1, Math.ceil(Math.hypot(qx - px, qz - pz) / (CELL / 2)));
      for (let s = 0; s <= n; s++) put(hard, px + ((qx - px) * s) / n, pz + ((qz - pz) * s) / n);
    }
  }
  const free = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    if (!floor[idx(i, j)]) continue;
    let ok = true;
    for (let dj = -1; dj <= 1 && ok; dj++) for (let di = -1; di <= 1; di++) { // one cell of body clearance
      if (!inside(i + di, j + dj) || hard[idx(i + di, j + dj)]) { ok = false; break; }
    }
    const p = centre(idx(i, j));
    if (ok && circles.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < c.r + 0.25)) ok = false;
    if (ok) free[idx(i, j)] = 1;
  }
  // Keep the largest connected area only: nobody can be placed in, or sent to, a sealed corner.
  const seen = new Uint8Array(NX * NZ);
  let best = [];
  for (let k = 0; k < free.length; k++) {
    if (!free[k] || seen[k]) continue;
    const comp = [k]; seen[k] = 1;
    for (let h = 0; h < comp.length; h++) {
      const i = comp[h] % NX, j = Math.floor(comp[h] / NX);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = idx(i + di, j + dj); if (inside(i + di, j + dj) && free[q] && !seen[q]) { seen[q] = 1; comp.push(q); } }
    }
    if (comp.length > best.length) best = comp;
  }
  const out = new Uint8Array(NX * NZ);
  for (const k of best) out[k] = 1;
  return { free: out, count: best.length };
}
export function isFree(g, x, z) { const [i, j] = cellOf(x, z); return inside(i, j) && g.free[idx(i, j)] === 1; }
export function nearestFree(g, x, z) {
  if (isFree(g, x, z)) return { x, z };
  let best = null, bd = Infinity;
  for (let k = 0; k < g.free.length; k++) if (g.free[k]) { const p = centre(k), d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
  return best;
}
export function clearLine(g, a, b) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL / 3)));
  for (let s = 0; s <= n; s++) if (!isFree(g, a.x + ((b.x - a.x) * s) / n, a.z + ((b.z - a.z) * s) / n)) return false;
  return true;
}
// Way points from `from` to the free spot nearest to `to` (breadth-first over the cells, then straightened). [] = no way.
export function findPath(g, from, to) {
  const s = nearestFree(g, from.x, from.z), e = nearestFree(g, to.x, to.z);
  if (!s || !e) return [];
  if (clearLine(g, s, e)) return [e];
  const sk = idx(...cellOf(s.x, s.z)), ek = idx(...cellOf(e.x, e.z));
  const prev = new Int32Array(NX * NZ).fill(-1);
  prev[sk] = sk;
  const q = [sk];
  for (let h = 0; h < q.length && prev[ek] < 0; h++) {
    const i = q[h] % NX, j = Math.floor(q[h] / NX);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const k = idx(i + di, j + dj);
      if (!inside(i + di, j + dj) || !g.free[k] || prev[k] >= 0) continue;
      if (di && dj && !(g.free[idx(i + di, j)] && g.free[idx(i, j + dj)])) continue; // no corner cutting
      prev[k] = q[h]; q.push(k);
    }
  }
  if (prev[ek] < 0) return [];
  const cells = [e];
  for (let k = prev[ek]; k !== sk; k = prev[k]) cells.push(centre(k));
  cells.push(s); cells.reverse();
  const out = [];
  for (let a = 0; a < cells.length - 1;) { let b = cells.length - 1; while (b > a + 1 && !clearLine(g, cells[a], cells[b])) b--; out.push(cells[b]); a = b; }
  return out;
}
export const createWalker = (x = 0, z = 0) => ({ x, z, yaw: 0, vx: 0, vz: 0, speed: 0, path: [] });
// One frame. dir: {x,z} direct steering (keys) or null → follow w.path. Slides along obstacles, never enters one.
export function stepWalker(w, dtMs, grid, dir = null) {
  const dt = Math.min(dtMs, 100) / 1000;
  let mx = 0, mz = 0, want = 0;
  const m = dir ? Math.hypot(dir.x, dir.z) : 0;
  if (m > 0.05) { w.path = []; mx = dir.x / m; mz = dir.z / m; want = SPEED; }
  else if (w.path.length) {
    let d = Math.hypot(w.path[0].x - w.x, w.path[0].z - w.z);
    while (d < 0.12 && w.path.length) { w.path.shift(); d = w.path.length ? Math.hypot(w.path[0].x - w.x, w.path[0].z - w.z) : 0; }
    if (w.path.length) { mx = (w.path[0].x - w.x) / d; mz = (w.path[0].z - w.z) / d; want = w.path.length > 1 ? SPEED : Math.min(SPEED, 0.4 + d * 4); want = Math.min(want, d / Math.max(dt, 1e-3)); }
  }
  const acc = 1 - Math.exp(-dt * 14);
  if (w.path.length) { w.vx = mx * want; w.vz = mz * want; } // on a path the line is already smooth and clear
  else { w.vx += (mx * want - w.vx) * acc; w.vz += (mz * want - w.vz) * acc; }
  const ox = w.x, oz = w.z;
  if (Math.hypot(w.vx, w.vz) > 0.02) {
    const nx = w.x + w.vx * dt, nz = w.z + w.vz * dt;
    if (!grid || isFree(grid, nx, nz)) { w.x = nx; w.z = nz; }
    else if (isFree(grid, nx, w.z)) w.x = nx;
    else if (isFree(grid, w.x, nz)) w.z = nz;
    else w.path = [];
    if (want > 0) {
      let d = Math.atan2(mx, mz) - w.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      w.yaw += Math.sign(d) * Math.min(Math.abs(d) * (1 - Math.exp(-dt * 12)), TURN * dt);
    }
  } else { w.vx = 0; w.vz = 0; }
  w.speed = dt > 0 ? Math.hypot(w.x - ox, w.z - oz) / dt : 0;
  return w;
}
