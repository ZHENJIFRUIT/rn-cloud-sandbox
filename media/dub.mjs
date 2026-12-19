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

// Pure: builds the filter graph, so it can be unit-tested without ffmpeg.
export function filterGraph({ duration, delayMs, voiceLufs, withBgm }) {
  const d = duration.toFixed(3);
  const voice = `[1:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=${voiceLufs}:TP=-2:LRA=7,aresample=48000,adelay=${delayMs}|${delayMs},apad,atrim=0:${d},asplit=3[v_mix][v_sc][v_out]`;
  const full = `apad=whole_dur=${d},atrim=0:${d}`;
  if (!withBgm) return `${voice};[v_mix]${full}[mix];[v_sc]anullsink;[v_out]${full}[voice];anullsrc=r=48000:cl=stereo,atrim=0:${d}[bgm]`;
  const bgm = `[0:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${d}[bgm_in];[bgm_in][v_sc]sidechaincompress=threshold=0.02:ratio=4:attack=20:release=400:makeup=1[bgm_d];[bgm_d]${full},asplit=2[bgm_mix][bgm]`;
  return `${voice};${bgm};[v_mix][bgm_mix]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.89,${full}[mix];[v_out]${full}[voice]`;
}

export function dub({ video, voice, out, delay = 0.3, voiceLufs = -16 }) {
  const duration = probeDuration(video);
  const withBgm = hasAudio(video);
  const graph = filterGraph({ duration, delayMs: Math.round(delay * 1000), voiceLufs, withBgm });
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-i', voice,
    '-filter_complex', graph,
    '-map', '0:v:0', '-map', '[mix]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', duration.toFixed(3), '-movflags', '+faststart', out,
    '-map', '[voice]', '-t', duration.toFixed(3), `${out}.voice.wav`,
    '-map', '[bgm]', '-t', duration.toFixed(3), `${out}.bgm.wav`], { stdio: 'inherit' });
  return { out, duration, withBgm };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  if (!arg('--video') || !arg('--voice') || !arg('--out')) { console.error('usage: --video in.mp4 --voice voice.wav --out out.mp4'); process.exit(2); }
  console.log(JSON.stringify(dub({ video: arg('--video'), voice: arg('--voice'), out: arg('--out'), delay: Number(arg('--delay', '0.3')), voiceLufs: Number(arg('--voice-lufs', '-16')) })));
}
