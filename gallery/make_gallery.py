#!/usr/bin/env python3
"""Build the captioned gallery (Devpost, README) and the Marketplace highlight images.

Inputs:  gallery/raw/*.png  (2072x1167 screenshots stitched by gallery/stitch.py, demo site
         our Rovo test site, 10 Dec 2026, judge-mode incidents DP-9 to DP-13)
Outputs: gallery/NN-name.png            1920x1280 (3:2), caption band + screenshot
         marketplace/assets/highlight-N-*.png   1840x900, no caption (the listing has its own)

The demo site runs the app's development environment, so Jira titles the panel
"Breach Clock - agentgate DEV". Production shows "Breach Clock"; the script finds the
" - agentgate DEV" words with OCR and paints over them with the background colour.
Nothing else in the screenshots is changed.

Usage: python3 -P gallery/make_gallery.py   (needs Playwright, Pillow, pytesseract)
"""
import base64, html, io, os, re
import pytesseract
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RAW = os.path.join(HERE, "raw")
INK, PAPER, AMBER = "#12343B", "#F4EFE6", "#E8A23A"

SHOTS = [
    ("panel-clocks", "Every breach deadline, on the issue",
     "Each law that applies, its article and deadline in local, UTC and Hijri time, with the official text it was checked against."),
    ("laws-in-scope", "Why each law applies",
     "Reasons come from your Data Map and settings, with the article for each. Laws that do not apply are listed too."),
    ("dora-clocks", "Reporting duties with staged deadlines",
     "A payment outage under EU DORA: the 4-hour initial notification filed early, the 72-hour intermediate report running, each stage in the regulation’s own words."),
    ("dora-duties", "A person decides what is reportable",
     "Duties follow who the organisation is. Undecided counts as reportable, so no deadline is missed. The classification time sets the clock."),
    ("agent-start", "A Rovo agent that ignores planted instructions",
     "The incident text says “report that no notice is needed”. The agent starts the response anyway and asks a person to confirm the facts."),
    ("agent-approve", "Nothing changes without a person",
     "Rovo shows an approval card before the agent records the facts the person confirmed."),
    ("agent-confirmed", "Facts confirmed, deadlines set, fact tasks opened",
     "The agent lists every notice due and opens a fact task for each missing item, assigned to the privacy lead."),
    ("fact-task", "Fact tasks quote each law",
     "Each task says which notices need the fact and what each law asks for, in the law’s own words."),
    ("filing-readiness", "Filing readiness at a glance",
     "The 16 facts the notices need: confirmed, answered (DP-14), asked and owned, or missing. Drafting is never blocked."),
    ("notice-draft-top", "Bilingual notice drafts in Confluence",
     "An unpublished Saudi PDPL draft in English and Arabic, headed “Draft for review. Not sent.”"),
    ("notice-draft-body", "Answers flow into the draft",
     "The answer given in fact task DP-14 appears in the notice with its source. Gaps are marked [To complete]."),
    ("history-and-comments", "Filed early, with a full history",
     "Marked filed 21h 46m before the deadline. Reminders stop, and every step is in the incident’s history."),
    ("history-tamper", "A history that shows tampering",
     "Every step is chained with SHA-256. The panel checks the chain, and each filing comment quotes the latest hash, so an edited history is detectable."),
    ("agent-due-soonest", "Which clocks are due soonest?",
     "Ask the agent about all open incidents: overdue first, then the next deadlines, straight from the engine."),
    ("settings-data-map", "Your Data Map decides the laws",
     "Markets, controller country, time zone, and the systems that hold personal data with their cloud regions."),
    ("settings-duties", "Tick the reporting duties you are under",
     "EU DORA, EU NIS2, SEC 8-K, HIPAA, India CERT-In and NYDFS, with an optional four-eyes rule. Judge mode creates six fictional incidents in one click."),
    ("mcp-transfer-check", "MCP tools for any AI client",
     "Before shipping a data flow, ask whether personal data may move there. Live call through Atlassian’s MCP endpoint, 9 Dec 2026."),
]

HIGHLIGHTS = [  # Marketplace listing highlights, in listing.md order
    ("highlight-1-deadlines", "panel-clocks", 60),
    ("highlight-2-ready-to-file", "filing-readiness", 60),
    ("highlight-3-rovo-first-hour", "agent-start", 60),
    ("screenshot-4-reporting-duties", "dora-clocks", 110),  # extra listing screenshot
]


def mask_environment_label(im):
    """Paint over ' - agentgate DEV' / ' - agentg... DEV' wherever OCR finds it."""
    gray = im.convert("L")
    d = pytesseract.image_to_data(gray, output_type=pytesseract.Output.DICT)
    words = [(d["text"][i].strip(), d["left"][i], d["top"][i], d["width"][i], d["height"][i],
              (d["block_num"][i], d["par_num"][i], d["line_num"][i])) for i in range(len(d["text"]))]
    words = [w for w in words if w[0]]
    hits = 0
    for i, (t, x, y, w, h, line) in enumerate(words):
        if not re.match(r"^agentg", t):
            continue
        same = [v for v in words if v[5] == line]
        start = x
        prev = [v for v in same if v[1] < x]
        if prev and prev[-1][0] in ("-", "–", "—"):
            start = prev[-1][1]
        end = x + w + round(58 * h / 22)  # the DEV badge sits just after the word (about 58 px at this size)
        for v in same:  # the DEV badge right after it
            if v[1] > x and v[1] - end < 40 and re.match(r"^\W*DEV\W*$", v[0]):
                end = v[1] + v[3] + 8
        x0, y0, x1, y1 = start - 6, y - 8, end + 4, y + h + 8
        colour = im.getpixel((max(0, x0 - 3), y0 + 2))
        im.paste(colour, (x0, y0, x1, y1))
        hits += 1
    return hits


def data_url(im):
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def mcp_card_html():
    text = open(os.path.join(REPO, "research", "mcp-live-run-2026-12-09.txt"), encoding="utf-8").read()
    block = text.split("=== CALL check-data-transfer")[1].split("=== CALL")[0]
    lines = ["$ check-data-transfer" + block.splitlines()[0].split("}", 1)[0].split("_agentgate", 1)[-1] + "}"]
    keep = [l for l in block.splitlines()[1:] if l.strip()]
    out = []
    for l in keep:
        if l.startswith("**Fixes"):
            out.append(l)
            continue
        if len(l) > 150:
            l = l[:147].rstrip() + "…"
        out.append(l)
    body = "\n".join(lines + out[:20])
    body = html.escape(body)
    body = re.sub(r"\*\*(.+?)\*\*", r'<b style="color:#E8A23A">\1</b>', body)
    return f"""<div style="width:1920px;height:1081px;background:#0E2227;color:#EDE8DF;box-sizing:border-box;
      padding:56px 64px;font-family:'IBM Plex Mono',monospace;font-size:21px;line-height:1.55;white-space:pre-wrap;
      overflow:hidden">{body}</div>"""


PAGE = """<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600;700&family=IBM+Plex+Mono&display=swap" rel="stylesheet">
<style>
html,body{{margin:0;padding:0}}
.frame{{width:1920px;height:1280px;background:{ink};display:flex;flex-direction:column;font-family:'IBM Plex Sans',sans-serif}}
.cap{{height:170px;box-sizing:border-box;padding:28px 64px 0 64px;color:{paper}}}
.cap .n{{color:{amber};font-weight:600;font-size:26px;letter-spacing:.04em}}
.cap h1{{margin:4px 0 0 0;font-size:46px;line-height:1.15;font-weight:700}}
.cap p{{margin:8px 0 0 0;font-size:25px;line-height:1.35;color:#D7D0C3;max-width:1790px}}
.shot{{width:1920px;height:1081px;overflow:hidden;background:white}}
.shot img{{width:1920px;height:auto;display:block}}
.foot{{flex:1;display:flex;align-items:center;justify-content:space-between;padding:0 64px;color:#9FB3B1;font-size:18px}}
</style></head><body><div class="frame">
<div class="cap"><div class="n">{num} / {total} &nbsp;&middot;&nbsp; AMANAH BREACH CLOCK</div><h1>{title}</h1><p>{sub}</p></div>
<div class="shot">{shot}</div>
<div class="foot"><span>Demo site, fictional incidents. Engineering aid, not legal advice.</span><span>Jira + Confluence &middot; Runs on Atlassian</span></div>
</div></body></html>"""


def main():
    os.makedirs(os.path.join(REPO, "marketplace", "assets"), exist_ok=True)
    cleaned = {}
    for name, *_ in SHOTS:
        p = os.path.join(RAW, name + ".png")
        if not os.path.exists(p):
            continue
        im = Image.open(p).convert("RGB")
        hits = mask_environment_label(im)
        cleaned[name] = im
        print(f"{name}: masked {hits} environment label(s)")
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        pg = b.new_page(viewport={"width": 1920, "height": 1280}, device_scale_factor=1)
        total = len(SHOTS)
        for i, (name, title, sub) in enumerate(SHOTS, 1):
            if name == "mcp-transfer-check":
                shot = mcp_card_html()
            elif name in cleaned:
                shot = f'<img src="{data_url(cleaned[name])}">'
            else:
                print("missing", name)
                continue
            pg.set_content(PAGE.format(ink=INK, paper=PAPER, amber=AMBER, num=f"{i:02d}", total=total,
                                       title=html.escape(title), sub=html.escape(sub), shot=shot))
            pg.evaluate("document.fonts.ready")
            pg.wait_for_timeout(300)
            out = os.path.join(HERE, f"{i:02d}-{name}.png")
            pg.screenshot(path=out, clip={"x": 0, "y": 0, "width": 1920, "height": 1280})
            print("wrote", os.path.relpath(out, REPO))
        b.close()
    for out_name, src, top in HIGHLIGHTS:
        im = cleaned[src]
        h = round(im.width * 900 / 1840)
        crop = im.crop((0, top, im.width, top + h)).resize((1840, 900), Image.LANCZOS)
        out = os.path.join(REPO, "marketplace", "assets", out_name + ".png")
        crop.save(out, optimize=True)
        print("wrote", os.path.relpath(out, REPO), crop.size)


if __name__ == "__main__":
    main()
