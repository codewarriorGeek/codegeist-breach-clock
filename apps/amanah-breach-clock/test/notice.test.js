import { describe, expect, it } from "vitest";
import { DEMO_SETTINGS, assessIncident, normaliseSettings } from "../src/core.js";
import { buildNotice, countToComplete, escapeXml } from "../src/notice.js";

const demo = normaliseSettings(DEMO_SETTINGS);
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

describe("notice drafts", () => {
  it("titles the draft with issue, law, article and audience", () => {
    expect(noticeFor("eu-gdpr").title).toBe("KAN-7 EU GDPR Art. 33(1) notice to the regulator (draft)");
  });
  it("says it is a draft that was not sent, and fills only known facts", () => {
    const { body } = noticeFor("eu-gdpr");
    expect(body).toMatch(/Draft for review\. Not sent\./);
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
  it("flags an unverified item list", () => {
    const view = assessIncident(demo, incident, new Date("2026-12-06T00:10:00Z"));
    const clock = view.clocks.find((c) => c.packId === "eu-gdpr");
    const { body } = buildNotice({ view, clock, contents: { ...contents, verified: false }, settings: demo, incident, issue });
    expect(body).toMatch(/not verified against the official text/);
  });
});
