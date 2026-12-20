#!/usr/bin/env python3
"""Make the Devpost copy of the gallery: 15 images (Devpost's limit) in upload order,
with the number line redrawn as "NN / 15". Only the number line changes.

Usage: python3 gallery/devpost_set.py   (writes gallery/devpost/NN-name.png)
"""
import glob, os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ORDER = ["panel-clocks", "dora-clocks", "laws-in-scope", "dora-duties", "filing-readiness", "fact-task",
         "notice-draft-top", "notice-draft-body", "agent-start", "agent-confirmed", "agent-due-soonest",
         "history-tamper", "settings-duties", "settings-data-map", "mcp-transfer-check"]
FONT = os.path.expanduser("~/.fonts/ibmplexarabic/IBMPlexSansArabic-SemiBold.ttf")
AMBER = (232, 162, 58)


def main():
    out_dir = os.path.join(HERE, "devpost")
    os.makedirs(out_dir, exist_ok=True)
    font = ImageFont.truetype(FONT, 26)
    for i, name in enumerate(ORDER, 1):
        src = glob.glob(os.path.join(HERE, f"[0-9][0-9]-{name}.png"))
        assert len(src) == 1, name
        im = Image.open(src[0]).convert("RGB")
        ink = im.getpixel((10, 10))
        d = ImageDraw.Draw(im)
        d.rectangle((56, 30, 1000, 66), fill=ink)       # the old number line (rows 36 to 58)
        x = 64
        for ch in f"{i:02d} / {len(ORDER)}  ·  AMANAH BREACH CLOCK":
            d.text((x, 56), ch, font=font, fill=AMBER, anchor="ls")
            x += font.getlength(ch) + 26 * 0.04          # letter-spacing .04em, as in the page style
        out = os.path.join(out_dir, f"{i:02d}-{name}.png")
        im.save(out, optimize=True)
        print("wrote", os.path.relpath(out, HERE))


if __name__ == "__main__":
    main()
