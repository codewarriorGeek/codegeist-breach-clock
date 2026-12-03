/**
 * Breach notice drafts. Pure functions: given the incident view, one clock and the list of
 * items the law says a notice must contain, build a Confluence page body (storage format).
 *
 * Rules that keep this honest:
 *  - The page is created as a Confluence DRAFT. A person reviews, completes and files it
 *    through the regulator's own channel. The app never sends anything.
 *  - Only facts the app actually holds are filled in (awareness time, affected systems,
 *    data categories, deadline, contact from settings). Everything else is a visible
 *    "[To complete]" marker, never invented text.
 *  - Every required item shows the law's own wording and the source link.
 */

/** Arabic headings for the fixed parts of a Saudi PDPL draft (bilingual page). */
const AR = {
  draft: "مسودة للمراجعة. لم تُرسل.",
  facts: "الوقائع المعروفة",
  required: "البنود المطلوبة نظامًا",
  complete: "[للاستكمال]",
  delay: "أسباب التأخير",
  sources: "المصادر",
  law: "النظام والمادة",
  recipient: "الجهة المستلمة",
  deadline: "الموعد النهائي",
  aware: "وقت العلم بالحادثة",
  systems: "الأنظمة المتأثرة",
  categories: "فئات البيانات",
  condition: "شرط الإبلاغ",
  contact: "جهة الاتصال",
};

const TO_COMPLETE = "[To complete]";

export function escapeXml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Which known fact, if any, answers a required item. Matched on the item key. */
function prefill(item, facts) {
  const k = item.key.toLowerCase();
  if (/categor|type_of_data|kinds?_of/.test(k) && facts.categories) return facts.categories;
  if (/contact|dpo|officer/.test(k) && facts.contact) return facts.contact;
  if (/(time|date|discover|aware)/.test(k) && !/measure|consequen/.test(k)) return facts.awareLine;
  if (/system|source|location/.test(k) && facts.systemsLine) return facts.systemsLine;
  return null;
}

function bilingual(en, arKey, ar) {
  return ar ? `${escapeXml(en)} / <span dir="rtl">${escapeXml(AR[arKey])}</span>` : escapeXml(en);
}

/**
 * @param o.view       assessIncident() result
 * @param o.clock      one entry of view.clocks
 * @param o.contents   { article, source, verified, items: [{ key, label, label_ar?, law_text }], notes }
 * @param o.settings   normalised settings (dpoContact is optional)
 * @param o.incident   stored incident
 * @param o.issue      { key, summary, url }
 * @param o.now        Date
 * @returns { title, body } body is Confluence storage format
 */
export function buildNotice({ view, clock, contents, settings, incident, issue, now = new Date() }) {
  const ar = clock.packId === "sa-pdpl";
  const law = view.laws.find((l) => l.id === clock.packId) || { name: clock.law, regulator: "" };
  const recipient = clock.audience === "regulator" ? law.regulator : "Affected individuals";
  const systems = view.systems || [];
  const categories = [...new Set(systems.flatMap((s) => s.categories || []))].join(", ");
  const facts = {
    awareLine: `${incident.awareAt.replace("T", " ").slice(0, 16)} UTC`,
    systemsLine: systems.map((s) => `${s.name} (${s.region}, ${s.country})`).join("; "),
    categories: categories || null,
    contact: settings.dpoContact || null,
  };
  const overdue = clock.state === "overdue"
    || (clock.deadlineUtc && new Date(clock.deadlineUtc) < now);
  const audienceWord = clock.audience === "regulator" ? "regulator" : "individuals";
  const title = `${issue.key} ${clock.law} ${clock.article} notice to the ${audienceWord} (draft)`;

  const row = (labelEn, arKey, value) => `<tr><th>${bilingual(labelEn, arKey, ar)}</th><td>${
    value ? escapeXml(value) : `<strong>${TO_COMPLETE}</strong>`}</td></tr>`;

  const parts = [];
  parts.push(`<ac:structured-macro ac:name="warning"><ac:rich-text-body><p><strong>${
    bilingual("Draft for review. Not sent.", "draft", ar)}</strong> Prepared by Amanah Breach Clock from ${
    escapeXml(issue.key)} on ${escapeXml(now.toISOString().slice(0, 16).replace("T", " "))} UTC. A person must check every line, complete the marked items and file the notice through the ${
    escapeXml(recipient)} channel. ${escapeXml(view.disclaimer)}</p></ac:rich-text-body></ac:structured-macro>`);

  parts.push(`<h2>${bilingual("Known facts", "facts", ar)}</h2><table><tbody>`
    + row("Law and article", "law", `${clock.law} ${clock.article}`)
    + row("Recipient", "recipient", recipient)
    + row("Deadline", "deadline", clock.deadlineLocal
      ? `${clock.deadlineLocal} (UTC ${clock.deadlineUtc.replace("T", " ").replace("Z", "")})${
        clock.hijriEn ? `; ${clock.hijriEn}` : ""}`
      : clock.rule)
    + row("Became aware", "aware", facts.awareLine)
    + row("Affected systems", "systems", facts.systemsLine)
    + row("Data categories (from the Data Map)", "categories", facts.categories)
    + row("Applies if", "condition", clock.condition)
    + row("Contact point", "contact", facts.contact)
    + `</tbody></table>`);
  if (issue.url) parts.push(`<p>Incident: <a href="${escapeXml(issue.url)}">${escapeXml(issue.key)} ${escapeXml(issue.summary || "")}</a></p>`);

  parts.push(`<h2>${bilingual(`What ${contents.article || clock.article} requires`, "required", ar)}</h2>`);
  if (!contents.verified) {
    parts.push(`<p><em>The item list for this notice is not verified against the official text yet. Check it before relying on it.</em></p>`);
  }
  for (const item of contents.items || []) {
    const value = prefill(item, facts);
    const heading = ar && item.label_ar
      ? `${escapeXml(item.label)} / <span dir="rtl">${escapeXml(item.label_ar)}</span>`
      : escapeXml(item.label);
    parts.push(`<h3>${heading}</h3><p><em>Law: ${escapeXml(item.law_text)}</em></p><p>${
      value ? escapeXml(value) : `<strong>${ar ? `${TO_COMPLETE} ${AR.complete}` : TO_COMPLETE}</strong>`}</p>`);
  }
  if (overdue && clock.audience === "regulator") {
    parts.push(`<h3>${bilingual("Reasons for the delay", "delay", ar)}</h3><p><strong>${TO_COMPLETE}</strong> This notice is after the ${clock.hours}-hour deadline. Explain why.</p>`);
  }
  if (contents.notes) parts.push(`<p><em>${escapeXml(contents.notes)}</em></p>`);
  parts.push(`<h2>${bilingual("Sources", "sources", ar)}</h2><ul>${
    [contents.source, clock.source].filter((u, i, a) => u && a.indexOf(u) === i)
      .map((u) => `<li><a href="${escapeXml(u)}">${escapeXml(u)}</a></li>`).join("")}</ul>`);
  return { title, body: parts.join("\n") };
}

/** Number of "[To complete]" markers, so the issue comment can say how much is left. */
export function countToComplete(body) {
  return (body.match(/\[To complete\]/g) || []).length;
}
