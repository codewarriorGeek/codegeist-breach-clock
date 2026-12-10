"""Copies narration into public/audio and writes src/data.json (30 fps) from script.json."""
import json, os, shutil, wave
FPS, LEAD, GAP, TAIL = 30, 0.5, 0.35, 0.7
os.makedirs("public/audio", exist_ok=True)
dur = lambda p: (lambda w: w.getnframes() / w.getframerate())(wave.open(p))
scenes = []
for sc in json.load(open("script.json")):
    lead = 1.2 if sc.get("kind") in ("title", "close") else LEAD
    t, lines = lead, []
    for i, l in enumerate(sc["lines"]):
        src = f"narr/{sc['n']:02d}_{i}.wav"
        shutil.copy(src, "public/audio/" + os.path.basename(src))
        d = dur(src)
        lines.append({"text": l["caption"], "src": "audio/" + os.path.basename(src), "from": round(t * FPS), "dur": round(d * FPS)})
        t += d + GAP
    tail = 2.5 if sc.get("kind") == "close" else TAIL
    total = t - GAP + tail
    scenes.append({"n": sc["n"], "kind": sc.get("kind", "shot"), "image": sc.get("image"), "image2": sc.get("image2"),
                   "focus": sc.get("focus", []), "focus2": sc.get("focus2", []),
                   "duration": round(total * FPS), "lines": lines})
    print(f"{sc['n']:2d} {sc['title']:<24} {total:6.1f}s")
json.dump({"fps": FPS, "scenes": scenes}, open("src/data.json", "w"), indent=1)
print("total", round(sum(s["duration"] for s in scenes) / FPS, 1), "s")
