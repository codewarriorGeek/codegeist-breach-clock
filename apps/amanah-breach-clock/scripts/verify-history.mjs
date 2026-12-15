#!/usr/bin/env node
/**
 * Offline check of a Breach Clock history (the "audit" array of an incident record, as JSON).
 *   node scripts/verify-history.mjs history.json [expected-hash-prefix]
 * Recomputes every SHA-256 link. With a hash prefix (from a filing comment on the issue), also
 * checks that an entry with that hash exists in the chain. Exit code 0 = intact, 1 = broken.
 */
import fs from "node:fs";
import { verifyHistory } from "../src/history.js";

const [file, prefix] = process.argv.slice(2);
if (!file) {
  console.error("usage: node scripts/verify-history.mjs history.json [hash-prefix]");
  process.exit(2);
}
const data = JSON.parse(fs.readFileSync(file, "utf8"));
const audit = Array.isArray(data) ? data : data.audit || [];
const r = verifyHistory(audit);
if (!r.ok) {
  console.log(`BROKEN at entry ${r.brokenAt + 1} of ${r.entries}: ${JSON.stringify(audit[r.brokenAt])}`);
  process.exit(1);
}
console.log(`Intact: ${r.chained} chained entries (${r.unchained} written before chaining). Latest hash ${r.head}`);
if (prefix) {
  const hit = audit.find((e) => e.hash && e.hash.startsWith(prefix));
  console.log(hit ? `Found ${prefix}: "${hit.what}" at ${hit.at}` : `No entry with hash ${prefix}`);
  process.exit(hit ? 0 : 1);
}
