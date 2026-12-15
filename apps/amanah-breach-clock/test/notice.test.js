import { describe, expect, it } from "vitest";
import { loadPacks } from "@amanah/engine";
import { DEMO_SETTINGS, assessIncident, normaliseSettings } from "../src/core.js";
import { buildNotice, countToComplete, escapeXml } from "../src/notice.js";
import NOTICE_CONTENTS from "../src/notice-contents.json" with { type: "json" };

// The demo company's privacy settings, without the reporting duties added on 15 Dec (DORA):
// these tests and the controls registered on 9 Dec are about the privacy laws.
const PRIVACY_DEMO = { ...DEMO_SETTINGS, regimes: [] };

const demo = normaliseSettings(PRIVACY_DEMO);
const incident = { personalData: true, systemIds: ["support-transcripts"], awareAt: "2026-12-05T00:10:00.000Z" };
const issue = { key: "KAN-7", summary: "S3 <bucket> & transcripts", url: "https://example.atlassian.net/browse/KAN-7" };
const contents = { article: "Art. 33(3)", source: "https://eur-lex.europa.eu/eli/reg/2016/679/oj", verified: true,
  items: [
    { key: "nature_categories_numbers", label: "Nature, categories and numbers", law_text: "nature of the breach including categories and approximate number" },
    { key: "dpo_contact", label: "Contact point", law_text: "name and contact details of the data protection officer" },
    { key: "likely_consequences", label: "Likely consequences", law_text: "likely consequences of the breach" },
  ] };

function noticeFor(packId, now = new Date("2026-12-06T00:10:00Z")) {
  const view = assessIncident(demo, incident, now);
  const clock = view.clocks.find((c) => c.packId === packId && c.audience === "regulator");
  return buildNotice({ view, clock, contents, settings: demo, incident, issue, now });
}

function realNotice(packId, audience, now = new Date("2026-12-06T00:10:00Z"), done = undefined) {
  const inc = done ? { ...incident, done } : incident;
  const view = assessIncident(demo, inc, now);
  const clock = view.clocks.find((c) => c.packId === packId && c.audience === audience);
  return buildNotice({ view, clock, contents: NOTICE_CONTENTS[packId][audience], settings: demo,
    incident: inc, issue, now });
}

describe("notice drafts", () => {
  it("titles the draft with issue, law, article and audience", () => {
    expect(noticeFor("eu-gdpr").title).toBe("KAN-7 EU GDPR Art. 33(1) notice to the regulator (draft)");
  });
  it("says it is a draft that was not sent, and fills only known facts", () => {
    const { body } = noticeFor("eu-gdpr");
    expect(body).toMatch(/Draft for review\. Not sent\./);
    expect(body).toContain('ac:name="note"'); // yellow box: a draft, not an error
    expect(body).toMatch(/\(UTC \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)/); // minutes, no seconds
    expect(body).toMatch(/Support transcripts \(S3\) \(eu-central-1, DE\)/);
    expect(body).toMatch(/contact details, support conversations/);
    expect(body).toMatch(/Layla Al-Harbi/);
    expect(body).toMatch(/2026-12-05 00:10 UTC/);
    // Consequences are not known to the app, so they stay a visible marker.
    expect(body).toMatch(/Likely consequences<\/h3><p><em>Law: likely consequences of the breach<\/em><\/p><p><strong>\[To complete\]/);
  });
  it("escapes issue text so a ticket cannot inject markup", () => {
    const { body } = noticeFor("eu-gdpr");
    expect(body).toContain("S3 &lt;bucket&gt; &amp; transcripts");
    expect(body).not.toContain("<bucket>");
    expect(escapeXml('"<x>&')).toBe("&quot;&lt;x&gt;&amp;");
  });
  it("adds Arabic headings for a Saudi PDPL notice", () => {
    const { body } = noticeFor("sa-pdpl");
    expect(body).toMatch(/مسودة للمراجعة/);
    expect(body).toMatch(/dir="rtl"/);
    expect(body).toMatch(/Jumada al-Akhirah 1448 AH/);
  });
  it("adds a reasons-for-delay section once the deadline has passed", () => {
    const late = noticeFor("eu-gdpr", new Date("2026-12-09T00:00:00Z")).body;
    expect(late).toMatch(/Reasons for the delay/);
    expect(noticeFor("eu-gdpr").body).not.toMatch(/Reasons for the delay/);
    expect(countToComplete(late)).toBeGreaterThan(countToComplete(noticeFor("eu-gdpr").body));
  });
  it("has a verified item list for every law and audience the engine can produce", () => {
    for (const p of loadPacks()) {
      for (const aud of ["regulator", "individuals"]) {
        const c = NOTICE_CONTENTS[p.id]?.[aud];
        expect(c, `${p.id} ${aud}`).toBeTruthy();
        expect(c.verified).toBe(true);
        expect(c.items.length).toBeGreaterThan(0);
        expect(new Set(c.items.map((i) => i.key)).size).toBe(c.items.length);
        for (const i of c.items) {
          expect(i.law_text.split(/\s+/).length).toBeLessThanOrEqual(25);
          if (p.id === "sa-pdpl") expect(i.label_ar, `${aud} ${i.key}`).toBeTruthy();
        }
      }
    }
    expect(JSON.stringify(NOTICE_CONTENTS)).not.toMatch(/[\u2013\u2014]/);
  });
  it("fills the real GDPR list only where the fact answers the item", () => {
    const { body } = realNotice("eu-gdpr", "regulator");
    const item = (label) => body.split(`<h3>${label}</h3>`)[1].split("<h3>")[0];
    // Categories of PEOPLE are not the Data Map's data categories: stays open.
    expect(item("Categories and approx. number of people affected")).not.toMatch(/Data Map/);
    expect(item("Categories and approx. number of people affected")).toMatch(/\[To complete\]/);
    // Data categories are a lead, not an answer.
    expect(item("Categories and approx. number of records")).toMatch(/Known so far: From the Data Map: contact details, support conversations\. Confirm which were affected\. <strong>\[To complete\]/);
    expect(item("DPO or other contact point")).toMatch(/Layla Al-Harbi/);
    expect(item("DPO or other contact point")).not.toMatch(/To complete/);
  });
  it("asks for delay reasons only after the deadline, once", () => {
    const onTime = realNotice("eu-gdpr", "regulator").body;
    expect(onTime).toMatch(/Not needed if this notice is filed by the deadline \(08 December 2026/);
    const late = realNotice("eu-gdpr", "regulator", new Date("2026-12-09T00:00:00Z")).body;
    expect(late).toMatch(/This notice is after the 72-hour deadline\. Explain why\./);
    expect(late).not.toMatch(/Reasons for the delay<\/h3>/);
  });
  it("Saudi draft: Arabic item headings and the individuals-notified statement", () => {
    const fresh = realNotice("sa-pdpl", "regulator").body;
    expect(fresh).toMatch(/بيان بإشعار أصحاب البيانات من عدمه/);
    expect(fresh).toMatch(/Known so far: Not marked notified in Breach Clock yet\./);
    const done = realNotice("sa-pdpl", "regulator", undefined,
      { "sa-pdpl:individuals": { by: "abc", at: "2026-12-05T08:00:00.000Z" } }).body;
    expect(done).toMatch(/Marked notified in Breach Clock on 2026-12-05 08:00 UTC\./);
  });
  it("shows the law's caveats, such as India not yet in force", () => {
    const s = normaliseSettings({ markets: ["IN"], controllerCountry: "IN", timeZone: "Asia/Kolkata",
      systems: [{ id: "a", name: "A", region: "ap-south-1" }] });
    const inc = { personalData: true, systemIds: ["a"], awareAt: "2026-12-05T00:00:00Z" };
    const view = assessIncident(s, inc, new Date("2026-12-05T01:00:00Z"));
    const clock = view.clocks.find((c) => c.packId === "in-dpdp" && c.audience === "regulator");
    const { body } = buildNotice({ view, clock, contents: NOTICE_CONTENTS["in-dpdp"].regulator,
      settings: s, incident: inc, issue });
    expect(body).toMatch(/not yet fully in force/);
  });
  it("flags an unverified item list", () => {
    const view = assessIncident(demo, incident, new Date("2026-12-06T00:10:00Z"));
    const clock = view.clocks.find((c) => c.packId === "eu-gdpr");
    const { body } = buildNotice({ view, clock, contents: { ...contents, verified: false }, settings: demo, incident, issue });
    expect(body).toMatch(/not verified against the official text/);
  });
});
