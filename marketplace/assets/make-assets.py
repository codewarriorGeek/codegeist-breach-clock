#!/usr/bin/env python3
"""Render the Marketplace logo (144 x 144) and banner (1120 x 548) as PNG.

Usage: python3 marketplace/assets/make-assets.py --partner "Partner name"
Needs Playwright (Chromium) and the IBM Plex Sans Arabic font installed locally.
"""
import argparse, html, os
from playwright.sync_api import sync_playwright

INK = "#12343B"      # background
PAPER = "#F4EFE6"    # clock and text
AMBER = "#E8A23A"    # the deadline arc, the only accent
MUTED = "#B9C7C4"    # secondary text

# Stopwatch: ring, crown, hand, and the amber arc from 12 to 2 o'clock (the deadline window).
LOGO = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144" width="{{w}}" height="{{w}}">
  {{bg}}
  <rect x="62" y="20" width="20" height="11" rx="3" fill="{PAPER}"/>
  <circle cx="72" cy="78" r="40" fill="none" stroke="{PAPER}" stroke-width="9"/>
  <path d="M72 38 A40 40 0 0 1 106.64 58" fill="none" stroke="{AMBER}" stroke-width="9" stroke-linecap="round"/>
  <line x1="72" y1="78" x2="86" y2="54" stroke="{PAPER}" stroke-width="7" stroke-linecap="round"/>
  <circle cx="72" cy="78" r="6.5" fill="{PAPER}"/>
</svg>"""

BG = f'<rect width="144" height="144" rx="32" fill="{INK}"/>'


def page(body, w, h):
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
      html,body{{margin:0;width:{w}px;height:{h}px;overflow:hidden;background:{INK}}}
      body{{font-family:"IBM Plex Sans Arabic",sans-serif;color:{PAPER}}}
    </style></head><body>{body}</body></html>"""


def banner(partner):
    logo = LOGO.format(w=260, bg="")
    return page(f"""
      <div style="position:absolute;left:72px;top:92px;width:640px">
        <div style="font-size:26px;font-weight:500;color:{AMBER};line-height:1.5;text-align:left">
          <span lang="ar" dir="rtl">&#1571;&#1605;&#1575;&#1606;&#1577;</span></div>
        <div style="font-size:62px;font-weight:700;line-height:1.1;margin-top:6px">Amanah<br>Breach Clock</div>
        <div style="font-size:27px;font-weight:400;line-height:1.45;margin-top:26px;color:{PAPER}">
          Every privacy deadline, the moment<br>the incident starts.</div>
        <div style="font-size:20px;font-weight:500;margin-top:34px;color:{MUTED}">
          For Jira and Confluence &nbsp;|&nbsp; by {html.escape(partner)}</div>
      </div>
      <div style="position:absolute;right:96px;top:128px">{logo}</div>
    """, 1120, 548)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--partner", required=True)
    ap.add_argument("--out", default=os.path.dirname(os.path.abspath(__file__)))
    a = ap.parse_args()
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name, content, w, h, scale in [
            ("logo-144.png", page(LOGO.format(w=144, bg=BG), 144, 144).replace(f"background:{INK}", "background:transparent"), 144, 144, 1),
            ("banner-1120x548.png", banner(a.partner), 1120, 548, 1),
        ]:
            pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=scale)
            pg.set_content(content)
            pg.evaluate("document.fonts.ready")
            pg.screenshot(path=os.path.join(a.out, name), omit_background=name.startswith("logo"))
            print("wrote", name)
        b.close()


if __name__ == "__main__":
    main()
