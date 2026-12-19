# RN-INFRA-005 probe TTS: sherpa-onnx (Apache-2.0) + Kokoro multi-lang v1.0 (Apache-2.0), CPU only.
# usage: python media/tts_kokoro.py <model_dir> <sid> <out.wav> <text>
import sys, sherpa_onnx, soundfile
d, sid, out, text = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
k = sherpa_onnx.OfflineTtsKokoroModelConfig(
    model=f"{d}/model.onnx", voices=f"{d}/voices.bin", tokens=f"{d}/tokens.txt",
    data_dir=f"{d}/espeak-ng-data", dict_dir=f"{d}/dict",
    lexicon=f"{d}/lexicon-us-en.txt,{d}/lexicon-zh.txt")
cfg = sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(kokoro=k, num_threads=2), max_num_sentences=1)
tts = sherpa_onnx.OfflineTts(cfg)
audio = tts.generate(text, sid=sid, speed=1.0)
soundfile.write(out, audio.samples, samplerate=audio.sample_rate, subtype="PCM_16")
print(f"sid={sid} sr={audio.sample_rate} seconds={len(audio.samples)/audio.sample_rate:.2f} speakers={tts.num_speakers}")
