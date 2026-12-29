import { HandCoins, LayoutDashboard, Lightbulb, MessageSquareWarning, UsersRound, type LucideIcon } from "lucide-react";
import type { Translations } from "~/i18n/en";

export type ModuleKey = keyof Translations["modules"]["short"];

export type ModuleItem = {
  key: ModuleKey;
  href: string;
  icon: LucideIcon;
  /** Other paths that belong to this module (for the active indicator). */
  match: string[];
};

/**
 * The five Kolhapur Setu modules, in this order. Shown as the bottom bar on phones and as a
 * strip under the header on large screens (both from MainLayout only, so never duplicated).
 * Funds Transparency, Idea Bank and Jan Awaaz are placeholders until their phases are built.
 */
export const MODULE_NAV: ModuleItem[] = [
  { key: "complaints", href: "/complaints", icon: MessageSquareWarning, match: ["/complaints", "/grievances"] },
  { key: "funds", href: "/funds", icon: HandCoins, match: ["/funds"] },
  { key: "ideas", href: "/ideas", icon: Lightbulb, match: ["/ideas"] },
  { key: "janAwaaz", href: "/jan-awaaz", icon: UsersRound, match: ["/jan-awaaz"] },
  { key: "dashboard", href: "/my-account", icon: LayoutDashboard, match: ["/my-account"] },
];

export function activeModule(pathname: string): ModuleKey | null {
  const hit = MODULE_NAV.find((m) => m.match.some((p) => pathname === p || pathname.startsWith(`${p}/`)));
  return hit?.key ?? null;
}

export type NavItem = {
  key: keyof Translations["nav"];
  href: string;
};

/** Main navigation — shared by the desktop header and the mobile drawer. */
export const MAIN_NAV: NavItem[] = [
  { key: "home", href: "/" },
  { key: "representatives", href: "/representatives" },
  { key: "services", href: "/citizen-services" },
  { key: "city", href: "/city" },
  { key: "notices", href: "/notices" },
  { key: "departments", href: "/departments" },
  { key: "contact", href: "/contact" },
];
