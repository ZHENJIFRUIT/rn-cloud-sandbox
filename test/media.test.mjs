// Pure-function tests for the media pipeline (ffmpeg runs only in the media probe workflow).
import test from 'node:test';
import assert from 'node:assert/strict';
import { filterGraph } from '../media/dub.mjs';
import { speechRegions, meanVolume } from '../media/verify.mjs';

test('filter graph ducks the original music under the voice and keeps the full length', () => {
  const g = filterGraph({ duration: 20.042, delayMs: 300, voiceLufs: -16, withBgm: true });
  assert.match(g, /\[bgm_in\]\[v_sc\]sidechaincompress=/);
  assert.match(g, /loudnorm=I=-16:.*aresample=48000,adelay=300\|300/);
  assert.match(g, /atrim=0:20\.042/);
  assert.match(g, /amix=inputs=2:duration=first:normalize=0,alimiter/);
  for (const label of ['[mix]', '[voice]', '[bgm]']) assert.ok(g.includes(label), label);
});

test('without original audio the graph still yields mix, voice and a silent music stem', () => {
  const g = filterGraph({ duration: 5, delayMs: 0, voiceLufs: -16, withBgm: false });
  assert.doesNotMatch(g, /sidechaincompress/);
  for (const label of ['[mix]', '[voice]', '[bgm]']) assert.ok(g.includes(label), label);
});

test('speech regions are the gaps between silences, short blips dropped', () => {
  const log = 'silence_start: 0\nsilence_end: 0.31 | silence_duration: 0.31\nsilence_start: 6.2\nsilence_end: 6.6\nsilence_start: 12.0\nsilence_end: 20 | x';
  assert.deepEqual(speechRegions(log, 20), [[0.31, 6.2], [6.6, 12]]);
  assert.deepEqual(speechRegions('', 3), [[0, 3]]);
  assert.deepEqual(speechRegions('silence_start: 0\nsilence_end: 3', 3), []);
});

test('mean volume parsing, -inf means silent', () => {
  assert.equal(meanVolume('[Parsed_volumedetect_0] mean_volume: -23.4 dB'), -23.4);
  assert.equal(meanVolume('mean_volume: -inf dB'), -Infinity);
  assert.equal(meanVolume('nothing'), -Infinity);
});
