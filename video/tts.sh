#!/bin/bash
# Renders every spoken line with Phonon 31M, voice Trevor (24 kHz mono; upsampled to 48 kHz stereo at mux time).
cd "$(dirname "$0")"
python3 -c "
import json
for sc in json.load(open('script.json')):
    for i,l in enumerate(sc['lines']):
        print(f\"{sc['n']:02d}_{i}\t{l['spoken']}\")
" | while IFS=$'\t' read -r id text; do
  [ -f narr/$id.wav ] && continue
  nice -n 10 ~/hackathons/tools/tts-venv/bin/ptts -m hf://gradium/phonon-31m-en -l en -q q8_0 -v Trevor --threads 6 -o narr/$id.wav "$text" >/dev/null 2>&1 || echo "FAIL $id"
done
ls narr | wc -l
