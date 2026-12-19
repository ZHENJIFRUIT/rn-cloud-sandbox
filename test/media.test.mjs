import { readFileSync } from 'node:fs';
// Pure-function tests for the media pipeline (ffmpeg runs only in the media probe workflow).
import test from 'node:test';
import assert from 'node:assert/strict';
import { plan } from '../media/dub.mjs';
import { analyze, audioChecks, bestLag, coverage, rmsDb, SR } from '../media/verify.mjs';

const P = { video: 'v.mp4', voice: 'vo.wav', out: 'o.mp4', duration: 20.042, delayMs: 300, voiceLufs: -16 };

test('plan: three single-output steps, each padded to the full duration', () => {
  const steps = plan({ ...P, withBgm: true });
  assert.equal(steps.length, 3);
  assert.deepEqual(steps.map((s) => s.at(-1)), ['o.mp4.voice.wav', 'o.mp4.bgm.wav', 'o.mp4']);
  for (const s of steps) assert.ok(s.join(' ').includes('asetpts=N/SR/TB,apad=whole_dur=20.042,atrim=0:20.042'));
  assert.match(steps[0].join(' '), /loudnorm=I=-16:.*aresample=48000,adelay=300\|300/);
  assert.match(steps[1].join(' '), /volume='1':eval=frame/, 'no speech given → unity gain');
  assert.match(steps[2].join(' '), /amix=inputs=2:duration=longest:normalize=0,alimiter/);
  assert.deepEqual(steps[2].slice(steps[2].indexOf('-map'), steps[2].indexOf('-map') + 6), ['-map', '0:v:0', '-map', '[mix]', '-c:v', 'copy']);
});

test('plan without original audio makes a silent music stem of the full length', () => {
  const steps = plan({ ...P, withBgm: false });
  assert.doesNotMatch(steps[1].join(' '), /volume=/);
  assert.ok(steps[1].includes('20.042'));
});

// Synthetic PCM at SR: tone of a given dBFS level, optionally only within [t0, t1).
const tone = (sec, db, hz, t0 = 0, t1 = sec) => {
  const x = new Int16Array(Math.round(sec * SR)); const amp = 32768 * 10 ** (db / 20) * Math.SQRT2;
  for (let i = Math.round(t0 * SR); i < Math.round(t1 * SR); i++) x[i] = Math.round(amp * Math.sin(2 * Math.PI * hz * i / SR));
  return x;
};
const add = (...xs) => { const y = new Int16Array(xs[0].length); for (const x of xs) for (let i = 0; i < y.length; i++) y[i] += x[i]; return y; };
const byName = (cs) => Object.fromEntries(cs.map((c) => [c.name, c.ok]));

test('rmsDb of a sine is its level', () => {
  assert.ok(Math.abs(rmsDb(tone(1, -20, 440)) + 20) < 0.2);
});

test('good mix: voice 15 dB over music ducked 8 dB, delivered audio = stems', () => {
  const v = tone(4, -20, 300, 0.5, 3.5); const b = tone(4, -35, 97);
  assert.deepEqual(byName(audioChecks(analyze(add(v, b), v, b, { src: tone(4, -27, 97) }))), { delivered_audio_matches_stems: true, voice_present: true, voice_above_music: true, music_still_audible: true });
});

test('CODEX R1 P1: delivered audio replaced by music only fails even with honest-looking stems', () => {
  const v = tone(4, -20, 300, 0.5, 3.5); const b = tone(4, -35, 97);
  const r = byName(audioChecks(analyze(tone(4, -20, 97), v, b)));
  assert.equal(r.delivered_audio_matches_stems, false);
});

test('CODEX R1 P2: music covering half a second of speech fails despite a good average', () => {
  const v = tone(20, -20, 300); const b = add(tone(20, -35, 97, 0, 19.5), tone(20, -15, 97, 19.5, 20));
  const r = audioChecks(analyze(add(v, b), v, b));
  assert.equal(byName(r).voice_above_music, false);
  assert.equal(r.find((c) => c.name === 'voice_above_music').detail.worst_window.t, 19.5);
});

test('music erased under the voice (ducked 23 dB from the original) fails music_still_audible', () => {
  const v = tone(4, -20, 300); const b = tone(4, -50, 97);
  assert.equal(byName(audioChecks(analyze(add(v, b), v, b, { src: tone(4, -27, 97) }))).music_still_audible, false);
});

test('fading word tails and silent lead-in windows are not speech windows', () => {
  const v = add(tone(4, -20, 300, 0.3, 3), tone(4, -34, 300, 3, 3.5)); const b = tone(4, -36, 97);
  const r = audioChecks(analyze(add(v, b), v, b, { src: tone(4, -30, 97) }));
  assert.equal(byName(r).voice_above_music, true);
});

test('CODEX R2 P2: an audible insert in a silent pause fails', () => {
  const v = add(tone(20, -20, 300, 0, 10), tone(20, -20, 300, 10.5, 20)); const b = add(tone(20, -35, 97, 0, 10), tone(20, -35, 97, 10.5, 20));
  const good = byName(audioChecks(analyze(add(v, b), v, b)));
  assert.equal(good.delivered_audio_matches_stems, true);
  const tampered = add(v, b, tone(20, -20, 1000, 10, 10.5));
  const r = audioChecks(analyze(tampered, v, b));
  assert.equal(byName(r).delivered_audio_matches_stems, false);
  assert.deepEqual(r[0].detail.windows_failing, [10]);
});

test('CODEX R2 P2: short delivered audio or short stems fail coverage', () => {
  assert.equal(coverage({ delivered: 20 * SR, voice_stem: 20 * SR, music_stem: 20 * SR + 500 }, 20).ok, true);
  assert.equal(coverage({ delivered: 2 * SR, voice_stem: 20 * SR, music_stem: 20 * SR }, 20).ok, false);
  assert.equal(coverage({ delivered: 20 * SR, voice_stem: 2 * SR, music_stem: 2 * SR }, 20).ok, false);
});

test('CODEX R3 P2: the final partial window is checked too', () => {
  const v = add(tone(20.4, -20, 300, 0, 20)); const b = tone(20.4, -35, 97, 0, 20);
  const tampered = add(v, b, tone(20.4, -20, 1000, 20, 20.4));
  const r = audioChecks(analyze(tampered, v, b));
  assert.equal(byName(r).delivered_audio_matches_stems, false);
  assert.deepEqual(r[0].detail.windows_failing, [20]);
  assert.equal(byName(audioChecks(analyze(add(v, b), v, b))).delivered_audio_matches_stems, true);
});

test('CODEX R4 P2: no source audio → retention not applicable, voice-only dub can pass', () => {
  const v = tone(4, -20, 300, 0.5, 3.5); const b = new Int16Array(v.length);
  const r = audioChecks(analyze(v, v, b));
  assert.deepEqual(byName(r), { delivered_audio_matches_stems: true, voice_present: true, voice_above_music: true, music_still_audible: true });
  assert.equal(r.find((c) => c.name === 'music_still_audible').detail.applicable, false);
});

test('bestLag finds an encoder delay', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5);
  const ref = Int16Array.from({ length: 2 * SR }, () => Math.round(6000 * rnd())); const out = new Int16Array(ref.length + 400); out.set(ref, 357);
  assert.equal(bestLag(out, ref), 357);
});

import { parseVideoTask, dispatchArgv } from '../media/video-task.mjs';
const H = 'a'.repeat(64);
const good = ['kind: video-dub', 'source: SH-0001-source-v1/SH-0001_source_v1.mp4', `source-sha256: ${H}`, 'script: SH-0001-script-v1/script.txt', `script-sha256: ${H}`, 'voice-sid: 47', 'expect-seconds: 20'];

test('video-dub task: all fields required, strict shapes, no extras', () => {
  assert.ok(parseVideoTask(good).ok);
  assert.equal(parseVideoTask(good.filter((l) => !l.startsWith('script:'))).reason, 'MISSING_FIELD_script');
  assert.equal(parseVideoTask([...good, 'link: https://x']).reason, 'UNKNOWN_FIELD_link');
  assert.equal(parseVideoTask([...good, 'voice-sid: 48']).reason, 'DUPLICATE_FIELD_voice-sid');
  assert.equal(parseVideoTask(good.map((l) => l.startsWith('source:') ? 'source: ../etc/passwd' : l)).reason, 'BAD_FIELD_source');
  assert.equal(parseVideoTask(good.map((l) => l.startsWith('source-sha256') ? 'source-sha256: XYZ' : l)).reason, 'BAD_FIELD_source-sha256');
  assert.equal(parseVideoTask(good.map((l) => l.startsWith('expect-seconds') ? 'expect-seconds: 999' : l)).reason, 'BAD_FIELD_expect-seconds');
  assert.equal(parseVideoTask(good.map((l) => l.startsWith('script:') ? 'script: a/b;rm -rf' : l)).reason, 'BAD_FIELD_script');
});

test('dispatch argv is built without a shell and pins the private produce workflow', () => {
  const argv = dispatchArgv('RN-SH-0001', parseVideoTask(good).fields);
  assert.deepEqual(argv.slice(0, 5), ['workflow', 'run', 'produce.yml', '-R', 'ZHENJIFRUIT/rn-assets-private']);
  assert.ok(argv.includes('task=RN-SH-0001'));
  assert.throws(() => dispatchArgv('RN-SH-0001; x', parseVideoTask(good).fields));
});

import { fitCheck } from '../media/dub.mjs';
test('CODEX PR#9 P2: narration that cannot fit is refused before any trimming', () => {
  assert.equal(fitCheck({ voiceSeconds: 20, delayMs: 300, duration: 20.042 }).reason, 'VOICE_TOO_LONG');
  assert.equal(fitCheck({ voiceSeconds: 19.6, delayMs: 300, duration: 20.042 }).reason, 'VOICE_TOO_LONG');
  assert.equal(fitCheck({ voiceSeconds: 14.79, delayMs: 300, duration: 20.042 }).ok, true);
  assert.equal(fitCheck({ voiceSeconds: NaN, delayMs: 300, duration: 20 }).reason, 'DURATION_UNREADABLE');
  const src = readFileSync(new URL('../media/dub.mjs', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('export function dub('));
  assert.ok(body.indexOf('fitCheck(') < body.indexOf("execFileSync('ffmpeg'"), 'fit is checked before ffmpeg runs');
});

import { speechIntervals, duckExpr, DUCK_DB } from '../media/dub.mjs';
test('ducking envelope: speech stretches from silencedetect, music down from lead to hold, unity elsewhere', () => {
  const log = 'silence_start: 0\nsilence_end: 0.3 | silence_duration: 0.3\nsilence_start: 3.69\nsilence_end: 6.0 | x\nsilence_start: 19.73\n';
  assert.deepEqual(speechIntervals(log, 20.042), [[0.3, 3.69], [6, 19.73]]);
  assert.deepEqual(speechIntervals('', 20), [[0, 20]]);
  assert.deepEqual(speechIntervals('silence_start: 0\n', 20), []);
  const e = duckExpr([[0.3, 3.69]]);
  const at = (t) => Function('t', 'clip', 'max', `return ${e};`)(t, (x, lo, hi) => Math.min(hi, Math.max(lo, x)), Math.max);
  const db = (t) => 20 * Math.log10(at(t));
  assert.ok(Math.abs(db(0.0) + DUCK_DB) < 0.01, 'already fully ducked LEAD before the first word');
  assert.ok(Math.abs(db(3.9) + DUCK_DB) < 0.01, 'still fully ducked during HOLD after the last word');
  assert.equal(at(4.5), 1, 'music back to full between lines');
  assert.equal(duckExpr([]), '1');
  assert.doesNotMatch(duckExpr([[0.1, 1]]), /--/, 'negative ramp start stays parenthesised');
});
test('music stem: one input, envelope applied, full length kept', () => {
  const [, step2] = plan({ video: 'v.mp4', voice: 'a.wav', out: 'o.mp4', duration: 20.042, delayMs: 0, voiceLufs: -16, withBgm: true, speech: [[0.3, 3.69]] });
  const af = step2[step2.indexOf('-af') + 1];
  assert.match(af, /^aresample=48000,aformat=channel_layouts=stereo,asetpts=N\/SR\/TB,apad=whole_dur=20\.042,atrim=0:20\.042,volume='1-\(1-0\.3162\)\*.+':eval=frame,asetpts=N\/SR\/TB,apad=whole_dur=20\.042,atrim=0:20\.042$/);
});

import { execFileSync } from 'node:child_process';
const py = (args) => { try { return { out: execFileSync('python3', ['media/tts_kokoro.py', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { err: `${e.stderr}` }; } };
test('segmented script: parsed in order, malformed or unordered lines refused', () => {
  assert.match(py(['--check', '@0.3 一\n@6 二\n@11.5 三\n@16 四']).out, /segments=4 starts=\[0\.3, 6\.0, 11\.5, 16\.0\]/);
  assert.match(py(['--check', '整段文字一次念完']).out, /plain/);
  assert.match(py(['--check', '@6 二\n@0.3 一']).err, /SEGMENT_STARTS_NOT_INCREASING/);
  assert.match(py(['--check', '@0.3 一\n沒有時間的一行']).err, /BAD_SEGMENT_LINE/);
});
test('segment layout refuses a sentence that would run into the next subtitle', () => {
  const code = 'import sys; sys.path.insert(0, "media"); from tts_kokoro import layout; print(layout([(0.3,"a"),(6.0,"b")], [3.4, 3.9]))';
  assert.match(execFileSync('python3', ['-c', code], { encoding: 'utf8' }), /\(0\.3, 3\.7\)/);
  const bad = 'import sys; sys.path.insert(0, "media"); from tts_kokoro import layout; layout([(0.3,"a"),(3.0,"b")], [3.4, 1])';
  assert.throws(() => execFileSync('python3', ['-c', bad], { stdio: ['ignore', 'pipe', 'pipe'] }), /SEGMENT_OVERLAP/);
});
test('produce workflow: segmented scripts are dubbed with no extra delay', () => {
  const wf = readFileSync(new URL('../media/produce.workflow.yml', import.meta.url), 'utf8');
  assert.match(wf, /MODE=\$\(python media\/tts_kokoro\.py --check "\$\(cat "in\/\$\{SCRIPT#\*\/\}"\)"\)/);
  assert.match(wf, /DELAY=0\.3; \[\[ "\$MODE" == segments=\* \]\] && DELAY=0/);
  assert.match(py(['--check', '  @0.3 一\n\t@6 二']).out, /^segments=2/, 'indented segment lines are detected by the same parser');
  assert.match(wf, /--delay "\$DELAY"/);
});
