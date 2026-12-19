#!/usr/bin/env node
// RN-INFRA-005 dubbing step: add a voice-over to an existing video while keeping its picture (video
// stream copied bit-for-bit, so burned-in subtitles stay) and its background music (ducked under the
// voice with a sidechain compressor). Needs ffmpeg/ffprobe on PATH. Writes the stems next to --out
// (<out>.voice.wav, <out>.bgm.wav) so media/verify.mjs can measure voice vs music.
//   node media/dub.mjs --video in.mp4 --voice voice.wav --out out.mp4 [--delay 0.3] [--voice-lufs -16]
import { execFileSync, spawnSync } from 'node:child_process';

export function probeDuration(file) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());
}

export function hasAudio(file) {
  return execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim() !== '';
}

// Pure: the three ffmpeg invocations, each with ONE output so no split/back-pressure can shorten a track.
//   1 voice stem: loudness-normalised, delayed, padded/trimmed to exactly the video duration
//   2 music stem: the original audio ducked by an envelope around the voice's speech, padded/trimmed likewise
//   3 delivery: voice + music summed (no normalisation), limiter, AAC; picture stream copied
// Ducking by envelope: the music is lowered by DUCK_DB from LEAD_S before each spoken stretch until HOLD_S
// after it, with RAMP_S linear ramps. Speech stretches come from the voice stem itself (silencedetect), so the
// music is already down at the first syllable and stays down through quiet word endings; outside speech the
// music is untouched. (A sidechain compressor reacted late at onsets and released early on quiet tails, which
// verify rejected on real runs.)
export const DUCK_DB = 10;
export const LEAD_S = 0.3;
export const HOLD_S = 0.5;
export const RAMP_S = 0.15;
export const SILENCE_DB = -45;
export const MIN_SILENCE_S = 0.25;

// Pure: speech stretches [start, end] = the parts of [0, duration] that silencedetect did not call silent.
export function speechIntervals(log, duration) {
  const starts = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1])));
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const silent = starts.map((a, i) => [a, ends[i] ?? duration]);
  const out = []; let t = 0;
  for (const [a, b] of silent) { if (a > t + 1e-3) out.push([t, a]); t = Math.max(t, b); }
  if (t < duration - 1e-3) out.push([t, duration]);
  return out.map(([a, b]) => [Number(a.toFixed(3)), Number(b.toFixed(3))]);
}

// Pure: ffmpeg volume expression (eval=frame) for the duck envelope. No speech → unity gain.
export function duckExpr(speech, { duckDb = DUCK_DB, lead = LEAD_S, hold = HOLD_S, ramp = RAMP_S } = {}) {
  if (!speech.length) return '1';
  const g = (10 ** (-duckDb / 20)).toFixed(4);
  const f = (x) => x.toFixed(3);
  // Every number is parenthesised so a negative start (speech near t=0) never yields "t--x".
  const d = speech.map(([a, b]) => `clip((t-(${f(a - lead - ramp)}))/${f(ramp)},0,1)*clip(((${f(b + hold + ramp)})-t)/${f(ramp)},0,1)`);
  const D = d.reduce((acc, x) => `max(${acc},${x})`);
  return `1-(1-${g})*${D}`;
}

export function plan({ video, voice, out, duration, delayMs, voiceLufs, withBgm, speech = [] }) {
  const d = duration.toFixed(3);
  // asetpts renumbers by sample count: loudnorm can emit timestamps that do not start at 0, and atrim
  // (which trims by timestamp) would then cut the tail.
  const full = `asetpts=N/SR/TB,apad=whole_dur=${d},atrim=0:${d}`;
  const base = ['-hide_banner', '-loglevel', 'error', '-y'];
  const vStem = `${out}.voice.wav`;
  const bStem = `${out}.bgm.wav`;
  const step1 = [...base, '-i', voice, '-af',
    `aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=${voiceLufs}:TP=-2:LRA=7,aresample=48000,adelay=${delayMs}|${delayMs},${full}`,
    '-c:a', 'pcm_s16le', vStem];
  const step2 = withBgm
    ? [...base, '-i', video, '-af',
      `aresample=48000,aformat=channel_layouts=stereo,${full},volume='${duckExpr(speech)}':eval=frame,${full}`,
      '-c:a', 'pcm_s16le', bStem]
    : [...base, '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo`, '-t', d, '-c:a', 'pcm_s16le', bStem];
  const step3 = [...base, '-i', video, '-i', vStem, '-i', bStem, '-filter_complex',
    `[1:a][2:a]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.89,${full}[mix]`,
    '-map', '0:v:0', '-map', '[mix]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', d, '-movflags', '+faststart', out];
  return [step1, step2, step3];
}

// Pure: the whole narration (plus its delay and a short tail) must fit inside the video. The plan pads/trims
// every stem to the video length, so an overlong voice would otherwise be cut silently, and verify.mjs, which
// compares the delivery with the already-trimmed stem, could not notice. Refuse before anything is written.
export const TAIL_S = 0.2;
export function fitCheck({ voiceSeconds, delayMs, duration, tail = TAIL_S }) {
  if (![voiceSeconds, delayMs, duration].every(Number.isFinite) || voiceSeconds <= 0 || duration <= 0) return { ok: false, reason: 'DURATION_UNREADABLE' };
  const needed = delayMs / 1000 + voiceSeconds + tail;
  return needed <= duration ? { ok: true, needed, spare: duration - needed } : { ok: false, reason: 'VOICE_TOO_LONG', needed, duration };
}

export function dub({ video, voice, out, delay = 0.3, voiceLufs = -16 }) {
  const duration = probeDuration(video);
  const fit = fitCheck({ voiceSeconds: probeDuration(voice), delayMs: Math.round(delay * 1000), duration });
  if (!fit.ok) throw new Error(`${fit.reason}: narration needs ${fit.needed?.toFixed(3)} s, video has ${duration.toFixed(3)} s`);
  const withBgm = hasAudio(video);
  const args = { video, voice, out, duration, delayMs: Math.round(delay * 1000), voiceLufs, withBgm };
  const [step1] = plan(args);
  execFileSync('ffmpeg', step1, { stdio: 'inherit' });
  const det = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', `${out}.voice.wav`, '-af', `silencedetect=noise=${SILENCE_DB}dB:d=${MIN_SILENCE_S}`, '-f', 'null', '-'], { encoding: 'utf8' });
  if (det.status !== 0) throw new Error('SPEECH_DETECTION_FAILED');
  const speech = speechIntervals(det.stderr, duration);
  if (!speech.length) throw new Error('NO_SPEECH_IN_VOICE_STEM');
  const [, step2, step3] = plan({ ...args, speech });
  for (const argv of [step2, step3]) execFileSync('ffmpeg', argv, { stdio: 'inherit' });
  return { out, duration, withBgm, speech };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  if (!arg('--video') || !arg('--voice') || !arg('--out')) { console.error('usage: --video in.mp4 --voice voice.wav --out out.mp4'); process.exit(2); }
  console.log(JSON.stringify(dub({ video: arg('--video'), voice: arg('--voice'), out: arg('--out'), delay: Number(arg('--delay', '0.3')), voiceLufs: Number(arg('--voice-lufs', '-16')) })));
}
