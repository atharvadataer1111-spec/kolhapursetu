/**
 * Verified facts only. Each value below was read from the official
 * Kolhapur Municipal Corporation website (web.kolhapurcorporation.gov.in)
 * in December 2026. Do not add unverified numbers here.
 */
export const KMC_CONTACTS = {
  /** "को. म. पा. संपर्क क्रमांक. ०२३१ २५४०२९१" — printed on every page of the official site. */
  main: { display: "0231 2540291", tel: "+912312540291" },
  /** "मुख्य नियंत्रण कक्ष अग्निशमन विभाग सासने मैदान ०२३१-२५३७२२१ , (१०१)". */
  fireControl: { display: "0231-2537221", tel: "+912312537221" },
  fireEmergency: { display: "101", tel: "101" },
} as const;

/**
 * Official KMC pages linked from the official homepage / online-services page.
 * Each URL was checked to return HTTP 200 on 2026-12-26.
 */
export const KMC_PAGES = {
  aboutCity: "https://web.kolhapurcorporation.gov.in/aboutKolhapur",
  departments: "https://web.kolhapurcorporation.gov.in/kmcdepartment",
  notices: "https://web.kolhapurcorporation.gov.in/circular",
  contact: "https://web.kolhapurcorporation.gov.in/contact",
  /** "नागरी ऑनलाइन सेवा" — lists property tax, water tax, certificate and complaint-status links. */
  onlineServices: "https://web.kolhapurcorporation.gov.in/citizen",
  /** "नागरिकांची सनद" (citizen charter, PDF). */
  citizenCharter: "https://web.kolhapurcorporation.gov.in/viewDoc/31",
  /** "नवीन नागरिक नोंदणी". */
  citizenRegistration: "https://web.kolhapurcorporation.gov.in/citizenRegistration",
  /** "नागरिक सुविधा केंद्र" list. */
  facilitationCentres: "https://web.kolhapurcorporation.gov.in/cfclst",
} as const;

/** Government portals linked from the official KMC website (each checked: HTTP 200). */
export const GOV_PORTALS = {
  /** Civil Registration System — the KMC site links birth & death certificates here. */
  crs: "https://dc.crsorgi.gov.in/",
  rtiMaharashtra: "https://rtionline.maharashtra.gov.in/",
  aapleSarkar: "https://aaplesarkar.maharashtra.gov.in/",
  indiaPortal: "https://www.india.gov.in/",
  digiLocker: "https://www.digilocker.gov.in/",
} as const;
