# Real breach-notification enforcement cases (validation set)

Data: `real-cases.json` (21 rows from 15 separate regulator decisions). Researched 3 to 4 December 2026.

- 20 of 21 rows are confirmed against the primary source (the regulator's own decision text). MisterTango is secondary-only.
- Outcomes: 14 late, 4 not notified, 3 on time (negative controls).
- Bank of Ireland (DPC 2022) has 7 rows. Each is a separate breach that the DPC ruled on separately in one decision.

## Table

| id | Regulator | Awareness (as stated) | Notified | Finding | Days stated |
|---|---|---|---|---|---|
| twitter-dpc-2020 | DPC IE | 3 Jan 2019 (ought to have known); actual 7 Jan | 8 Jan 2019 | late (about 2 days); processor delay | null |
| booking-ap-2020 | AP NL | 13 Jan 2019 (e-mail 10:18) | 7 Feb 2019 | 22 days late (deadline 16 Jan) | 22 (after deadline) |
| uber-ap-2018 | AP NL (Wbp, pre-GDPR) | 14 Nov 2016 | 21 Nov 2017 | 371 days after discovery | 371 (after awareness) |
| aireuropa-aepd-2021 | AEPD ES | 16 Oct 2018 (PRI 17 Oct) | 28 Nov 2018 | 41 days after it became known | 41 (after awareness) |
| boi ...bn-18-11-134 | DPC IE | 24 Oct 2018 | 9 Nov 2018 | late | 16 (after awareness) |
| boi ...bn-19-1-25 | DPC IE | 12 Dec 2018 | 4 Jan 2019 | late | 23 (after awareness) |
| boi ...bn-19-4-302 | DPC IE | 20 Dec 2018 | 12 Apr 2019 | late | 113 (after awareness) |
| boi ...bn-19-6-495 | DPC IE | 21 Jun 2019 | 27 Jun 2019 | late | 6 (after awareness) |
| boi ...bn-18-12-240 | DPC IE | 12 Dec 2018 | 14 Dec 2018 | **on time** (negative control) | null |
| boi ...bn-19-1-203 | DPC IE | 15 Jan 2019 | 18 Jan 2019 | **on time**, "appeared to be within" 72 h (boundary) | null |
| boi ...bn-19-3-416 | DPC IE | 22 Mar 2019 (stated) | 25 Mar 2019 | **late despite <72 h**: should have detected earlier | null |
| meta-tokens-dpc-2024 | DPC IE | Meta: after 20:00 IST 25 Sep 2018; MPIL: 18:00 IST 26 Sep | 05:07 IST 28 Sep 2018 | **on time** (57 h / 35 h); content of notice deficient | null |
| toyotabank-uodo-2024 | UODO PL | 31 Mar 2021 | 7 Sep 2022 | almost 1.5 years late | null |
| millennium-uodo-2021 | UODO PL | not published (Apr/May 2019) | not notified | failed to notify | null |
| aslroma3-garante-2024 | Garante IT | redacted (processor aware about 05:00 1 Aug 2021) | not notified | failed to notify; processor delay | null |
| dpplaw-ico-2025 | ICO UK | 4 Jun 2022 (about 11:30) | 17 Jul 2022 | 43 days after incident (deadline 7 Jun) | 43 (after awareness) |
| birthlink-ico-2025 | ICO UK | 15 Apr 2021 | 8 Sep 2023 | two years five months late | null |
| carnival-nydfs-2022 | NYDFS (23 NYCRR 500.17) | 22 May 2019 | 20 Apr 2020 | late (about 11 months) | null |
| presence-hhs-2017 | HHS OCR (HIPAA, 60 days) | 22 Oct 2013 | 31 Jan 2014 | 101 days after discovery (limit 60) | 101 (after awareness) |
| carrefour-cnil-2020 | CNIL FR | 1 Jul 2019 | not notified at the time (filed 19 Jul 2020) | failed to notify | null |
| mistertango-vdai-2019 | VDAI LT | not published | not notified | failed to notify (secondary-only) | null |

## How to use this set with the engine

1. **Stated days are counted in different ways.** Use `days_stated_basis`:
   - Booking's "22 days" is counted from the deadline (16 Jan to 7 Feb).
   - Air Europa, Uber, DPP, BOI and Presence give days elapsed since awareness.
   - The engine's "late by N days" equals stated days minus 3 for the 72 h regimes, and minus 60 for Presence.
2. **Constructive awareness is the main risk of a false "on time".** In three rows, using the controller's stated awareness date gives the wrong answer:
   - **Twitter:** actual awareness 7 Jan, so notifying on 8 Jan looks on time. The regulator used 3 Jan.
   - **BOI BN-19-3-416:** notified within 72 h of stated awareness, yet found late because detection took 301 days.
   - **Booking:** Booking's own form gives 10 Jan, and its privacy team decided on 6 Feb. The regulator used 13 Jan.

   Suggestion: the engine should record both the "actual awareness" and "should have known" dates, and warn when the gap between them is large.
3. **Some rows are boundary cases.**
   - **BOI BN-19-1-203:** awareness and notification are exactly 3 calendar days apart, with no hours given. The DPC said the notification "appeared to be within" 72 h. Score a borderline verdict as correct here.
   - **Air Europa:** the 41-day figure fits counting from 17 Oct to 27 Nov, not from 16 Oct to 28 Nov. Allow +/-2 days.
4. **Some rows use other regimes, so run them only with a configurable window.**
   - Uber falls under the old Dutch Wbp ("onverwijld", measured against 72 h).
   - Carnival falls under NYDFS 500.17 (72 h from the determination that an event occurred).
   - Presence falls under HIPAA (60 calendar days).
5. **Processor delay** was flagged in Twitter and ASL Roma 3. In both, the regulator held the controller responsible regardless.

## Caveats

- **Redactions:** Polish decisions redact day numbers. Italian decisions use "XX" for dates, and the AEPD masks some dates. Where the awareness date is not published, the field is null.
- **Bank names in UODO decisions:** UODO redacts them. Toyota Bank and Bank Millennium are identified by matching the fine amounts and dates to UODO and EDPB press items.
- **Meta 2024:** the decision PDF is a scanned image. Pages 19 to 21 were read by OCR, so the quote may differ slightly from the original.
- **Carrefour:** the text was read from Dalloz's full reproduction of deliberation SAN-2020-008, because Legifrance blocks automated access.
- **MisterTango:** only secondary sources were available. VDAI and EDPB pages were blocked, and the incident dates come from secondary sources.
- **Fines for several infringements:** most fines cover more than one article. Air Europa is the only case with a fine for Art. 33 alone (EUR 100,000). Meta has separate figures for Art. 33(3) and 33(5).
- **Not found:**
  - No published enforcement decision on late or missing breach notification from Saudi SDAIA (PDPL), the UAE, India (DPDP breach rules not yet in force) or Singapore PDPC. The PDPC decisions checked concern the protection obligation, not s.26D timing.
  - The Saudi, UAE and Indian rules therefore have no real-world validation cases yet.
- **Garante late-notification (as opposed to non-notification) decisions:** the Garante's docweb is hard to search, and none was confirmed. This is worth a further pass.
- **More UODO decisions are available:** about 30 Polish decisions citing Art. 33(1) are reachable at `orzeczenia.uodo.gov.pl` (URN pattern `uodo:YYYY:dkn_5131_N`). They are not included because their day-level dates are redacted.
