import { GOV_PORTALS, KMC_PAGES } from "~/data/kmcOfficial";

/**
 * Citizen Service Desk catalogue — the non-text facts about each service.
 * All wording (both languages) lives in src/i18n/serviceContent.{en,mr}.ts.
 *
 * Access model (one unified Citizen Desk):
 *  - Every service's information page (/services/:slug) is PUBLIC.
 *  - "transaction": the action (apply / pay / complain / personal records) is a DEMO
 *    module that requires the demo citizen login (enforced by RequireAuth on its route).
 *  - "account": creates a demo Kolhapur Setu profile; open to all.
 *  - "official": Kolhapur Setu only explains the service; the action happens on an
 *    official government website.
 */
export const SERVICE_SLUGS = [
  "property-tax",
  "water-tax",
  "birth-certificate",
  "death-certificate",
  "property-registration",
  "self-assessment",
  "grievance-registration",
  "complaint-tracking",
  "citizen-registration",
  "citizen-charter",
  "right-to-information",
  "right-to-services",
  "facilitation-centres",
  "government-services",
] as const;

export type ServiceSlug = (typeof SERVICE_SLUGS)[number];

export const SERVICE_CATEGORIES = ["taxes", "certificates", "property", "grievance", "citizen"] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export type ServiceAccess =
  | { kind: "transaction"; route: string }
  | { kind: "account"; route: string }
  | { kind: "official"; url: string };

export type OfficialLinkKey =
  | "kmcOnlineServices"
  | "kmcCitizenCharter"
  | "kmcCitizenRegistration"
  | "kmcFacilitationCentres"
  | "crsPortal"
  | "rtiPortal"
  | "aapleSarkar"
  | "indiaPortal"
  | "digiLocker";

export const OFFICIAL_LINKS: Record<OfficialLinkKey, string> = {
  kmcOnlineServices: KMC_PAGES.onlineServices,
  kmcCitizenCharter: KMC_PAGES.citizenCharter,
  kmcCitizenRegistration: KMC_PAGES.citizenRegistration,
  kmcFacilitationCentres: KMC_PAGES.facilitationCentres,
  crsPortal: GOV_PORTALS.crs,
  rtiPortal: GOV_PORTALS.rtiMaharashtra,
  aapleSarkar: GOV_PORTALS.aapleSarkar,
  indiaPortal: GOV_PORTALS.indiaPortal,
  digiLocker: GOV_PORTALS.digiLocker,
};

export type ServiceDefinition = {
  slug: ServiceSlug;
  /** Key into utils/icon-map. */
  icon: string;
  category: ServiceCategory;
  access: ServiceAccess;
  officialLinks: OfficialLinkKey[];
};

export const SERVICES_CATALOG: ServiceDefinition[] = [
  { slug: "property-tax", icon: "Building", category: "taxes", access: { kind: "transaction", route: "/property-tax" }, officialLinks: ["kmcOnlineServices"] },
  { slug: "water-tax", icon: "Droplets", category: "taxes", access: { kind: "transaction", route: "/water-tax" }, officialLinks: ["kmcOnlineServices"] },
  { slug: "birth-certificate", icon: "Baby", category: "certificates", access: { kind: "transaction", route: "/birth-certificate" }, officialLinks: ["crsPortal", "kmcOnlineServices"] },
  { slug: "death-certificate", icon: "HeartPulse", category: "certificates", access: { kind: "transaction", route: "/death-certificate" }, officialLinks: ["crsPortal", "kmcOnlineServices"] },
  { slug: "property-registration", icon: "House", category: "property", access: { kind: "transaction", route: "/property-services" }, officialLinks: ["kmcOnlineServices"] },
  { slug: "self-assessment", icon: "Calculator", category: "property", access: { kind: "transaction", route: "/property-services" }, officialLinks: ["kmcOnlineServices"] },
  { slug: "grievance-registration", icon: "MessageSquareWarning", category: "grievance", access: { kind: "transaction", route: "/grievances" }, officialLinks: ["kmcOnlineServices"] },
  { slug: "complaint-tracking", icon: "ListChecks", category: "grievance", access: { kind: "transaction", route: "/grievances" }, officialLinks: ["kmcOnlineServices"] },
  { slug: "citizen-registration", icon: "UserPlus", category: "citizen", access: { kind: "account", route: "/register" }, officialLinks: ["kmcCitizenRegistration"] },
  { slug: "citizen-charter", icon: "ScrollText", category: "citizen", access: { kind: "official", url: KMC_PAGES.citizenCharter }, officialLinks: ["kmcCitizenCharter"] },
  { slug: "right-to-information", icon: "FileSearch", category: "citizen", access: { kind: "official", url: GOV_PORTALS.rtiMaharashtra }, officialLinks: ["rtiPortal"] },
  { slug: "right-to-services", icon: "Scale", category: "citizen", access: { kind: "official", url: GOV_PORTALS.aapleSarkar }, officialLinks: ["aapleSarkar"] },
  { slug: "facilitation-centres", icon: "MapPin", category: "citizen", access: { kind: "official", url: KMC_PAGES.facilitationCentres }, officialLinks: ["kmcFacilitationCentres"] },
  { slug: "government-services", icon: "Globe", category: "citizen", access: { kind: "official", url: GOV_PORTALS.aapleSarkar }, officialLinks: ["aapleSarkar", "indiaPortal", "digiLocker"] },
];

export const getService = (slug: string | undefined) => SERVICES_CATALOG.find((s) => s.slug === slug);
