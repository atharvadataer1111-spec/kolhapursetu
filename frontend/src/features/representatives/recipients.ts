import type { Language } from "~/i18n/LanguageProvider";
import type { Translations } from "~/i18n/en";
import { localizeDigits } from "~/i18n/digits";
import {
  LEADERSHIP,
  WARD_MEMBERS,
  getLeader,
  getWardMember,
  leaderRoleOf,
  type LeaderRole,
} from "~/data/representatives";

/**
 * A complaint recipient, resolved from a stable id:
 *   "mayor" | "deputyMayor" | "commissioner" | ward member id (e.g. "w10-d") | "general".
 * Profile buttons pass only the id; name, designation and ward always come from the
 * verified data in ~/data/representatives, never from the URL.
 */
export type Recipient =
  | { kind: "general"; id: "general" }
  | { kind: "leader"; id: LeaderRole; role: LeaderRole; nameEn: string; nameMr: string; photo: string; ward?: number }
  | { kind: "ward"; id: string; nameEn: string; nameMr: string; photo: string; ward: number; seat: string; seatMr: string; role?: LeaderRole };

export const GENERAL_RECIPIENT: Recipient = { kind: "general", id: "general" };

export function resolveRecipient(id: string | null | undefined): Recipient | null {
  if (!id) return null;
  if (id === "general") return GENERAL_RECIPIENT;
  const leader = getLeader(id);
  if (leader) {
    const ward = leader.wardMemberId ? getWardMember(leader.wardMemberId)?.ward : undefined;
    return { kind: "leader", id: leader.id, role: leader.role, nameEn: leader.nameEn, nameMr: leader.nameMr, photo: leader.photo, ward };
  }
  const m = getWardMember(id);
  if (m) {
    return { kind: "ward", id: m.id, nameEn: m.nameEn, nameMr: m.nameMr, photo: m.photo, ward: m.ward, seat: m.seat, seatMr: m.seatMr, role: leaderRoleOf(m.id) };
  }
  return null;
}

/** Link from a profile's "File a Complaint" button to the existing complaint route. */
export function complaintHref(id: string): string {
  return `/grievances?to=${encodeURIComponent(id)}`;
}

/** Replace {key} placeholders in a translation string. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export function wardLabel(t: Translations, lang: Language, ward: number): string {
  return fill(t.representatives.wardName, { n: localizeDigits(String(ward), lang) });
}

export function seatLabel(t: Translations, lang: Language, seat: string, seatMr: string): string {
  return fill(t.representatives.seat, { seat: lang === "mr" ? seatMr : seat });
}

export function recipientName(r: Recipient, t: Translations, lang: Language): string {
  if (r.kind === "general") return t.complaint.recipientGeneral;
  return lang === "mr" ? r.nameMr : r.nameEn;
}

/** Official designation line, e.g. "Mayor, Kolhapur Municipal Corporation" or "Corporator · Prabhag 10 · Seat D". */
export function recipientDesignation(r: Recipient, t: Translations, lang: Language): string {
  if (r.kind === "general") return "";
  if (r.kind === "leader") return t.representatives.roles[r.role];
  return [t.representatives.corporator, wardLabel(t, lang, r.ward), seatLabel(t, lang, r.seat, r.seatMr)].join(" · ");
}

/** Lower-case, strip honorifics/punctuation so "Patil", "पाटील" and "मा. पाटील" compare cleanly. */
function normalise(s: string): string {
  return s.toLowerCase().replace(/^(मा\.|सौ\.|डॉ\.|dr\.|mr\.|mrs\.)\s*/g, "").replace(/[().,-]/g, " ").replace(/\s+/g, " ").trim();
}

/** Ward members whose English or Marathi name has every query word at the start of one of its words. */
export function searchWardMembers(query: string) {
  const q = normalise(query);
  if (q.length < 2) return [];
  const words = q.split(" ");
  return WARD_MEMBERS.filter((m) => {
    const en = ` ${normalise(m.nameEn)}`;
    const mr = ` ${normalise(m.nameMr)}`;
    return words.every((w) => en.includes(` ${w}`)) || words.every((w) => mr.includes(` ${w}`));
  });
}

export { LEADERSHIP, WARD_MEMBERS };
