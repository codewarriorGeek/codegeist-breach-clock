import { describe, expect, it } from "vitest";
import fixtures from "../fixtures/validators.json" with { type: "json" };
import folded from "../fixtures/validators_folded.json" with { type: "json" };
import * as V from "../src/index.js";
import { golden, type Fixture } from "./golden.js";

// Inputs with non-ASCII digits follow the Forge digit policy (validators_folded.json, from
// gen_folded_validators.py) instead of Python's accept-any-Unicode-digit behaviour.
const FOREIGN_DIGIT = /(?![0-9])\p{Nd}/u;
const hasForeignDigit = (c: Fixture): boolean =>
  c.args.some((a) => typeof a === "string" && FOREIGN_DIGIT.test(a));
const cases = [
  ...(fixtures.cases as Fixture[]).filter((c) => !hasForeignDigit(c)),
  ...(folded.cases as Fixture[]),
];

describe("validators (golden, from validators.py)", () => {
  it("tables match", () => {
    expect({ ...V.IBAN_LENGTHS }).toStrictEqual(fixtures.constants.IBAN_LENGTHS);
    expect({ ...V.SA_MOI_KINDS }).toStrictEqual(fixtures.constants.SA_MOI_KINDS);
    expect({ ...V.PAN_HOLDER_TYPES }).toStrictEqual(fixtures.constants.PAN_HOLDER_TYPES);
  });
  golden(cases, "is_valid_saudi_id", V.isValidSaudiId);
  golden(cases, "saudi_id_kind", V.saudiIdKind);
  golden(cases, "saudi_moi_number_kind", V.saudiMoiNumberKind);
  golden(cases, "saudi_id_check_digit", V.saudiIdCheckDigit);
  golden(cases, "iban_country", V.ibanCountry);
  golden(cases, "is_valid_sa_iban", V.isValidSaIban);
  golden(cases, "iban_check_digits", V.ibanCheckDigits);
  golden(cases, "sa_iban_check_digits", V.saIbanCheckDigits);
  golden(cases, "is_valid_aadhaar", V.isValidAadhaar);
  golden(cases, "verhoeff_check_digit", V.verhoeffCheckDigit);
  golden(cases, "is_valid_nino", V.isValidNino);
  golden(cases, "is_valid_ssn", V.isValidSsn);
  golden(cases, "is_valid_emirates_id", V.isValidEmiratesId);
  golden(cases, "luhn_check_digit", V.luhnCheckDigit);
  golden(cases, "normalize_sa_mobile", V.normalizeSaMobile);
  golden(cases, "is_valid_pan", V.isValidPan);
  golden(cases, "pan_holder_type", V.panHolderType);
});

describe("foldArabicDigits", () => {
  it("folds Arabic-Indic and Extended Arabic-Indic digits only", () => {
    expect(V.foldArabicDigits("٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789 0123456789");
    expect(V.foldArabicDigits("1𝟎²")).toBe("1𝟎²");
  });
  it("closes the Unicode-digit gaps of the Python engine", () => {
    expect(V.isValidSsn("٩٠٠-12-3456")).toBe(false);
    expect(V.normalizeSaMobile("05٠١٢٣٤٥٦٧")).toBe("+966501234567");
    expect(V.isValidPan("ABCPE०००0F")).toBe(false);
    expect(V.isValidSaudiId("١٠٠٠٠٠٠٠٠٨")).toBe(true);
  });
});
