import type { Language } from "~/i18n/LanguageProvider";
import type { Translations } from "~/i18n/en";
import { localizeDigits } from "~/i18n/digits";

const CRORE = 10_000_000;
const LAKH = 100_000;

function numberFormat(digits: number) {
  // en-IN groups digits the Indian way (12,34,56,789); the Marathi view uses Devanagari numerals.
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** Exact rupee amount, e.g. ₹1,33,47,65,452 (paise shown only when present). */
export function rupeesFull(value: string | number, lang: Language): string {
  const n = typeof value === "string" ? Number(value) : value;
  return localizeDigits(`₹${numberFormat(2).format(n)}`, lang);
}

/** Compact amount in the Indian system, e.g. ₹1,334.77 crore or ₹45.5 lakh. */
export function rupeesShort(value: string | number, lang: Language, t: Translations): string {
  const n = typeof value === "string" ? Number(value) : value;
  const abs = Math.abs(n);
  let text: string;
  if (abs >= CRORE) text = `₹${numberFormat(2).format(n / CRORE)} ${t.funds.units.crore}`;
  else if (abs >= LAKH) text = `₹${numberFormat(2).format(n / LAKH)} ${t.funds.units.lakh}`;
  else text = `₹${numberFormat(0).format(n)}`;
  return localizeDigits(text, lang);
}

export function num(value: number | string, lang: Language): string {
  return localizeDigits(typeof value === "number" ? new Intl.NumberFormat("en-IN").format(value) : value, lang);
}

/** Calendar date (YYYY-MM-DD from the API) in the reader's language, without timezone shifts. */
export function day(iso: string | null, lang: Language): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat(lang === "mr" ? "mr-IN" : "en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function fyLabel(code: string, lang: Language): string {
  return localizeDigits(code, lang);
}
