#!/usr/bin/env python3
"""Build the public pages for breachclock.fawzai.com from the repo's markdown.

  /            marketplace/site/docs.md        (documentation)
  /privacy/    marketplace/privacy-policy.md
  /security/   SECURITY.md
  /terms/      marketplace/terms.md

Usage: python3 marketplace/site/build.py <out-dir>
Deploy: rsync -a <out-dir>/ user@host:/var/www/breachclock.fawzai.com/
"""
import os, shutil, sys
import markdown

here = os.path.dirname(os.path.abspath(__file__))
repo = os.path.dirname(os.path.dirname(here))
out = sys.argv[1]

PAGES = [
    ("index.html", os.path.join(here, "docs.md"), "Amanah Breach Clock"),
    ("privacy/index.html", os.path.join(repo, "marketplace", "privacy-policy.md"), "Privacy policy"),
    ("security/index.html", os.path.join(repo, "SECURITY.md"), "Security policy"),
    ("terms/index.html", os.path.join(repo, "marketplace", "terms.md"), "Terms of use"),
]

TEMPLATE = """<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="Breach and incident reporting clocks for Jira: which laws apply, why, and when each notice is due.">
<link rel="icon" href="/logo-144.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600;700&family=IBM+Plex+Mono&display=swap" rel="stylesheet">
<style>
:root{{--bg:#F7F4EE;--text:#16262A;--muted:#4A5B5E;--line:#D9D2C5;--ink:#12343B;--paper:#F4EFE6;--link:#0E5E6F;--code:#ECE6DB}}
@media (prefers-color-scheme: dark){{:root{{--bg:#0E2227;--text:#EDE8DF;--muted:#B9C7C4;--line:#2C4A50;--link:#7FD0DE;--code:#17343A}}}}
*{{box-sizing:border-box}}
html{{font-size:clamp(1em,0.95em + 0.25vw,1.125em)}}
body{{margin:0;background:var(--bg);color:var(--text);font-family:"IBM Plex Sans",system-ui,sans-serif;line-height:1.6}}
header{{background:var(--ink);color:var(--paper)}}
header .wrap{{display:flex;align-items:center;gap:14px;padding-top:14px;padding-bottom:14px}}
header img{{width:40px;height:40px}}
header a{{color:var(--paper);text-decoration:none;font-weight:700}}
header nav{{margin-left:auto;display:flex;gap:18px;font-size:.95rem}}
header nav a{{font-weight:400}}
.wrap{{max-width:760px;margin:0 auto;padding-left:16px;padding-right:16px}}
main{{padding:24px 0 48px}}
h1{{font-size:2rem;line-height:1.2;margin:.6em 0 .4em}}
h2{{font-size:1.35rem;margin:1.8em 0 .5em;padding-top:.6em;border-top:1px solid var(--line)}}
a{{color:var(--link)}}
code{{font-family:"IBM Plex Mono",monospace;background:var(--code);padding:.1em .35em;border-radius:4px;font-size:.9em}}
table{{border-collapse:collapse;width:100%;display:block;overflow-x:auto;font-size:.95rem}}
th,td{{text-align:left;vertical-align:top;padding:8px 10px;border-bottom:1px solid var(--line)}}
footer{{color:var(--muted);font-size:.9rem;border-top:1px solid var(--line);padding:18px 0 40px}}
</style></head>
<body>
<header><div class="wrap"><img src="/logo-144.png" alt=""><a href="/">Amanah Breach Clock</a>
<nav><a href="/">Docs</a><a href="/privacy/">Privacy</a><a href="/security/">Security</a><a href="/terms/">Terms</a></nav></div></header>
<main class="wrap">{body}</main>
<footer class="wrap">Amanah Breach Clock by Awani LLC. Engineering aid, not legal advice. Contact <a href="mailto:privacy@fawzai.com">privacy@fawzai.com</a>.</footer>
</body></html>
"""

for rel, src, title in PAGES:
    body = markdown.markdown(open(src, encoding="utf-8").read(), extensions=["tables"])
    path = os.path.join(out, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(TEMPLATE.format(title=title, body=body))
    print("wrote", rel)
shutil.copy(os.path.join(repo, "marketplace", "assets", "logo-144.png"), os.path.join(out, "logo-144.png"))
print("wrote logo-144.png")
