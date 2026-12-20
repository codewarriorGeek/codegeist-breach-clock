"""Generate golden fixtures for the TypeScript engine from the real Amanah Python code.

Run from anywhere (the Amanah source tree is only read, never modified):

    PYTHONPATH=$AMANAH_DIR/scanner python3 fixtures/gen_fixtures.py

Optional: put the `hijridate` package (the Umm al-Qura library used by Amanah's
log_sampler) on PYTHONPATH as well to also generate Hijri fixtures and the Hijri and
Gregorian labels in the clock fixtures. Without it those fixtures are skipped.

Every fixture is {"fn": name, "args": [...], "out": value} or {..., "error": ExcName}.
"""

from __future__ import annotations

import itertools
import json
import os
import random
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

AMANAH = Path(os.environ["AMANAH_DIR"])  # a checkout of the Amanah project
if str(AMANAH / "scanner") not in sys.path:
    sys.path.insert(0, str(AMANAH / "scanner"))
if str(AMANAH / "scripts") not in sys.path:
    sys.path.insert(0, str(AMANAH / "scripts"))

from amanah_scan import config as amanah_config  # noqa: E402
from amanah_scan import jurisdiction as J  # noqa: E402
from amanah_scan import regions as R  # noqa: E402
from amanah_scan import validators as V  # noqa: E402
from amanah_scan.jurisdictions import (load_packs, pack_by_id, packs_for_identifier,  # noqa: E402
                                       packs_for_sensitive)

OUT = Path(__file__).resolve().parent
SEED = 20261106


def call(fn, *args):
    try:
        out = fn(*args)
    except Exception as exc:  # noqa: BLE001 - the error type is the fixture
        return {"error": type(exc).__name__}
    if isinstance(out, (set, frozenset)):
        out = sorted(out)
    return {"out": out}


def case(name, fn, *args, encode=None):
    result = call(fn, *args)
    if encode and "out" in result:
        result["out"] = encode(result["out"])
    return {"fn": name, "args": list(args), **result}


def dump(name, data):
    path = OUT / f"{name}.json"
    path.write_text(json.dumps(data, ensure_ascii=False, indent=None, sort_keys=True, separators=(",", ":")) + "\n",
                    encoding="utf-8")
    print(f"{path.name}: {len(data) if isinstance(data, list) else 'object'}")


# --- regions -----------------------------------------------------------------------------------

def region_inputs() -> list[str]:
    table = json.loads((AMANAH / "scanner/amanah_scan/regions.json").read_text())
    names = [n for p in ("gcp", "aws", "azure") for n in table[p]]
    names += list(table["gcp_multi"])
    extra = ["europe-west3-a", "europe-west3-c", "us-east-1a", "us-east-1f", "me-central-1b",
             "ap-southeast-4c", "us-central1-f", "us-central1-g", "US-EAST-1", " me-central2 ",
             "\tmecentral2\n", "local", "LOCAL", " Local ", "riyadh", "Riyadh", "KSA", "abu dhabi",
             "abu_dhabi", "abu-dhabi", "sao paulo", "São Paulo", "frankfurt", "", " ", "unknown",
             "mars-north1", "constructor", "__proto__", "toString", "hasOwnProperty", "valueOf",
             "eu", "EU", "us", "asia", "nam4", "eur4", "europe-west3-", "us-east-1-a",
             "gov-east-1", "usgovvirginia", "chinanorth", "ﬁ", "ı", " me-central2 ",
             " riyadh", "\x1cme-central2\x1f", "﻿me-central2", "\x85riyadh",
             "europe-west١-a", "us-east-١a", "doha", "bahrain", "mumbai", "london",
             "ap-south-1", "uaenorth", "uaecentral", "qatarcentral", "israelcentral",
             "europe-west12-b", "northamerica-northeast1-a"]
    return names + extra


def regions_fixtures():
    out = []
    for r in region_inputs():
        out.append(case("lookup", R.lookup, r))
        out.append(case("region_country", R.region_country, r))
        out.append(case("is_known_region", R.is_known_region, r))
        out.append(case("describe", R.describe, r))
    codes = sorted(set(R.COUNTRY_NAMES) | {"XX", "", "constructor", "__proto__", "us"})
    for c in codes:
        out.append(case("country_name", R.country_name, c))
        out.append(case("expand", R.expand, c))
    country_sets = [[], ["SA"], ["DE"], ["SA", "AE"], sorted(R.EU_MEMBERS), sorted(R.EEA_MEMBERS),
                    ["GB", "US"], ["IN"], ["US-CA"], ["EU"], ["QA", "BH", "IL"], ["ZZ"],
                    ["constructor"]]
    for cs, prov in itertools.product(country_sets, [None, "gcp", "aws", "azure", "oracle"]):
        out.append({"fn": "regions_in", "args": [cs, prov], **call(R.regions_in, set(cs), prov)})
    consts = {"UNKNOWN": R.UNKNOWN, "LOCAL": R.LOCAL, "EU_MEMBERS": sorted(R.EU_MEMBERS),
              "EEA_MEMBERS": sorted(R.EEA_MEMBERS), "COUNTRY_NAMES": R.COUNTRY_NAMES}
    return {"cases": out, "constants": consts}


# --- packs and jurisdiction --------------------------------------------------------------------

CODES = ["SA", "AE", "DE", "FR", "IE", "NL", "GB", "IN", "US", "US-CA", "US-NY", "EU", "CH",
         "JP", "CN", "BR", "QA", "BH", "NO", "IS", "LI", "CA", "KR", "IL", "SG", "AU", "RU",
         "UNKNOWN", "LOCAL", "XX", "", "constructor"]

REGIONS = ["me-central2", "me-central1", "europe-west3", "europe-west2", "europe-west4",
           "europe-west6", "us-east-1", "us-west-1", "us-central1", "asia-south1", "ap-south-1",
           "uaenorth", "me-central-1", "eu-central-1", "eu-west-2", "eu", "us", "asia",
           "northamerica-northeast1", "asia-northeast1", "local", "riyadh", "dubai", "mars-1",
           "il-central-1", "me-south-1", "europe-west3-a", "us-east-1a"]


def packs_fixtures():
    out = []
    packs = load_packs()
    out.append({"fn": "load_packs_ids", "args": [], "out": [p["id"] for p in packs]})
    for kind in ["national_id", "iqama", "in_aadhaar", "uk_nino", "us_ssn", "ae_emirates_id",
                 "in_pan", "sa_iban", "sa_mobile", "email", "nope"]:
        out.append({"fn": "packs_for_identifier", "args": [kind, None],
                    "out": [p["id"] for p in packs_for_identifier(kind)]})
    for country in ["SA", "DE", "FR", "NO", "IS", "GB", "AE", "IN", "CH", "US", "US-CA", "XX"]:
        out.append({"fn": "packs_for_identifier", "args": ["iban", country],
                    "out": [p["id"] for p in packs_for_identifier("iban", country)]})
    cats = sorted({c for p in packs for c in (p.get("sensitive_data") or {}).get(
        "scanner_categories", [])}) + ["nope"]
    for cat in cats:
        out.append({"fn": "packs_for_sensitive", "args": [cat],
                    "out": [p["id"] for p in packs_for_sensitive(cat, packs)]})
    for pid in [p["id"] for p in packs] + ["nope"]:
        result = call(pack_by_id, pid)
        if "out" in result:
            result["out"] = result["out"]["id"]
        out.append({"fn": "pack_by_id", "args": [pid], **result})
    return out


def jurisdiction_fixtures():
    rng = random.Random(SEED)
    packs = load_packs()
    out = []
    for pack in packs:
        for code in CODES:
            out.append(case("in_territory", J.in_territory, code, pack) | {"args": [code, pack["id"]]})
            out.append(case("assess", J.assess, code, pack) | {"args": [code, pack["id"]]})
            out.append(case("_market_matches", J._market_matches, code, pack)
                       | {"args": [code, pack["id"]]})
        for today in ["2024-01-01", "2025-11-12", "2025-11-13", "2026-11-06", "2026-11-13",
                      "2027-05-13", "2027-05-14", "2030-01-01"]:
            out.append({"fn": "in_force_status", "args": [pack["id"], today],
                        **call(J.in_force_status, pack, date.fromisoformat(today))})
    for statuses in [[], ["allowed"], ["unknown", "allowed"], ["needs-mechanism", "unknown"],
                     ["restricted", "allowed", "unknown"], ["needs-mechanism"], ["bogus"]]:
        out.append(case("worst", J.worst, statuses))

    # remediation, called directly
    dests = [_dest(rng, r) for r in REGIONS] + [
        {"file": "app/x.py", "line": 3, "kind": "llm", "url": "https://foo.googleapis.com/v1",
         "region": "", "country": "UNKNOWN", "personal_data": True, "pseudonymised": False,
         "test_file": False},
        {"file": "app/y.py", "line": 9, "kind": "storage", "url": "https://s3.amazonaws.com/b",
         "region": "nowhere", "country": "UNKNOWN", "personal_data": False,
         "pseudonymised": False, "test_file": False},
        {"file": "app/z.py", "line": 1, "kind": "llm", "url": "https://x.openai.azure.com/",
         "region": "", "country": "UNKNOWN", "personal_data": True, "pseudonymised": True,
         "test_file": False}]
    pack_sets = [[], ["sa-pdpl"], ["eu-gdpr"], ["sa-pdpl", "eu-gdpr"], ["sa-pdpl", "ae-pdpl"],
                 ["uk-gdpr", "eu-gdpr"], ["in-dpdp"], ["us-ca-ccpa", "sa-pdpl", "eu-gdpr"]]
    for dest in dests:
        for ids in pack_sets:
            for home in [[], ["SA"], ["DE"], ["US"], ["SA", "DE"]]:
                blocking = [pack_by_id(i) for i in ids]
                out.append({"fn": "remediation", "args": [dest, ids, home],
                            **call(J.remediation, dest, blocking, home)})

    # resolve: hand-picked scenarios, then a seeded random matrix
    scenarios = [
        ({}, [], [], None),
        ({"markets": ["SA", "AE", "DE"], "controller_country": "SA"},
         [_dep("eu-central-1")], [_dest(rng, "us-east-1", pd=True)], "amanah.yml"),
        ({"markets": ["SA"], "controller_country": "SA"}, [_dep("me-central2")],
         [_dest(rng, "us-east-1", pd=True)], None),
        ({"markets": ["SA"], "controller_country": "SA"}, [_dep("europe-west3")],
         [_dest(rng, "us-east-1", pd=True)], None),
        ({"markets": ["US"]}, [], [], None),
        ({"markets": ["IN"], "deploy_regions": ["asia-south1"]}, [], [_dest(rng, "me-central2")],
         "conf/amanah.yml"),
        ({"markets": ["GB"], "controller_country": "GB"}, [_dep("europe-west2")],
         [_dest(rng, "eu"), _dest(rng, "us"), _dest(rng, "local")], None),
        ({"markets": ["EU"]}, [_dep("eu")], [_dest(rng, "riyadh", pd=True)], None),
        ({"markets": ["AE"], "controller_country": "AE"}, [_dep("uaenorth")],
         [_dest(rng, "mars-1", pd=True)], None),
        ({}, [_dep("europe-west3", plan=True)], [_dest(rng, "europe-west3", pd=True)], None),
        ({"markets": ["DE"]}, [_dep("us-east-1", plan="noplan")], [], None),
        ({}, [], [_dest(rng, "europe-west3", pd=True), _dest(rng, "me-central2", pd=True)], None),
        ({"markets": ["US-CA"]}, [_dep("us-west-1")], [_dest(rng, "asia-northeast1", pd=True)],
         None),
    ]
    for today in ["2026-11-06", "2027-05-14"]:
        for cfg, deps, dests_, src in scenarios:
            out.append(_resolve_case(cfg, deps, dests_, src, today))
    markets_pool = ["SA", "AE", "DE", "FR", "GB", "IN", "US", "US-CA", "EU", "CH", "JP", "QA",
                    "NO", "BR", "CN"]
    for _ in range(320):
        cfg = {}
        if rng.random() < 0.85:
            cfg["markets"] = rng.sample(markets_pool, rng.randint(0, 4))
        if rng.random() < 0.6:
            cfg["controller_country"] = rng.choice(markets_pool + ["XX"])
        if rng.random() < 0.3:
            cfg["deploy_regions"] = rng.sample(REGIONS, rng.randint(1, 2))
        deps = [_dep(r, plan=rng.random() < 0.3) for r in rng.sample(REGIONS, rng.randint(0, 3))]
        dests_ = [_dest(rng, r) for r in rng.choices(REGIONS, k=rng.randint(0, 4))]
        today = rng.choice(["2026-11-06", "2027-05-13", "2027-05-14", "2025-06-01"])
        src = rng.choice([None, "amanah.yml", "svc/amanah.yml"])
        out.append(_resolve_case(cfg, deps, dests_, src, today))

    # config normalisation (amanah.yml values as given by an admin page)
    for cfg in [{}, {"markets": ["sa", "Ae"], "controller_country": "sa"},
                {"markets": ["us-ca"], "deploy_regions": ["ME-CENTRAL2"], "x": 1},
                {"markets": ["Saudi"]}, {"controller_country": "ksa"},
                {"controller_country": ""}, {"markets": ["US-CA1"]}, {"markets": ["GB-ABCD"]},
                {"markets": ["ﬁ"]}, {"controller_country": None, "markets": []}]:
        out.append(case("normalise", amanah_config.normalise, cfg))
    return out


def _dep(region, plan=False):
    evidence = ({"plan": "tofu", "address": "google_cloud_run_v2_service.api"} if plan
                else {"file": "infra/main.tf", "line": 12})
    if plan == "noplan":
        evidence = {"address": "x"}
    return {"region": region, "country": R.region_country(region), "evidence": evidence}


def _dest(rng, region, pd=None):
    kind = rng.choice(["llm", "storage", "analytics", "webhook"])
    url = rng.choice(["https://api.example.com/v1", f"https://{region}-aiplatform.googleapis.com",
                      "https://s3.amazonaws.com/x", "https://foo.openai.azure.com", ""])
    country = R.region_country(region)
    return {"file": rng.choice(["app/llm.py", "src/upload.ts", "tests/test_x.py"]),
            "line": rng.randint(1, 400), "kind": kind, "url": url, "region": region,
            "country": country,
            "personal_data": rng.random() < 0.7 if pd is None else pd,
            "pseudonymised": rng.random() < 0.2,
            "test_file": rng.random() < 0.1}


def _resolve_case(cfg, deps, dests, src, today):
    dests_in = json.loads(json.dumps(dests))
    mutated = json.loads(json.dumps(dests))
    result = call(J.resolve, cfg, deps, mutated, src, None, date.fromisoformat(today))
    if "out" in result:
        result["summary"] = J.summary_line(result["out"])
        result["destinations_after"] = mutated
    return {"fn": "resolve", "args": [cfg, deps, dests_in, src, today], **result}


# --- validators --------------------------------------------------------------------------------

def _mutate(rng, s):
    i = rng.randrange(len(s))
    d = str((int(s[i]) + rng.randint(1, 9)) % 10) if s[i].isdigit() else "7"
    return s[:i] + d + s[i + 1:]


def validators_fixtures():
    rng = random.Random(SEED + 1)
    out = []
    to_arabic = str.maketrans("0123456789", "٠١٢٣٤٥٦٧٨٩")
    to_math = str.maketrans("0123456789", "".join(chr(0x1D7CE + i) for i in range(10)))

    saudi = []
    for _ in range(60):
        nine = rng.choice("12") + "".join(rng.choice("0123456789") for _ in range(8))
        saudi.append(nine + str(V.saudi_id_check_digit(nine)))
    moi = []
    for lead in "1234567890":
        for _ in range(6):
            nine = lead + "".join(rng.choice("0123456789") for _ in range(8))
            moi.append(nine + str((10 - V._saudi_id_sum(nine) % 10) % 10))
    ids = saudi + moi + [_mutate(rng, s) for s in saudi[:30]] + [
        "", "1", "123456789", "12345678901", "1000000008", "2000000006", "3000000004",
        "1 000000008", "1000000008 ", " 1000000008", "100000000a", "1" + "000000008".translate(to_arabic),
        "1000000008".translate(to_arabic), "1" + "000000008".translate(to_math), "١٠٠٠٠٠٠٠٠٨",
        "constructor"]
    for s in ids:
        out.append(case("is_valid_saudi_id", V.is_valid_saudi_id, s))
        out.append(case("saudi_id_kind", V.saudi_id_kind, s))
        out.append(case("saudi_moi_number_kind", V.saudi_moi_number_kind, s))
    for s in [x[:9] for x in ids] + ["12345678", "1234567890", "12345678a", "123456789",
                                       "١٢٣٤٥٦٧٨٩", "²23456789", "1234 5678", ""]:
        out.append(case("saudi_id_check_digit", V.saudi_id_check_digit, s))

    ibans = []
    for country, length in sorted(V.IBAN_LENGTHS.items()):
        for _ in range(2):
            bban = "".join(rng.choice("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ" if rng.random() < 0.3
                                      else "0123456789") for _ in range(length - 4))
            ibans.append(country + V.iban_check_digits(country, bban) + bban)
    sa_ibans = [i for i in ibans if i.startswith("SA")]
    for _ in range(10):
        bban = "".join(rng.choice("0123456789") for _ in range(20))
        sa_ibans.append("SA" + V.sa_iban_check_digits(bban) + bban)
    spaced = [" ".join(i[k:k + 4] for k in range(0, len(i), 4)) for i in ibans[:20] + sa_ibans]
    iban_inputs = (ibans + sa_ibans + spaced + [i.lower() for i in ibans[:15]]
                   + [_mutate(rng, i) for i in ibans[:40]] + [i[:-1] for i in ibans[:10]]
                   + [i + "0" for i in ibans[:10]]
                   + ["", "SA", "SA00", "XX82WEST12345698765432", "GB82WEST12345698765432",
                      "GB82 WEST 1234 5698 7654 32", "gb82west12345698765432",
                      "GB82WEST1234569876543", "GB82-WEST-1234-5698-7654-32",
                      "GB٨٢WEST12345698765432", "SA0380000000608010167519",
                      "SA03 8000 0000 6080 1016 7519", "SA0380000000608010167518",
                      "SA4420000001234567891234", "DE89370400440532013000",
                      "GB82WEST12345698765432\t", "GB82WEST12345698765432 ",
                      "ßA0380000000608010167519", "constructor"])
    for s in iban_inputs:
        out.append(case("iban_country", V.iban_country, s))
        out.append(case("is_valid_sa_iban", V.is_valid_sa_iban, s))
    for country, bban in [("GB", "WEST12345698765432"), ("sa", "80000000608010167519"),
                          ("DE", "370400440532013000"), ("XX", "1"), ("GB", "WEST-1"),
                          ("GB", "wést"), ("SA", "٨0000000608010167519"), ("", "")]:
        out.append(case("iban_check_digits", V.iban_check_digits, country, bban))
    for bban in ["80000000608010167519", "8000000060801016751", "8000000060801016751a",
                 "8000000060801016751!", "ABCDEFGHIJKLMNOPQRST", "٨0000000608010167519"]:
        out.append(case("sa_iban_check_digits", V.sa_iban_check_digits, bban))

    aadhaar = []
    for _ in range(50):
        eleven = rng.choice("23456789") + "".join(rng.choice("0123456789") for _ in range(10))
        aadhaar.append(eleven + str(V.verhoeff_check_digit(eleven)))
    a_inputs = (aadhaar + [_mutate(rng, a) for a in aadhaar[:30]]
                + [f"{a[:4]} {a[4:8]} {a[8:]}" for a in aadhaar[:10]]
                + [f"{a[:4]}-{a[4:8]}-{a[8:]}" for a in aadhaar[:5]]
                + ["1" + a[1:] for a in aadhaar[:5]] + ["0" + a[1:] for a in aadhaar[:5]]
                + [a.translate(to_arabic) for a in aadhaar[:5]]
                + [a[:4] + " " + a[4:] for a in aadhaar[:3]]
                + [a[:4] + "\x1c" + a[4:] for a in aadhaar[:3]]
                + [a[:4] + "﻿" + a[4:] for a in aadhaar[:3]]
                + ["", "234123412346", "999999990019", "2341 2341 2346", "23412341234"])
    for s in a_inputs:
        out.append(case("is_valid_aadhaar", V.is_valid_aadhaar, s))
    for s in [a[:11] for a in aadhaar[:20]] + ["", "0", "12345", "١٢٣", "12a", "236"]:
        out.append(case("verhoeff_check_digit", V.verhoeff_check_digit, s))

    nino = ["AB123456C", "ab 12 34 56 c", "QQ123456C", "BG123456A", "GB123456A", "ZZ123456A",
            "AA123456D", "AA123456E", "DA123456A", "AD123456A", "AO123456A", "OA123456A",
            "AB12345C", "AB1234567C", "AB123456", "TW123456A", "NT123456A", "KN123456A",
            "AB١٢٣٤٥٦C", "AB\t123456C", "AB\x1c123456C", "AB﻿123456C", "ﬁ123456A",
            "AB 123456 C\n", "", "ce123456b", "JK000000A", "PR999999D", "ıA123456A"]
    letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    for _ in range(80):
        nino.append(rng.choice(letters) + rng.choice(letters)
                    + "".join(rng.choice("0123456789") for _ in range(6)) + rng.choice("ABCDEF"))
    for s in nino:
        out.append(case("is_valid_nino", V.is_valid_nino, s))

    ssn = ["123-45-6789", "123 45 6789", "123456789", "123-456789", "123-45 6789",
           "000-12-3456", "666-12-3456", "900-12-3456", "999-12-3456", "123-00-4567",
           "123-45-0000", " 123-45-6789 ", "\t123-45-6789\n", "١٢٣-٤٥-٦٧٨٩", "٩٠٠-12-3456",
           "12-345-6789", "1234-56-789", "", "abc-de-fghi", "123-45-6789\x1c", "123--45-6789",
           "078-05-1120", "219-09-9999", "﻿123-45-6789", "123 45 6789"]
    for _ in range(40):
        ssn.append(f"{rng.randint(0, 999):03d}-{rng.randint(0, 99):02d}-{rng.randint(0, 9999):04d}")
    for s in ssn:
        out.append(case("is_valid_ssn", V.is_valid_ssn, s))

    eid = []
    for _ in range(40):
        fourteen = "784" + rng.choice(["19", "20"]) + "".join(rng.choice("0123456789") for _ in range(9))
        eid.append(fourteen + str(V.luhn_check_digit(fourteen)))
    e_inputs = (eid + [_mutate(rng, e) for e in eid[:25]]
                + [f"{e[:3]}-{e[3:7]}-{e[7:14]}-{e[14]}" for e in eid[:10]]
                + [e.replace("784", "785", 1) for e in eid[:5]]
                + [e[:3] + "18" + e[5:] for e in eid[:5]]
                + [e.translate(to_arabic) for e in eid[:3]]
                + [e[:14] + e[14].translate(to_math) for e in eid[:3]]
                + ["", "784", "784-1990-1234567-1", "78419901234567"])
    for s in e_inputs:
        out.append(case("is_valid_emirates_id", V.is_valid_emirates_id, s))
    for s in [e[:14] for e in eid[:10]] + ["", "7", "79927398713"[:-1], "١٢", "1a"]:
        out.append(case("luhn_check_digit", V.luhn_check_digit, s))

    mobiles = ["0501234567", "+966501234567", "00966501234567", "966501234567", "050 123 4567",
               "050-123-4567", "+966 50 123 4567", "0401234567", "05012345678", "050123456",
               "٠٥٠١٢٣٤٥٦٧", "05٠١٢٣٤٥٦٧", "\t0501234567\n", "05\x1c01234567", "", "+9660501234567"]
    for s in mobiles:
        out.append(case("normalize_sa_mobile", V.normalize_sa_mobile, s))

    pans = ["ABCPE1234F", "abcpe1234f", " ABCPE1234F ", "AAAAA9999A", "AAAAA9999B",
            "AAAAA1111A", "BBBBB2222B", "ABCDE1234F", "ABCPE0000F", "ABCPE0001F", "ABCP1234F",
            "ABCPE12345", "ABCPE١٢٣٤F", "ABCQE1234F", "ABCTE1234F", "ABCFE1234F", "ABCGE1234F",
            "ABCHE1234F", "ABCJE1234F", "ABCLE1234F", "ABCAE1234F", "ABCBE1234F", "ABCCE1234F",
            "", "ﬁBCPE1234F", "ABCPE1234ß", "\x1cABCPE1234F", "﻿ABCPE1234F",
            "ZZZPZ1111Z", "ZZZPZ1112Z"]
    for s in pans:
        out.append(case("is_valid_pan", V.is_valid_pan, s))
        out.append(case("pan_holder_type", V.pan_holder_type, s))
    consts = {"IBAN_LENGTHS": V.IBAN_LENGTHS, "SA_MOI_KINDS": V.SA_MOI_KINDS,
              "PAN_HOLDER_TYPES": V.PAN_HOLDER_TYPES}
    return {"cases": out, "constants": consts}


# --- clocks (log_sampler.clocks, the Python reference for breach clocks) ------------------------

def clocks_fixtures():
    import log_sampler as LS
    detected = ["2026-11-06T03:10:00Z", "2026-12-31T23:59:59Z", "2027-02-26T00:00:00Z",
                "2024-02-28T12:00:00Z", "2026-03-06T12:00:00Z", "2026-10-23T22:30:00Z",
                "2027-05-12T00:00:00Z", "2026-11-06T03:10:00.987654Z"]
    out = []
    for pack in load_packs():
        for when in detected:
            for today in ["2026-11-06", "2027-05-14"]:
                dt = datetime.fromisoformat(when.replace("Z", "+00:00"))
                out.append({"fn": "clocks", "args": [pack["id"], when, today],
                            "out": LS.clocks(pack, dt, date.fromisoformat(today))})
    return {"hijri": LS.Gregorian is not None, "cases": out}


def hijri_fixtures():
    try:
        from hijridate import Gregorian
    except ImportError:
        return None
    out = []
    days = set()
    start, end = date(1995, 1, 1), date(2040, 12, 31)
    d = start
    while d <= end:
        days.add(d)
        d += timedelta(days=1)
    d = date(1924, 8, 1)
    while d <= date(2077, 11, 16):
        days.add(d)
        d += timedelta(days=13)
    for day in sorted(days):
        h = Gregorian(day.year, day.month, day.day).to_hijri()
        out.append([day.isoformat(), h.isoformat()])
    names = {"en": [Gregorian(2025, 6, 26).to_hijri().__class__(1447, m, 1).month_name()
                    for m in range(1, 13)],
             "ar": [Gregorian(2025, 6, 26).to_hijri().__class__(1447, m, 1).month_name("ar")
                    for m in range(1, 13)]}
    return {"days": out, "month_names": names}


def main():
    dump("regions", regions_fixtures())
    dump("packs", packs_fixtures())
    dump("jurisdiction", jurisdiction_fixtures())
    dump("validators", validators_fixtures())
    dump("clocks", clocks_fixtures())
    hijri = hijri_fixtures()
    if hijri is None:
        print("hijridate not installed: hijri.json not regenerated")
    else:
        dump("hijri", hijri)


if __name__ == "__main__":
    main()
