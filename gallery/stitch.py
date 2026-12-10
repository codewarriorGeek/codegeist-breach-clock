#!/usr/bin/env python3
"""Join screenshot tiles captured side by side (left to right) into one image.

Usage: python3 gallery/stitch.py <out.png> <left.png> <right.png> [...]
The browser tool returns each half of the viewport at near-native resolution
(1036x1167 per half of a 1920x1081 CSS-pixel window at 1.5x), so two halves give 2072x1167.
"""
import sys
from PIL import Image

args = sys.argv[1:]
erase = []  # --erase x,y,w,h (in stitched pixels): fill with the colour just left of the box (hides the mouse pointer)
while "--erase" in args:
    i = args.index("--erase")
    erase.append(tuple(int(v) for v in args[i + 1].split(",")))
    del args[i:i + 2]
out, *tiles = args
ims = [Image.open(t).convert("RGB") for t in tiles]
h = min(i.height for i in ims)
canvas = Image.new("RGB", (sum(i.width for i in ims), h), "white")
x = 0
for i in ims:
    canvas.paste(i.crop((0, 0, i.width, h)), (x, 0))
    x += i.width
for x0, y0, w, hh in erase:
    colour = canvas.getpixel((max(0, x0 - 2), y0))
    canvas.paste(colour, (x0, y0, x0 + w, y0 + hh))
canvas.save(out, optimize=True)
print(out, canvas.size)
