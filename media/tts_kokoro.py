# RN-INFRA-005 TTS: sherpa-onnx (Apache-2.0) + Kokoro multi-lang v1.0 (Apache-2.0), CPU only.
# usage: python media/tts_kokoro.py <model_dir> <sid> <out.wav> <text>
#        python media/tts_kokoro.py --check <text>        (segment layout only, no model needed)
# Segmented text (every non-empty line "@<seconds> <sentence>", seconds increasing): each sentence is spoken
# on its own and placed at its start time (aligned to the on-screen subtitle). A sentence that would run into
# the next start is refused (SEGMENT_OVERLAP); the caller's fit check refuses one that runs past the video.
# Plain text (no "@" lines): spoken in one pass, as before.
import re, sys

SEG = re.compile(r'^@(\d{1,3}(?:\.\d{1,3})?)\s+(\S.*)$')

def parse(text):
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    if not any(l.startswith('@') for l in lines):
        return None
    segs = []
    for l in lines:
        m = SEG.match(l)
        if not m:
            raise ValueError(f'BAD_SEGMENT_LINE: {l[:40]}')
        segs.append((float(m.group(1)), m.group(2)))
    if any(b[0] <= a[0] for a, b in zip(segs, segs[1:])):
        raise ValueError('SEGMENT_STARTS_NOT_INCREASING')
    return segs

def layout(segs, durations, gap=0.1):
    """Start/end of each placed sentence; refuse overlap (a sentence must end gap s before the next start)."""
    out = []
    for i, ((start, _), dur) in enumerate(zip(segs, durations)):
        end = round(start + dur, 3)
        if i + 1 < len(segs) and end + gap > segs[i + 1][0]:
            raise ValueError(f'SEGMENT_OVERLAP: #{i + 1} ends {end:.2f} s, next starts {segs[i + 1][0]:.2f} s')
        out.append((start, end))
    return out

def main():
    if sys.argv[1] == '--check':
        segs = parse(sys.argv[2])
        print('plain' if segs is None else f'segments={len(segs)} starts={[s for s, _ in segs]}')
        return
    import numpy as np, sherpa_onnx, soundfile
    d, sid, out, text = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
    k = sherpa_onnx.OfflineTtsKokoroModelConfig(
        model=f"{d}/model.onnx", voices=f"{d}/voices.bin", tokens=f"{d}/tokens.txt",
        data_dir=f"{d}/espeak-ng-data", dict_dir=f"{d}/dict",
        lexicon=f"{d}/lexicon-us-en.txt,{d}/lexicon-zh.txt")
    cfg = sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(kokoro=k, num_threads=2), max_num_sentences=1)
    tts = sherpa_onnx.OfflineTts(cfg)
    segs = parse(text)
    if segs is None:
        audio = tts.generate(text, sid=sid, speed=1.0)
        sr, samples = audio.sample_rate, np.asarray(audio.samples, dtype=np.float32)
        print(f"sid={sid} sr={sr} seconds={len(samples)/sr:.2f} speakers={tts.num_speakers} mode=plain")
    else:
        parts = [tts.generate(t, sid=sid, speed=1.0) for _, t in segs]
        sr = parts[0].sample_rate
        placed = layout(segs, [len(p.samples) / sr for p in parts])
        chunks = [(int(round(start * sr)), np.asarray(p.samples, dtype=np.float32)) for (start, _), p in zip(placed, parts)]
        samples = np.zeros(max(a + len(c) for a, c in chunks), dtype=np.float32)  # sized from real sample counts
        for a, c in chunks:
            samples[a:a + len(c)] = c
        print(f"sid={sid} sr={sr} seconds={len(samples)/sr:.2f} speakers={tts.num_speakers} mode=segments "
              + ' '.join(f'[{a:.2f}-{b:.2f}]' for a, b in placed))
    soundfile.write(out, samples, samplerate=sr, subtype="PCM_16")

if __name__ == '__main__':
    main()
