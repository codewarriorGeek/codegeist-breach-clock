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
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "") // not allowed in XML: would make Confluence reject the page
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * The same fact is worded differently in each law. Each notice item key maps to one plain fact,
 * so a person answers it once and the answer fills every notice that needs it.
 */
export const FACTS = {
  what_happened: { label: "What happened (nature of the breach)", keys: ["nature_of_breach", "breach_description", "breach_nature_and_form", "breach_nature_and_extent", "incident_description", "breach_notice", "updated_description"] },
  people_affected: { label: "Who is affected, and roughly how many people", keys: ["data_subjects_categories_and_count", "data_subject_count", "affected_count_and_records"] },
  data_affected: { label: "Which personal data, and roughly how many records", keys: ["records_categories_and_count", "data_categories_and_types", "personal_info_types"] },
  when_happened: { label: "When and where it happened", keys: ["breach_date_time", "breach_timing_and_location", "breach_date"] },
  awareness: { label: "When the organisation became aware", keys: ["awareness_time"] },
  consequences: { label: "Likely consequences for the people affected", keys: ["likely_consequences", "risks_and_impact", "potential_risks", "likely_impact", "likely_effects"] },
  measures: { label: "Measures taken or proposed", keys: ["measures_taken_or_proposed", "mitigation_measures_taken", "measures_taken", "mitigation_measures", "corrective_measures"] },
  prevention: { label: "Steps to stop it happening again", keys: ["recurrence_prevention"] },
  causes: { label: "Causes, and who did it if known", keys: ["facts_and_causes", "breach_causes", "findings_on_perpetrator"] },
  advice: { label: "Advice for the people affected", keys: ["recommendations_for_individual", "safety_measures_for_individual"] },
  contact: { label: "Contact point (DPO or similar)", keys: ["contact_point", "contact_person", "dpo_details", "business_name_and_contact"] },
  individuals_told: { label: "Whether and when people were told", keys: ["individuals_notified_statement", "individual_intimation_report", "notice_date"] },
  delay_reasons: { label: "Reasons for any delay", keys: ["reasons_for_delay", "delay_justification", "law_enforcement_delay"] },
  documents: { label: "Supporting documents", keys: ["supporting_documents", "sample_notice_copy"] },
  other: { label: "Other items the regulator asks for", keys: ["other_office_requirements", "credit_bureau_contacts", "identity_theft_services_offer"] },
};

const FACT_OF = Object.fromEntries(Object.entries(FACTS).flatMap(([fact, f]) => f.keys.map((k) => [k, fact])));

/** The plain fact a notice item belongs to (its own key when unmapped). */
export function factKey(itemKey) {
  return FACT_OF[itemKey] || itemKey;
}

/** Items that ask why a notice is late. Only required once the deadline has passed. */
export const DELAY_KEYS = new Set(["reasons_for_delay", "delay_justification"]);

/**
 * What the app knows for a required item, by exact item key (see src/notice-contents.json).
 * { value, full }: full means the fact answers the item; otherwise it is shown as
 * "Known so far" and the item keeps its [To complete] marker. The Data Map says what a
 * system holds, not what was taken, so data categories are never a full answer.
 */
export function prefill(item, facts) {
  const known = (value, full = false) => (value ? { value, full } : null);
  const answer = (facts.answers || {})[factKey(item.key)] || (facts.answers || {})[item.key];
  if (answer?.value) {
    return known(`${answer.value}${answer.sourceKey ? ` (from ${answer.sourceKey})` : ""}`, true);
  }
  switch (item.key) {
    case "awareness_time": return known(facts.awareLine, true);
    case "contact_point":
    case "contact_person":
    case "dpo_details": return known(facts.contact, true);
    case "business_name_and_contact": return known(facts.contact);
    case "records_categories_and_count":
    case "data_categories_and_types":
    case "personal_info_types":
      return known(facts.categories && `From the Data Map: ${facts.categories}. Confirm which were affected.`);
    case "breach_timing_and_location":
      return known(facts.systemsLine && `Became aware ${facts.awareLine}. Systems: ${facts.systemsLine}.`);
    case "individuals_notified_statement":
    case "individual_intimation_report":
      return known(facts.individualsNotified);
    default: return null;
  }
}

function bilingual(en, arKey, ar) {
  return ar ? `${escapeXml(en)} / <span dir="rtl">${escapeXml(AR[arKey])}</span>` : escapeXml(en);
}

/** The facts the app holds for one notice (see prefill). */
export function noticeFacts({ view, clock, settings, incident }) {
  const systems = view.systems || [];
  const categories = [...new Set(systems.flatMap((s) => s.categories || []))].join(", ");
  return {
    awareLine: `${incident.awareAt.replace("T", " ").slice(0, 16)} UTC`,
    systemsLine: systems.map((s) => `${s.name} (${s.region}, ${s.country})`).join("; "),
    categories: categories || null,
    contact: settings.dpoContact || null,
    individualsNotified: (() => {
      const d = (incident.done || {})[`${clock.packId}:individuals`];
      return d ? `Marked notified in Breach Clock on ${d.at.replace("T", " ").slice(0, 16)} UTC.`
        : "Not marked notified in Breach Clock yet.";
    })(),
    answers: incident.answers || {},
  };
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
  const recipient = clock.recipient || (clock.audience === "regulator" ? law.regulator : "Affected individuals");
  const facts = noticeFacts({ view, clock, settings, incident });
  const overdue = clock.state === "overdue"
    || (clock.deadlineUtc && new Date(clock.deadlineUtc) < now);
  const audienceWord = clock.audience === "regulator" ? "regulator" : "individuals";
  const title = clock.stageLabel ? `${issue.key} ${clock.law} ${clock.stageLabel} to ${clock.recipient} (draft)`
    : `${issue.key} ${clock.law} ${clock.article} notice to the ${audienceWord} (draft)`;

  const row = (labelEn, arKey, value) => `<tr><th>${bilingual(labelEn, arKey, ar)}</th><td>${
    value ? escapeXml(value) : `<strong>${TO_COMPLETE}</strong>`}</td></tr>`;

  const parts = [];
  parts.push(`<ac:structured-macro ac:name="note"><ac:rich-text-body><p><strong>${
    bilingual("Draft for review. Not sent.", "draft", ar)}</strong> Prepared by Amanah Breach Clock from ${
    escapeXml(issue.key)} on ${escapeXml(now.toISOString().slice(0, 16).replace("T", " "))} UTC. A person must check every line, complete the marked items and file the notice through the ${
    escapeXml(recipient)} channel. ${escapeXml(view.disclaimer)}</p></ac:rich-text-body></ac:structured-macro>`);

  parts.push(`<h2>${bilingual("Known facts", "facts", ar)}</h2><table><tbody>`
    + row("Law and article", "law", `${clock.law} ${clock.article}`)
    + row("Recipient", "recipient", recipient)
    + row("Deadline", "deadline", clock.deadlineLocal
      ? `${clock.deadlineLocal} (UTC ${clock.deadlineUtc.replace("T", " ").slice(0, 16)})${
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
  if (law.caveats && law.caveats.length) {
    parts.push(`<ac:structured-macro ac:name="info"><ac:rich-text-body>${
      law.caveats.map((c) => `<p>${escapeXml(c)}</p>`).join("")}</ac:rich-text-body></ac:structured-macro>`);
  }
  const marker = `<strong>${ar ? `${TO_COMPLETE} ${AR.complete}` : TO_COMPLETE}</strong>`;
  let hasDelayItem = false;
  for (const item of contents.items || []) {
    const heading = ar && item.label_ar
      ? `${escapeXml(item.label)} / <span dir="rtl">${escapeXml(item.label_ar)}</span>`
      : escapeXml(item.label);
    let answer;
    if (DELAY_KEYS.has(item.key)) {
      hasDelayItem = true;
      answer = overdue
        ? `${marker} This notice is after the ${clock.hours}-hour deadline. Explain why.`
        : `Not needed if this notice is filed by the deadline${clock.deadlineLocal ? ` (${escapeXml(clock.deadlineLocal)})` : ""}.`;
    } else {
      const known = prefill(item, facts);
      answer = !known ? marker
        : known.full ? escapeXml(known.value)
          : `Known so far: ${escapeXml(known.value)} ${marker}`;
    }
    parts.push(`<h3>${heading}</h3><p><em>Law: ${escapeXml(item.law_text)}</em></p><p>${answer}</p>`);
  }
  if (overdue && clock.audience === "regulator" && !hasDelayItem) {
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
