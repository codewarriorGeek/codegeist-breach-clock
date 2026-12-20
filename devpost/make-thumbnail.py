#!/usr/bin/env python3
"""Render the Devpost project thumbnail (1500 x 1000, 3:2) in the Marketplace banner's style.

Usage: python3 devpost/make-thumbnail.py
Needs Playwright (Chromium) and the IBM Plex Sans Arabic font installed locally.
"""
import os
from playwright.sync_api import sync_playwright

INK, PAPER, AMBER, MUTED = "#12343B", "#F4EFE6", "#E8A23A", "#B9C7C4"
LOGO = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144" width="400" height="400">
  <rect x="62" y="20" width="20" height="11" rx="3" fill="{PAPER}"/>
  <circle cx="72" cy="78" r="40" fill="none" stroke="{PAPER}" stroke-width="9"/>
  <path d="M72 38 A40 40 0 0 1 106.64 58" fill="none" stroke="{AMBER}" stroke-width="9" stroke-linecap="round"/>
  <line x1="72" y1="78" x2="86" y2="54" stroke="{PAPER}" stroke-width="7" stroke-linecap="round"/>
  <circle cx="72" cy="78" r="6.5" fill="{PAPER}"/>
</svg>"""
HTML = f"""<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{{margin:0;width:1500px;height:1000px;overflow:hidden;background:{INK}}}
  body{{font-family:"IBM Plex Sans Arabic",sans-serif;color:{PAPER}}}
</style></head><body>
  <div style="position:absolute;left:110px;top:190px;width:900px">
    <div style="font-size:54px;font-weight:500;color:{AMBER};line-height:1.5;text-align:left">
      <span lang="ar" dir="rtl">&#1571;&#1605;&#1575;&#1606;&#1577;</span></div>
    <div style="font-size:124px;font-weight:700;line-height:1.08;margin-top:8px">Amanah<br>Breach Clock</div>
    <div style="font-size:52px;font-weight:400;line-height:1.4;margin-top:44px">
      Every breach reporting deadline,<br>inside Jira.</div>
    <div style="font-size:38px;font-weight:500;margin-top:52px;color:{MUTED}">
      GDPR &nbsp;|&nbsp; Gulf PDPL &nbsp;|&nbsp; DORA &nbsp;|&nbsp; NIS2 &nbsp;|&nbsp; SEC 8-K</div>
  </div>
  <div style="position:absolute;right:70px;top:270px">{LOGO}</div>
</body></html>"""

if __name__ == "__main__":
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "thumbnail-1500x1000.png")
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1500, "height": 1000})
        pg.set_content(HTML)
        pg.evaluate("document.fonts.ready")
        pg.screenshot(path=out)
        b.close()
    print("wrote", out)
