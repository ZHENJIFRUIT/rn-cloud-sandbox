#!/usr/bin/env node
// RN-INFRA-005 acceptance checks for a dubbed video, measured with ffmpeg (no human judgement here;
// accent and naturalness still need a listener):
//   1 duration within ±0.15 s of the source (and of --expect-seconds if given)
//   2 picture kept: the output video stream's packets have the same MD5 as the source's
//   3 voice above music: while the voice speaks, voice stem mean volume ≥ music stem + --min-gap dB,
//     and music still audible: gap ≤ --max-gap dB (the original music must be kept, not erased)
//   4 no clipping: final mix true peak below -0.5 dBFS
//   5 sha256 of the output, for handoff integrity
//   node media/verify.mjs --source in.mp4 --out out.mp4 [--expect-seconds 20] [--min-gap 8] [--max-gap 20]
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const ff = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8' }).stderr;
const duration = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim());
const videoMd5 = (f) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v:0', '-c', 'copy', '-f', 'md5', '-'], { encoding: 'utf8' }).trim();

// Speech regions of the voice stem: complement of silencedetect output, within [0, total].
export function speechRegions(silenceLog, total) {
  const starts = [...silenceLog.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1])));
  const ends = [...silenceLog.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const regions = [];
  let cursor = 0;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] > cursor + 0.05) regions.push([cursor, starts[i]]);
    cursor = ends[i] ?? total;
  }
  if (cursor < total - 0.05) regions.push([cursor, total]);
  return regions.filter(([a, b]) => b - a >= 0.2);
}

export function meanVolume(log) {
  const m = /mean_volume: (-?[\d.]+|-inf) dB/.exec(log);
  return !m || m[1] === '-inf' ? -Infinity : Number(m[1]);
}

function regionVolume(file, regions) {
  // Concatenate the speech regions with aselect, then volumedetect.
  const expr = regions.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join('+');
  return meanVolume(ff(['-i', file, '-af', `aselect='${expr}',volumedetect`, '-f', 'null', '-']));
}

export function verify({ source, out, expectSeconds, minGap = 8, maxGap = 20 }) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });
  const ds = duration(source);
  const dout = duration(out);
  add('duration_matches_source', Math.abs(dout - ds) <= 0.15, { source: ds, output: dout });
  if (expectSeconds) add('duration_matches_spec', Math.abs(dout - expectSeconds) <= 0.15, { expected: expectSeconds, output: dout });
  const ms = videoMd5(source);
  const mo = videoMd5(out);
  add('picture_kept_bit_exact', ms === mo, { source: ms, output: mo });
  const total = duration(`${out}.voice.wav`);
  const regions = speechRegions(ff(['-i', `${out}.voice.wav`, '-af', 'silencedetect=n=-45dB:d=0.25', '-f', 'null', '-']), total);
  const voice = regions.length ? regionVolume(`${out}.voice.wav`, regions) : -Infinity;
  const bgm = regions.length ? regionVolume(`${out}.bgm.wav`, regions) : -Infinity;
  add('voice_present', regions.length > 0 && voice > -40, { regions, voice_mean_db: voice });
  const gap = Number((voice - bgm).toFixed(1));
  add('voice_above_music', voice - bgm >= minGap, { voice_mean_db: voice, music_mean_db: bgm, gap_db: gap, min_gap_db: minGap });
  add('music_still_audible', bgm > -Infinity && voice - bgm <= maxGap, { music_mean_db: bgm, gap_db: gap, max_gap_db: maxGap });
  const peak = /Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(ff(['-i', out, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-']).split('Summary:').pop() ?? '');
  const tp = peak ? Number(peak[1]) : NaN;
  add('no_clipping', tp < -0.5, { true_peak_dbfs: tp });
  const sha256 = createHash('sha256').update(readFileSync(out)).digest('hex');
  return { ok: checks.every((c) => c.ok), sha256, checks };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const r = verify({ source: arg('--source'), out: arg('--out'), expectSeconds: arg('--expect-seconds') ? Number(arg('--expect-seconds')) : undefined, minGap: Number(arg('--min-gap', '8')), maxGap: Number(arg('--max-gap', '20')) });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
