// Checks every <!-- field:name max:N --> block in listing.md against its character limit.
import { readFileSync } from "node:fs";
const text = readFileSync(new URL("./listing.md", import.meta.url), "utf8");
const re = /<!-- field:(\S+) max:(\d+) -->\n([\s\S]*?)\n<!-- \/field -->/g;
let bad = 0, n = 0;
for (const [, name, max, body] of text.matchAll(re)) {
  n++;
  const len = [...body.trim()].length;
  const ok = len <= Number(max);
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "OVER"} ${name.padEnd(16)} ${String(len).padStart(4)} / ${max}`);
}
if (/—/.test(text)) { console.log("em dash found"); bad++; }
console.log(`${n - bad} of ${n} fields within limits`);
process.exit(bad ? 1 : 0);
