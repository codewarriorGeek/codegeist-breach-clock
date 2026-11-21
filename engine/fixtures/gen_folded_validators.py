"""Expected outputs for the Forge digit policy (validators fold Arabic-Indic digits to ASCII
and reject other scripts), computed with the Python validators on the transformed input.

For every validators.json case whose arguments contain a non-ASCII digit:
- Arabic-Indic and Extended Arabic-Indic digits are replaced with ASCII 0-9;
- digits from any other script are replaced with "X", a non-digit, so Python's own
  rejection path gives the expected output.
Run: PYTHONPATH=$AMANAH_DIR/scanner python3 -B fixtures/gen_folded_validators.py
"""
import json
import pathlib

from amanah_scan import validators

HERE = pathlib.Path(__file__).parent
FUNCS = {
    "is_valid_saudi_id": validators.is_valid_saudi_id,
    "saudi_id_kind": validators.saudi_id_kind,
    "saudi_moi_number_kind": validators.saudi_moi_number_kind,
    "saudi_id_check_digit": validators.saudi_id_check_digit,
    "iban_country": validators.iban_country,
    "is_valid_sa_iban": validators.is_valid_sa_iban,
    "iban_check_digits": validators.iban_check_digits,
    "sa_iban_check_digits": validators.sa_iban_check_digits,
    "is_valid_aadhaar": validators.is_valid_aadhaar,
    "verhoeff_check_digit": validators.verhoeff_check_digit,
    "is_valid_nino": validators.is_valid_nino,
    "is_valid_ssn": validators.is_valid_ssn,
    "is_valid_emirates_id": validators.is_valid_emirates_id,
    "luhn_check_digit": validators.luhn_check_digit,
    "normalize_sa_mobile": validators.normalize_sa_mobile,
    "is_valid_pan": validators.is_valid_pan,
    "pan_holder_type": validators.pan_holder_type,
}


def transform(text):
    out = []
    for ch in text:
        if "٠" <= ch <= "٩" or "۰" <= ch <= "۹":
            out.append(str(ord(ch) & 0x0F))
        elif ch.isdigit() and not ch.isascii():
            out.append("X")
        else:
            out.append(ch)
    return "".join(out)


def has_foreign_digit(args):
    return any(isinstance(a, str) and any(c.isdigit() and not c.isascii() for c in a) for a in args)


cases = json.loads((HERE / "validators.json").read_text())["cases"]
out = []
for case in cases:
    if not has_foreign_digit(case["args"]):
        continue
    args = [transform(a) if isinstance(a, str) else a for a in case["args"]]
    entry = {"fn": case["fn"], "args": case["args"], "transformed_args": args}
    try:
        entry["out"] = FUNCS[case["fn"]](*args)
    except Exception as exc:  # noqa: BLE001 - record the error type like gen_fixtures.py
        entry["error"] = type(exc).__name__
    out.append(entry)
(HERE / "validators_folded.json").write_text(json.dumps({"cases": out}, ensure_ascii=False, indent=1))
print(len(out), "cases")
