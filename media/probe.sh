#!/usr/bin/env bash
# RN-INFRA-005 cloud capability probe with FICTIONAL content only (public repo): builds a 20 s
# 1080x1920 test clip with burned-in Chinese subtitles and synthetic music, synthesizes a Chinese
# female voice, dubs it with media/dub.mjs and checks it with media/verify.mjs.
set -euo pipefail
W=${1:-probe-out}; mkdir -p "$W"
FONT=$(fc-list :lang=zh -f '%{file}\n' | grep -i -m1 'NotoSansCJK\|NotoSerifCJK' || fc-list :lang=zh -f '%{file}\n' | head -1)
echo "font=$FONT"; ffmpeg -version | head -1
ffmpeg -hide_banner -loglevel error -y \
  -f lavfi -i "testsrc2=size=1080x1920:rate=30:duration=20" \
  -f lavfi -i "aevalsrc='0.12*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*2*t))+0.09*sin(2*PI*277.18*t)+0.08*sin(2*PI*329.63*t)':s=48000:d=20" \
  -vf "drawtext=fontfile=$FONT:text='虛構測試字幕 RN-INFRA-005':fontsize=64:fontcolor=white:box=1:boxcolor=black@0.6:x=(w-tw)/2:y=h-260" \
  -c:v libx264 -pix_fmt yuv420p -preset veryfast -c:a aac -b:a 160k -ac 2 -shortest "$W/source.mp4"
TEXT='這是 RN 夢工廠的雲端配音測試，內容純屬虛構。我們正在驗證語音合成、背景音樂閃避與混音流程，確認人聲清楚，音樂不會蓋過說話的聲音。'
for sid in 45 46 47 48; do python media/tts_kokoro.py "$MODEL_DIR" "$sid" "$W/voice_$sid.wav" "$TEXT"; done
node media/dub.mjs --video "$W/source.mp4" --voice "$W/voice_${VOICE_SID:-47}.wav" --out "$W/dubbed.mp4"
node media/verify.mjs --source "$W/source.mp4" --out "$W/dubbed.mp4" --expect-seconds 20 | tee "$W/verify.json"
sha256sum "$W"/*.mp4 "$W"/*.wav | tee "$W/SHA256SUMS"
# Voice-only case: a source without an audio track must also dub and verify.
ffmpeg -hide_banner -loglevel error -y -i "$W/source.mp4" -map 0:v:0 -c copy "$W/source_noaudio.mp4"
node media/dub.mjs --video "$W/source_noaudio.mp4" --voice "$W/voice_${VOICE_SID:-47}.wav" --out "$W/dubbed_noaudio.mp4"
node media/verify.mjs --source "$W/source_noaudio.mp4" --out "$W/dubbed_noaudio.mp4" --expect-seconds 20 | tee "$W/verify_noaudio.json"
