#!/bin/bash
# Final mix: re-encodes the near-lossless render at a constant 16 Mbps (YouTube serves HD sooner), normalises the narration to -14 LUFS (two-pass
# loudnorm, true peak -1.5 dB), 48 kHz stereo AAC 320k, faststart. Also writes a 1080p phone copy.
set -euo pipefail
export PATH="$HOME/hackathons/tools/tts-venv/bin:$(cd "$(dirname "$0")" && pwd)/node_modules/@remotion/compositor-linux-x64-gnu:$PATH"
cd "$(dirname "$0")/out"
IN=${IN:-breach-clock-render.mp4}
OUT=${OUT:-amanah-breach-clock-demo.mp4}
PHONE=${PHONE:-breach-clock-phone.mp4}
M=$(ffmpeg -hide_banner -i "$IN" -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
g() { echo "$M" | python3 -c "import json,sys; print(json.load(sys.stdin)['$1'])"; }
AF="loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true,aresample=48000"
ffmpeg -hide_banner -y -i "$IN" -map 0:v -map 0:a -c:v libx264 -preset slow -pix_fmt yuv420p -b:v 16M -minrate 16M -maxrate 16M -bufsize 16M -x264-params nal-hrd=cbr:force-cfr=1 -af "$AF" -ac 2 -ar 48000 -c:a aac -b:a 320k -movflags +faststart "$OUT"
ffmpeg -hide_banner -y -i "$OUT" -vf scale=1920:1080:flags=lanczos -c:v libx264 -preset slow -b:v 3M -maxrate 4M -bufsize 8M \
  -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart "$PHONE"
ffprobe -v error -show_entries format=duration,bit_rate:stream=codec_name,width,height,r_frame_rate,sample_rate,channels -of compact "$OUT"
ffmpeg -hide_banner -i "$OUT" -af ebur128=framelog=quiet -f null - 2>&1 | grep -A1 "Integrated loudness" | tail -1
