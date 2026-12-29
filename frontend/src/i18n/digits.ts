import type { Language } from "./LanguageProvider";

const DEVANAGARI_DIGITS = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];

/** Show numbers (phone numbers, dates) with Devanagari numerals when Marathi is selected. */
export function localizeDigits(value: string, lang: Language): string {
  if (lang !== "mr") return value;
  return value.replace(/[0-9]/g, (d) => DEVANAGARI_DIGITS[Number(d)]);
}
