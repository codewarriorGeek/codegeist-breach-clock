// Builds src/notice-contents.json from research/notice-contents.json (read from the official
// texts on 2026-12-03) and adds Arabic headings for the Saudi PDPL items.
// Run: node scripts/build-notice-contents.mjs
import { readFileSync, writeFileSync } from "node:fs";

const src = JSON.parse(readFileSync(new URL("../../../research/notice-contents.json", import.meta.url)));

// Our translation of the item headings. The law_text stays the official English translation;
// the Arabic text of the regulation governs.
const AR = {
  regulator: {
    breach_description: "وصف الحادثة وملابساتها",
    breach_date_time: "تاريخ الحادثة ووقتها",
    awareness_time: "وقت علم جهة التحكم بالحادثة",
    data_categories_and_types: "فئات البيانات وأنواع البيانات الشخصية",
    data_subject_count: "العدد الفعلي أو التقريبي لأصحاب البيانات المتأثرين",
    risks_and_impact: "المخاطر والأثر الفعلي أو المحتمل",
    mitigation_measures_taken: "الإجراءات المتخذة لمنع الأثر أو الحد منه",
    recurrence_prevention: "الإجراءات المستقبلية لمنع تكرار الحادثة",
    individuals_notified_statement: "بيان بإشعار أصحاب البيانات من عدمه",
    contact_point: "بيانات التواصل مع جهة التحكم أو مسؤول حماية البيانات",
    delay_justification: "مبررات التأخير، إن وجد",
  },
  individuals: {
    breach_description: "وصف الحادثة",
    potential_risks: "المخاطر المحتملة",
    measures_taken: "الإجراءات المتخذة",
    contact_point: "بيانات التواصل",
    recommendations_for_individual: "توصيات لصاحب البيانات",
  },
};

const out = {};
for (const [pack, audiences] of Object.entries(src)) {
  if (!audiences || typeof audiences !== "object") continue;
  out[pack] = {};
  for (const [aud, c] of Object.entries(audiences)) {
    if (!c || !Array.isArray(c.items)) continue;
    const items = c.items.map((it) => {
      const item = { key: it.key, label: it.label, law_text: it.law_text };
      if (pack === "sa-pdpl") {
        const ar = AR[aud]?.[it.key];
        if (!ar) throw new Error(`Missing Arabic heading for sa-pdpl ${aud} ${it.key}`);
        item.label_ar = ar;
      }
      return item;
    });
    out[pack][aud] = { article: c.article, source: c.source, verified: c.verified === true, items,
      notes: c.notes || "" };
    if (pack === "sa-pdpl") {
      out[pack][aud].notes = `${out[pack][aud].notes} Arabic headings are our translation; the Arabic text of the regulation governs.`.trim();
    }
  }
}
const text = JSON.stringify(out, null, 1) + "\n";
if (/[\u2013\u2014]/.test(text)) throw new Error("dash character in output");
writeFileSync(new URL("../src/notice-contents.json", import.meta.url), text);
console.log(Object.entries(out).map(([p, a]) => `${p}: ${Object.entries(a).map(([k, v]) => `${k} ${v.items.length}`).join(", ")}`).join("\n"));
