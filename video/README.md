# Demo video

Narrated walkthrough of the real app on the demo site (10 Dec 2026), 2560x1440, 30 fps.

1. `gallery/raw/*.png`: screenshots from the demo site (see `gallery/stitch.py`).
2. `python3 -P prep_images.py`: masks the development environment label and renders the MCP card into `public/img/`.
3. `./tts.sh`: narration from `script.json` with Phonon 31M, voice Trevor, into `narr/`.
4. `python3 prep.py`: timings into `src/data.json` and audio into `public/audio/`.
5. `npx remotion render src/index.ts BreachClock out/breach-clock-render.mp4 --codec=h264 --video-bitrate=16M --audio-bitrate=320k`
6. Final mux: 48 kHz stereo AAC, `-movflags +faststart` (see the ffmpeg line in the commit message).
