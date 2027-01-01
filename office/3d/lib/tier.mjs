// RN 101 3D HQ (RN-OFFICE-003) — performance tier. Pure: no DOM, no Three.js, no network.
//   low : pixelRatio ≤ 1, no antialias, no shadows, circular primitives use half the segments
//   high: pixelRatio ≤ 1.5, no shadows (shadows stay off on both tiers)
// Chosen from device traits (or forced with ?tier=low|high); the runtime governor drops high → low when the
// average frame rate stays under 30 for three seconds in a row.
export const TIERS = {
  low: { name: 'low', maxPixelRatio: 1, antialias: false, shadows: false, segScale: 0.5 },
  high: { name: 'high', maxPixelRatio: 1.5, antialias: true, shadows: false, segScale: 1 },
};
export const FPS_FLOOR = 30;
export const FPS_WINDOW_MS = 3000;

export function forcedTier(search) {
  const v = new URLSearchParams(search || '').get('tier');
  return v === 'low' || v === 'high' ? v : null;
}

// traits: { hardwareConcurrency, deviceMemory (undefined when the browser hides it), screenWidth, touch }
export function selectTier(traits = {}, search = '') {
  const forced = forcedTier(search);
  if (forced) return { tier: forced, forced: true, reason: 'URL' };
  const { hardwareConcurrency: cores, deviceMemory: mem, screenWidth: w, touch } = traits;
  if (Number.isFinite(mem) && mem <= 4) return { tier: 'low', forced: false, reason: 'memory' };
  if (Number.isFinite(cores) && cores <= 4) return { tier: 'low', forced: false, reason: 'cores' };
  if (touch && Number.isFinite(w) && w < 768) return { tier: 'low', forced: false, reason: 'phone' };
  return { tier: 'high', forced: false, reason: 'capable' };
}

export const segs = (tier, n) => (tier === 'low' ? Math.max(3, Math.ceil(n * TIERS.low.segScale)) : n);
export const pixelRatioFor = (tier, dpr) => Math.min(dpr || 1, TIERS[tier].maxPixelRatio);

// Feed one sample per rendered frame: (now ms, frame duration ms). Returns true exactly once, when the tier
// should drop to low. A gap over 1 s (tab hidden, debugger) is not slowness and restarts the window.
export function createFpsGovernor({ tier = 'high', floor = FPS_FLOOR, windowMs = FPS_WINDOW_MS } = {}) {
  let cur = tier, start = null, frames = 0;
  return {
    get tier() { return cur; },
    sample(now, dtMs) {
      if (cur === 'low') return false;
      if (dtMs > 1000 || start === null) { start = now; frames = 0; return false; }
      frames += 1;
      const el = now - start;
      if (el < windowMs) return false;
      const fps = (frames * 1000) / el;
      start = now; frames = 0;
      if (fps < floor) { cur = 'low'; return true; }
      return false;
    },
  };
}
