/**
 * Kolhapur Municipal Corporation — elected representatives and municipal leadership.
 *
 * The data itself lives in shared/representatives.json (project root): the SINGLE source read by
 * this frontend and by the backend (`python -m app.cli sync-reference-data` loads it into the
 * wards / representatives / offices tables). Do not copy it anywhere else.
 *
 * Generated from the official KMC website on 2026-12-26; regenerate and re-verify instead of hand-editing.
 *   Ward members:   https://web.kolhapurcorporation.gov.in/nagarsevakList   ("विद्यमान सभागृहाचे मा. सदस्य")
 *   Office bearers: https://web.kolhapurcorporation.gov.in/sabhapati        ("विद्यमान सभागृहातील मा. पदाधिकारी")
 *   Commissioner:   https://web.kolhapurcorporation.gov.in/commissioners    (entry 35, from 07/04/2026) and the KMC home page
 *
 * - Marathi names are exactly as published (the leading "मा." honorific is stored separately as display text).
 * - English names are Kolhapur Setu transliterations, NOT official spellings; the site has no English edition
 *   of these pages. The three leadership English names follow the spellings supplied by the project owner.
 * - Photographs are KMC's official images, stored locally (re-encoded to WebP at original pixel size, not edited).
 *   `photoSource` is the path on the KMC site each photo was downloaded from.
 */
import data from "../../../shared/representatives.json";

export type Seat = "A" | "B" | "C" | "D" | "E";

export type WardMember = {
  /** Stable id used in complaint links, e.g. "w10-d". */
  id: string;
  /** Prabhag (ward) number as published. */
  ward: number;
  seat: Seat;
  /** Seat letter as published (अ, ब, क, ड, इ). */
  seatMr: string;
  nameMr: string;
  /** Transliteration, not an official spelling. */
  nameEn: string;
  photo: string;
  photoSource: string;
};

export type LeaderRole = "mayor" | "deputyMayor" | "commissioner";

export type Leader = {
  id: LeaderRole;
  role: LeaderRole;
  nameEn: string;
  nameMr: string;
  photo: string;
  photoSource: string;
  /** Elected leaders also represent a ward; links them to their ward entry. */
  wardMemberId?: string;
};

const SEATS: readonly string[] = ["A", "B", "C", "D", "E"];
const ROLES: readonly string[] = ["mayor", "deputyMayor", "commissioner"];

// JSON imports are typed loosely (string, not "A" | "B"…); check once at load so bad data fails loudly.
function checked<T>(ok: boolean, value: unknown, what: string): T {
  if (!ok) throw new Error(`shared/representatives.json: invalid ${what}`);
  return value as T;
}

export const REPRESENTATIVES_SOURCE = data.source;

export const WARD_MEMBERS: readonly WardMember[] = data.wardMembers.map((m) =>
  checked<WardMember>(SEATS.includes(m.seat) && Number.isInteger(m.ward), m, `ward member ${m.id}`),
);

export const LEADERSHIP: readonly Leader[] = data.leadership.map((l) =>
  checked<Leader>(ROLES.includes(l.role) && l.id === l.role, l, `leader ${l.id}`),
);

export const WARD_NUMBERS: readonly number[] = [...new Set(WARD_MEMBERS.map((m) => m.ward))].sort((a, b) => a - b);

export function getWardMember(id: string): WardMember | undefined {
  return WARD_MEMBERS.find((m) => m.id === id);
}

export function getLeader(id: string): Leader | undefined {
  return LEADERSHIP.find((l) => l.id === id);
}

/** Leadership role held by a ward member, if any (e.g. the Mayor's own ward entry). */
export function leaderRoleOf(memberId: string): LeaderRole | undefined {
  return LEADERSHIP.find((l) => l.wardMemberId === memberId)?.role;
}
