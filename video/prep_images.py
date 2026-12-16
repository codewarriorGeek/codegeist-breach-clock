"""Cleaned screenshots for the video: gallery/raw/*.png with the environment label masked
(same OCR mask as gallery/make_gallery.py), plus the MCP output card, all 2072x1167."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "gallery"))
import make_gallery as g
from PIL import Image
from playwright.sync_api import sync_playwright

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public", "img")
os.makedirs(out, exist_ok=True)
for name in [n for n, *_ in g.SHOTS] + ["dora-clocks", "dora-duties"]:
    p = os.path.join(g.RAW, name + ".png")
    if os.path.exists(p):
        im = Image.open(p).convert("RGB")
        g.mask_environment_label(im)
        im.save(os.path.join(out, name + ".png"))
with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg = b.new_page(viewport={"width": 1920, "height": 1081}, device_scale_factor=2072 / 1920)
    pg.set_content('<html><head><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&display=swap" rel="stylesheet">'
                   '<style>body{margin:0}</style></head><body>' + g.mcp_card_html() + "</body></html>")
    pg.evaluate("document.fonts.ready"); pg.wait_for_timeout(400)
    pg.screenshot(path=os.path.join(out, "mcp-transfer-check.png"), clip={"x": 0, "y": 0, "width": 1920, "height": 1081})
    b.close()
for f in sorted(os.listdir(out)):
    print(f, Image.open(os.path.join(out, f)).size)
