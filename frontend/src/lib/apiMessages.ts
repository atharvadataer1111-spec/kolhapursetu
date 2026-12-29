import type { Language } from "~/i18n/LanguageProvider";
import type { Translations } from "~/i18n/en";
import { localizeDigits } from "~/i18n/digits";
import { fill } from "~/features/representatives/recipients";
import { ApiError } from "./api";

/** A translated, user-facing message for an API failure (by its error code). */
export function errorMessage(e: unknown, t: Translations, lang: Language): string {
  if (!(e instanceof ApiError)) return t.apiErrors.unexpected;
  const messages = t.apiErrors as Record<string, string>;
  const template = messages[e.code] ?? (e.status >= 500 ? t.apiErrors.server_error : t.apiErrors.unexpected);
  const d = e.detail;
  const n = (v: unknown) => localizeDigits(String(v ?? ""), lang);
  return fill(template, {
    s: n(d.retry_after),
    n: n(d.attempts_left ?? d.recipient_ward ?? d.n),
    file: String(d.file ?? ""),
  }).replace(" ()", "");
}

/** Date and time in the citizen's language (Asia/Kolkata). */
export function formatDateTime(iso: string, lang: Language): string {
  return new Intl.DateTimeFormat(lang === "mr" ? "mr-IN" : "en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(iso));
}

export function formatDate(iso: string, lang: Language): string {
  return new Intl.DateTimeFormat(lang === "mr" ? "mr-IN" : "en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(iso));
}
