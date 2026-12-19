#!/usr/bin/env node
// RN-INFRA-005 dubbing step: add a voice-over to an existing video while keeping its picture (video
// stream copied bit-for-bit, so burned-in subtitles stay) and its background music (ducked under the
// voice with a sidechain compressor). Needs ffmpeg/ffprobe on PATH. Writes the stems next to --out
// (<out>.voice.wav, <out>.bgm.wav) so media/verify.mjs can measure voice vs music.
//   node media/dub.mjs --video in.mp4 --voice voice.wav --out out.mp4 [--delay 0.3] [--voice-lufs -16]
import { execFileSync } from 'node:child_process';

export function probeDuration(file) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());
}

export function hasAudio(file) {
  return execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim() !== '';
}

// Pure: the three ffmpeg invocations, each with ONE output so no split/back-pressure can shorten a track.
//   1 voice stem: loudness-normalised, delayed, padded/trimmed to exactly the video duration
//   2 music stem: the original audio ducked by the voice stem (sidechain), padded/trimmed likewise
//   3 delivery: voice + music summed (no normalisation), limiter, AAC; picture stream copied
// Lookahead ducking: the sidechain is the voice stem advanced by LOOKAHEAD_MS PLUS the voice stem itself, so
// the music is already down when a word starts (a compressor fed only the voice reacts after the onset) and
// stays down until the word really ends (an advanced-only sidechain would release LOOKAHEAD_MS too early).
export const LOOKAHEAD_MS = 300; // = the default voice delay, so the music is already ducked at the first word

export function plan({ video, voice, out, duration, delayMs, voiceLufs, withBgm }) {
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
    ? [...base, '-i', video, '-i', vStem, '-filter_complex',
      `[0:a]aresample=48000,aformat=channel_layouts=stereo,${full}[m];[1:a]aformat=channel_layouts=stereo,asplit=2[va][vb];[va]atrim=start=${(LOOKAHEAD_MS / 1000).toFixed(3)},asetpts=N/SR/TB,${full}[vahead];[vb]${full}[vnow];[vahead][vnow]amix=inputs=2:duration=longest:normalize=0[sc];[m][sc]sidechaincompress=threshold=0.04:ratio=3:attack=20:release=400:makeup=1,${full}[out]`,
      '-map', '[out]', '-c:a', 'pcm_s16le', bStem]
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
  for (const argv of plan({ video, voice, out, duration, delayMs: Math.round(delay * 1000), voiceLufs, withBgm })) {
    execFileSync('ffmpeg', argv, { stdio: 'inherit' });
  }
  return { out, duration, withBgm };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  if (!arg('--video') || !arg('--voice') || !arg('--out')) { console.error('usage: --video in.mp4 --voice voice.wav --out out.mp4'); process.exit(2); }
  console.log(JSON.stringify(dub({ video: arg('--video'), voice: arg('--voice'), out: arg('--out'), delay: Number(arg('--delay', '0.3')), voiceLufs: Number(arg('--voice-lufs', '-16')) })));
}
