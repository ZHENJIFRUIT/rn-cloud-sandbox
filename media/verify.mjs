#!/usr/bin/env node
// RN-INFRA-005 acceptance checks for a dubbed video, measured with ffmpeg (no human judgement here;
// accent and naturalness still need a listener):
//   1 duration within ±0.15 s of the source (and of --expect-seconds if given)
//   2 picture kept: the output video stream's packets have the same MD5 as the source's
//   2b display metadata (size, SAR/DAR, rotation/display matrix, colour, frame rate) unchanged
//   3 every decoded audio track spans the video (±0.1 s); delivered audio = voice stem + music stem (residual ≥15 dB below the mix overall and ≥10 dB per
//     0.5 s window; in silent windows an absolute -45 dBFS ceiling), so the stems are what the video contains
//   3b voice above music in 0.5 s speech windows (voice > -30 dB): median gap ≥ --min-gap dB and music never
//     louder than the voice in any of them; music kept: median ducking vs the original ≤ --max-duck dB
//   4 no clipping: final mix true peak below -0.5 dBFS
//   5 sha256 of the output, for handoff integrity
//   node media/verify.mjs --source in.mp4 --out out.mp4 [--expect-seconds 20] [--min-gap 8] [--max-duck 12]
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const ff = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8' }).stderr;
const duration = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim());
const videoMd5 = (f) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v:0', '-c', 'copy', '-f', 'md5', '-'], { encoding: 'utf8' }).trim();

// --- PCM helpers (pure, unit-tested): mono s16 at SR Hz ---
export const SR = 16000;
export function pcm(file, map) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, ...(map ? ['-map', map] : []), '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { maxBuffer: 1 << 30 });
  return new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
}
export function rmsDb(x, a = 0, b = x.length) {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  const r = Math.sqrt(s / Math.max(1, b - a)) / 32768;
  return r > 0 ? 20 * Math.log10(r) : -Infinity;
}
// Best alignment of out against ref (lag in samples, out[i+lag] ~ ref[i]) within ±maxLag.
export function bestLag(out, ref, maxLag = 800) {
  const n = Math.min(out.length, ref.length);
  const score = (lag, step) => { let c = 0; for (let i = Math.max(0, -lag); i < n - Math.max(0, lag); i += step) c += out[i + lag] * ref[i]; return c; };
  let best = 0; let bs = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag++) { const c = score(lag, 16); if (c > bs) { bs = c; best = lag; } }
  const coarse = best; bs = -Infinity;
  for (let lag = coarse - 2; lag <= coarse + 2; lag++) { const c = score(lag, 1); if (c > bs) { bs = c; best = lag; } }
  return best;
}
// Window analysis: per window, voice/music/mix/residual levels; residual = delivered − (voice + music).
export function analyze(out, voice, bgm, { win = 0.5, lag = 0, src = null } = {}) {
  const n = Math.min(voice.length, bgm.length, out.length - Math.max(0, lag));
  const ref = new Float64Array(n);
  const res = new Float64Array(n);
  for (let i = 0; i < n; i++) { ref[i] = voice[i] + bgm[i]; const o = out[i + lag] ?? 0; res[i] = o - ref[i]; }
  const W = Math.round(win * SR);
  const windows = [];
  // Every sample belongs to a window: the last one may be shorter (its RMS uses its real length).
  for (let a = 0; a < n; a += W) {
    const e = Math.min(n, a + W);
    windows.push({ t: Number((a / SR).toFixed(2)), seconds: Number(((e - a) / SR).toFixed(3)), voice: rmsDb(voice, a, e), music: rmsDb(bgm, a, e), source: src ? rmsDb(src, a, Math.min(e, src.length)) : null, mix: rmsDb(ref, a, e), residual: rmsDb(res, a, e) });
  }
  return { windows, mix_db: rmsDb(ref), residual_db: rmsDb(res) };
}
export function coverage(lens, seconds, tolSeconds = 0.1) {
  const expected = Math.round(seconds * SR);
  const tol = Math.round(tolSeconds * SR);
  return { ok: Object.values(lens).every((n) => Math.abs(n - expected) <= tol), detail: { expected_samples: expected, tolerance_samples: tol, ...lens } };
}
const median = (xs) => { const s = [...xs].sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

// Thresholds are named so the report states exactly what was required.
export function audioChecks(a, { minGap = 8, minWindowGap = 0, speechDb = -30, maxDuck = 12, residualGap = 15, windowResidualGap = 10, quietDb = -50, quietResidualCeiling = -45 } = {}) {
  // Speech windows: the voice is clearly speaking (not a fading tail or a mostly-silent edge window).
  const speech = a.windows.filter((w) => w.voice > speechDb && w.seconds >= 0.25);
  const gaps = speech.map((w) => w.voice - w.music);
  const worst = speech.reduce((m, w) => (m && m.voice - m.music <= w.voice - w.music ? m : w), null);
  // Loud windows: residual well below the mix. Quiet windows (pauses): residual under an absolute ceiling,
  // so nothing audible can be inserted where the stems are silent.
  const badRes = a.windows.filter((w) => (w.mix > quietDb ? w.mix - w.residual < windowResidualGap : w.residual > quietResidualCeiling));
  // Ducking depth against the ORIGINAL music, only where the original has music to keep.
  const ducked = speech.filter((w) => w.source !== null && w.source > -60).map((w) => w.source - w.music);
  const r = (x) => Number(x.toFixed(1));
  const secs = speech.reduce((t, w) => t + w.seconds, 0);
  return [
    { name: 'delivered_audio_matches_stems', ok: a.mix_db - a.residual_db >= residualGap && badRes.length === 0,
      detail: { mix_db: r(a.mix_db), residual_db: r(a.residual_db), min_gap_db: residualGap, quiet_window_ceiling_db: quietResidualCeiling, windows_failing: badRes.map((w) => w.t).slice(0, 20) } },
    { name: 'voice_present', ok: secs >= 1, detail: { speech_seconds: r(secs), speech_threshold_db: speechDb } },
    { name: 'voice_above_music', ok: speech.length > 0 && median(gaps) >= minGap && gaps.every((g) => g >= minWindowGap),
      detail: { median_gap_db: speech.length ? r(median(gaps)) : null, worst_window: worst && { t: worst.t, voice_db: r(worst.voice), music_db: r(worst.music) }, min_median_gap_db: minGap, min_window_gap_db: minWindowGap } },
    { name: 'music_still_audible', ok: ducked.length > 0 ? median(ducked) <= maxDuck : a.windows.every((w) => w.source === null || w.source <= -60),
      detail: { applicable: a.windows.some((w) => w.source !== null), median_ducking_db: ducked.length ? r(median(ducked)) : null, max_ducking_db: maxDuck, windows_with_original_music: ducked.length } },
  ];
}

const DISPLAY = 'stream=codec_name,profile,width,height,pix_fmt,sample_aspect_ratio,display_aspect_ratio,color_range,color_space,color_transfer,color_primaries,r_frame_rate:stream_side_data=rotation,displaymatrix:stream_tags=rotate';
export function displayMeta(file) {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', DISPLAY, '-of', 'json', file], { encoding: 'utf8' }));
  return j.streams?.[0] ?? null;
}

export function verify({ source, out, expectSeconds, minGap = 8, maxDuck = 12 }) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });
  const ds = duration(source);
  const dout = duration(out);
  add('duration_matches_source', Math.abs(dout - ds) <= 0.15, { source: ds, output: dout });
  if (expectSeconds) add('duration_matches_spec', Math.abs(dout - expectSeconds) <= 0.15, { expected: expectSeconds, output: dout });
  const ms = videoMd5(source);
  const mo = videoMd5(out);
  add('picture_kept_bit_exact', ms === mo, { source: ms, output: mo });
  const dmS = displayMeta(source);
  const dmO = displayMeta(out);
  add('display_metadata_kept', JSON.stringify(dmS) === JSON.stringify(dmO), { source: dmS, output: dmO });
  const o = pcm(out, '0:a:0');
  const v = pcm(`${out}.voice.wav`);
  const b = pcm(`${out}.bgm.wav`);
  const ref = new Int16Array(Math.min(v.length, b.length));
  for (let i = 0; i < ref.length; i++) ref[i] = Math.max(-32768, Math.min(32767, v[i] + b[i]));
  // Every decoded track must cover the whole video (±0.1 s encoder padding) before anything is compared,
  // so a short delivered track or short stems cannot hide behind the common prefix.
  // A source without audio has no music to keep: retention is then not applicable (src = null).
  const srcHasAudio = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', source], { encoding: 'utf8' }).trim() !== '';
  const src = srcHasAudio ? pcm(source, '0:a:0') : null;
  const cov = coverage({ delivered: o.length, voice_stem: v.length, music_stem: b.length }, dout);
  cov.detail.source_audio = src ? src.length : 'none';
  add('audio_covers_full_duration', cov.ok, cov.detail);
  const lag = bestLag(o, ref);
  const a = analyze(o, v, b, { lag, src });
  for (const c of audioChecks(a, { minGap, maxDuck })) add(c.name, c.ok, { ...c.detail, ...(c.name === 'delivered_audio_matches_stems' ? { lag_samples: lag } : {}) });
  const peak = /Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(ff(['-i', out, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-']).split('Summary:').pop() ?? '');
  const tp = peak ? Number(peak[1]) : NaN;
  add('no_clipping', tp < -0.5, { true_peak_dbfs: tp });
  const sha256 = createHash('sha256').update(readFileSync(out)).digest('hex');
  return { ok: checks.every((c) => c.ok), sha256, checks };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const r = verify({ source: arg('--source'), out: arg('--out'), expectSeconds: arg('--expect-seconds') ? Number(arg('--expect-seconds')) : undefined, minGap: Number(arg('--min-gap', '8')), maxDuck: Number(arg('--max-duck', '12')) });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
