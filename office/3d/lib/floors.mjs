// RN 101 3D HQ (RN-OFFICE-003) — floor navigation model. Pure: no DOM, no Three.js, no network.
// Four views: the building exterior (default) and the floors 1F, 2F, 3F. Floor geometry is built on first entry only.
// A built floor that has not been the current view for more than KEEP_NAVS navigations is disposed, so memory
// is released for floors the visitor has moved away from. The exterior is permanent (it is the default view).
export const VIEW_IDS = ['ext', '1F', '2F', '3F'];
export const VIEW_LABEL = { ext: '外觀', '1F': '1F', '2F': '2F', '3F': '3F' };
export const KEY_TO_VIEW = { 1: 'ext', 2: '1F', 3: '2F', 4: '3F' };
export const FLOOR_H = 4; // metres between floor levels
export const floorBase = (v) => (v === '1F' ? 0 : v === '2F' ? FLOOR_H : v === '3F' ? FLOOR_H * 2 : 0);
export const KEEP_NAVS = 2;
// Lift door timing inside one < 1 s transition: doors close, camera travels, doors open.
export const TRANSITION = { closeMs: 250, moveMs: 300, openMs: 250 };
export const TRANSITION_TOTAL_MS = TRANSITION.closeMs + TRANSITION.moveMs + TRANSITION.openMs;

export function createNav() {
  let current = 'ext';
  let navCount = 0;
  const built = new Set();          // floors with live geometry
  const lastSeen = new Map();       // floor -> navCount when it was last the current view
  let phase = 'idle';               // idle | closing | moving | opening
  let t = 0;
  let pending = null;
  const api = {
    get current() { return current; },
    get phase() { return phase; },
    get built() { return [...built]; },
    isBuilt: (f) => built.has(f),
    // Door opening 0 (closed) .. 1 (open), for the animation.
    doors() {
      if (phase === 'closing') return 1 - t / TRANSITION.closeMs;
      if (phase === 'moving') return 0;
      if (phase === 'opening') return t / TRANSITION.openMs;
      return 1;
    },
    // Returns what the renderer must do now; null when the request is not a change.
    go(view) {
      if (!VIEW_IDS.includes(view) || view === current) return null;
      navCount += 1;
      const build = [];
      if (view !== 'ext' && !built.has(view)) { built.add(view); build.push(view); }
      const from = current;
      current = view;
      if (view !== 'ext') lastSeen.set(view, navCount);
      if (from !== 'ext') lastSeen.set(from, navCount - 0.5); // it was seen up to just before this move
      const dispose = [];
      for (const f of [...built]) {
        if (f !== current && navCount - (lastSeen.get(f) ?? 0) > KEEP_NAVS) { built.delete(f); lastSeen.delete(f); dispose.push(f); }
      }
      phase = 'closing'; t = 0; pending = view;
      return { view, build, dispose, show: view === 'ext' ? ['ext'] : [view], hideAll: true };
    },
    // Drop every floor (used when the quality tier changes and geometry must be rebuilt).
    reset() { const d = [...built]; built.clear(); lastSeen.clear(); return d; },
    markBuilt(f) { built.add(f); lastSeen.set(f, navCount); },
    tick(dtMs) {
      if (phase === 'idle') return phase;
      t += dtMs;
      for (let guard = 0; guard < 4; guard++) {
        if (phase === 'closing' && t >= TRANSITION.closeMs) { t -= TRANSITION.closeMs; phase = 'moving'; }
        else if (phase === 'moving' && t >= TRANSITION.moveMs) { t -= TRANSITION.moveMs; phase = 'opening'; }
        else if (phase === 'opening' && t >= TRANSITION.openMs) { phase = 'idle'; t = 0; pending = null; }
        else break;
      }
      return phase;
    },
    get target() { return pending ?? current; },
  };
  return api;
}
