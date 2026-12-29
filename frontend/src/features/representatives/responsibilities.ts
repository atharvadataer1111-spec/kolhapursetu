import {
  Building,
  ClipboardCheck,
  Clock,
  Construction,
  Droplets,
  House,
  Landmark,
  Lightbulb,
  ListChecks,
  Megaphone,
  Trash,
  WavesHorizontal,
  type LucideIcon,
} from "lucide-react";
import type { Translations } from "~/i18n/en";
import type { LeaderRole } from "~/data/representatives";

/**
 * General description of what each office does and what citizens may contact it about.
 * These describe the ROLE, not a guarantee that a particular office-holder can resolve an issue;
 * the page shows t.representatives.dutiesNote alongside them. Text lives in the i18n files.
 */
export type DutyRole = LeaderRole | "corporator";
export type HelpItemKey = keyof Translations["representatives"]["helpItems"];

export const HELP_ITEMS: Record<DutyRole, readonly HelpItemKey[]> = {
  mayor: ["citywide", "publicIssues", "leadershipAttention"],
  deputyMayor: ["citywide", "publicIssuesLeadership", "followUp"],
  commissioner: ["waterDrainage", "roadsSanitation", "serviceDelivery", "adminDelays"],
  corporator: ["localRoads", "streetlights", "garbage", "water", "drainage", "neighbourhood"],
};

export const HELP_ICONS: Record<HelpItemKey, LucideIcon> = {
  citywide: Building,
  publicIssues: Megaphone,
  leadershipAttention: Landmark,
  publicIssuesLeadership: Megaphone,
  followUp: ListChecks,
  waterDrainage: Droplets,
  roadsSanitation: Construction,
  serviceDelivery: ClipboardCheck,
  adminDelays: Clock,
  localRoads: Construction,
  streetlights: Lightbulb,
  garbage: Trash,
  water: Droplets,
  drainage: WavesHorizontal,
  neighbourhood: House,
};
