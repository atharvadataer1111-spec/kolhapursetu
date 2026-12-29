import type { ServiceSlug } from "~/features/citizen-services/catalog";

/**
 * Public service information (English). serviceContent.mr.ts must cover every slug.
 *
 * Accuracy rules for this file:
 *  - Statements of law cite the Act. Links/portals were checked on the official KMC site.
 *  - Eligibility, documents and steps are GENERAL GUIDANCE; the detail page labels them so.
 *  - No fees, charges or service time limits unless verified ("fees" stays undefined).
 */
export type ServiceText = {
  title: string;
  summary: string;
  overview: string[];
  eligibility: string[];
  documents: string[];
  steps: string[];
  /** Only when verified from an official source. */
  fees?: string;
  legalBasis?: string;
  /** Label of the primary action button. */
  actionLabel: string;
};

export const serviceContentEn: Record<ServiceSlug, ServiceText> = {
  "property-tax": {
    title: "Property Tax",
    summary: "Understand property tax, then view your dues and pay online after login.",
    overview: [
      "Property tax is levied by Kolhapur Municipal Corporation on land and buildings within city limits. The amount is based on KMC's assessment of the property.",
      "KMC's official online services page provides a property-tax dues lookup. On Kolhapur Setu, viewing your property records and paying are demonstration features that need a citizen login.",
    ],
    eligibility: [
      "Owners or occupiers of property within KMC limits.",
      "A family member or representative paying on the owner's behalf using the property number.",
    ],
    documents: [
      "Property number / assessment number (printed on an earlier bill or receipt).",
      "Owner's name and property address as recorded with KMC.",
      "Previous tax receipt, if available.",
    ],
    steps: [
      "Keep your property number ready.",
      "Log in with your citizen account.",
      "Open Property Tax and select your property to see the assessment and outstanding dues.",
      "Pay and download the receipt. On Kolhapur Setu the payment and receipt are demonstrations only.",
    ],
    actionLabel: "View dues and pay",
  },

  "water-tax": {
    title: "Water Tax",
    summary: "Water charges (pani-patti) for KMC water connections: view bills and pay after login.",
    overview: [
      "Water charges are billed by Kolhapur Municipal Corporation for water-supply connections in the city.",
      "KMC's official online services page provides a water-tax dues lookup. On Kolhapur Setu, viewing your connection and paying are demonstration features that need a citizen login.",
    ],
    eligibility: [
      "Holders of a KMC water connection.",
      "A representative paying on the connection holder's behalf using the consumer number.",
    ],
    documents: [
      "Consumer number of the water connection (printed on the bill).",
      "Connection holder's name and address.",
      "Previous bill or receipt, if available.",
    ],
    steps: [
      "Keep your consumer number ready.",
      "Log in with your citizen account.",
      "Open Water Tax to see the connection status and outstanding dues.",
      "Pay and download the receipt. On Kolhapur Setu the payment and receipt are demonstrations only.",
    ],
    actionLabel: "View bill and pay",
  },

  "birth-certificate": {
    title: "Birth Certificate",
    summary: "How birth registration works in Kolhapur and what you need to apply for a certificate.",
    overview: [
      "Births that take place within Kolhapur city limits are registered with Kolhapur Municipal Corporation under the Registration of Births and Deaths Act, 1969.",
      "The Act requires a birth to be reported within 21 days. Registration after that period involves additional procedures.",
      "KMC's official online services page links birth and death certificates to the Government of India's Civil Registration System (CRS) portal. The application form on Kolhapur Setu is a demonstration and is not sent to KMC.",
    ],
    eligibility: [
      "Parents or guardians of a child born within KMC limits.",
      "An adult whose own birth was registered in Kolhapur.",
      "Hospitals and institutions report births that take place on their premises.",
    ],
    documents: [
      "Hospital birth report or discharge summary (for births in a hospital).",
      "Identity proof of a parent or the applicant.",
      "Proof of address.",
      "Child's date and place of birth and the parents' names.",
    ],
    steps: [
      "Read this page and keep the documents ready.",
      "Log in and fill in the birth certificate form.",
      "Submit to receive a demonstration reference number.",
      "For a real certificate, apply through the official CRS portal or contact KMC.",
    ],
    legalBasis: "Registration of Births and Deaths Act, 1969.",
    actionLabel: "Apply for a birth certificate",
  },

  "death-certificate": {
    title: "Death Certificate",
    summary: "How death registration works in Kolhapur and what you need to apply for a certificate.",
    overview: [
      "Deaths that occur within Kolhapur city limits are registered with Kolhapur Municipal Corporation under the Registration of Births and Deaths Act, 1969.",
      "The Act requires a death to be reported within 21 days. Registration after that period involves additional procedures.",
      "KMC's official online services page links birth and death certificates to the Government of India's Civil Registration System (CRS) portal. The application form on Kolhapur Setu is a demonstration and is not sent to KMC.",
    ],
    eligibility: [
      "A family member or relative of the deceased.",
      "The informant who reported the death.",
      "Hospitals and institutions report deaths that occur on their premises.",
    ],
    documents: [
      "Medical certificate of cause of death or hospital report, where available.",
      "Identity proof of the deceased, if available.",
      "Identity proof of the applicant and their relationship to the deceased.",
      "Date and place of death.",
    ],
    steps: [
      "Read this page and keep the documents ready.",
      "Log in and fill in the death certificate form.",
      "Submit to receive a demonstration reference number.",
      "For a real certificate, apply through the official CRS portal or contact KMC.",
    ],
    legalBasis: "Registration of Births and Deaths Act, 1969.",
    actionLabel: "Apply for a death certificate",
  },

  "property-registration": {
    title: "Property Registration",
    summary: "Record a new property or a change of ownership in KMC's property tax records.",
    overview: [
      "When a property is newly built or changes hands, the owner's details need to be recorded in KMC's property tax records (often called transfer or mutation).",
      "This is separate from registering a sale deed at the Sub-Registrar's office, which happens first.",
      "On Kolhapur Setu, the request form is a demonstration that needs a citizen login and is not sent to KMC.",
    ],
    eligibility: [
      "New owners of property within KMC limits (purchase, gift, inheritance or partition).",
      "Owners of newly constructed property within KMC limits.",
    ],
    documents: [
      "Registered sale deed, gift deed or other title document.",
      "Latest property tax receipt for the property.",
      "Identity proof of the new owner.",
      "Any other document KMC asks for in your case (for example, legal-heir papers for inheritance).",
    ],
    steps: [
      "Register the transfer document at the Sub-Registrar's office, if applicable.",
      "Log in and open Property Services; choose \"Transfer of Ownership\".",
      "Enter the property details and submit to receive a demonstration reference number.",
      "For the real change, apply to KMC and keep the acknowledgement.",
    ],
    actionLabel: "Request a property record update",
  },

  "self-assessment": {
    title: "Self Assessment",
    summary: "Declare or update your property's details so KMC can assess property tax.",
    overview: [
      "Self assessment lets an owner declare or update details such as built-up area, use and construction, which KMC uses for its property tax assessment.",
      "On Kolhapur Setu, the self-assessment form is a demonstration that needs a citizen login and is not sent to KMC.",
    ],
    eligibility: ["Owners of property within KMC limits."],
    documents: [
      "Property number / assessment number.",
      "Plot area and built-up area details.",
      "Building plan or occupancy certificate, if available.",
      "Latest property tax receipt.",
    ],
    steps: [
      "Collect the area and usage details of your property.",
      "Log in and open Property Services; choose \"Self-Assessment Update\".",
      "Enter the details and submit to receive a demonstration reference number.",
      "KMC verifies declared details before any change to the assessment.",
    ],
    actionLabel: "Start self assessment",
  },

  "grievance-registration": {
    title: "Grievance Registration",
    summary: "Report civic problems such as roads, water supply, drainage, garbage or streetlights.",
    overview: [
      "Citizens can bring civic problems to Kolhapur Municipal Corporation's notice: damaged roads, water-supply issues, blocked drainage, garbage collection, streetlights and similar issues.",
      "On Kolhapur Setu, complaint registration is a demonstration that needs a citizen login. Complaints are not sent to KMC.",
    ],
    eligibility: ["Any resident or visitor who notices a civic problem within KMC limits."],
    documents: [
      "Exact location or a nearby landmark.",
      "A short description of the problem.",
      "A photograph, if possible (optional).",
    ],
    steps: [
      "Note the location and describe the problem clearly.",
      "Log in and open Grievance Management.",
      "Submit the complaint and note the reference number.",
      "Use Complaint Tracking to follow its status.",
    ],
    actionLabel: "Register a complaint",
  },

  "complaint-tracking": {
    title: "Complaint Tracking",
    summary: "Follow the status of complaints you have registered.",
    overview: [
      "After registering a complaint, citizens can check its progress using the complaint number. KMC's official online services page includes a complaint-status link.",
      "On Kolhapur Setu, your complaint history is personal information, so tracking needs a citizen login. It is a demonstration feature.",
    ],
    eligibility: ["Citizens who have registered a complaint."],
    documents: ["Complaint or reference number."],
    steps: [
      "Log in with the account used to register the complaint.",
      "Open Grievance Management to see your complaints.",
      "Check the current status and any remarks.",
    ],
    actionLabel: "Track my complaints",
  },

  "citizen-registration": {
    title: "Citizen Registration",
    summary: "Create a citizen account to apply, pay and track services online.",
    overview: [
      "A citizen account lets you use transactional services: applying for certificates, paying taxes, registering complaints and viewing your records.",
      "Registering on Kolhapur Setu creates a demonstration profile stored only in your browser. It is not a KMC account. KMC runs its own official citizen registration.",
    ],
    eligibility: ["Anyone who wants to use online municipal services."],
    documents: ["Full name.", "Mobile number.", "Ward or locality."],
    steps: [
      "Open New Registration.",
      "Enter your name, mobile number and ward.",
      "You are signed in and can use the demonstration services.",
    ],
    actionLabel: "Create a demo citizen account",
  },

  "citizen-charter": {
    title: "Citizen Charter",
    summary: "KMC's published charter of services for citizens.",
    overview: [
      "A citizen charter (nagarikanchi sanad) sets out the services a public body provides and the commitments it makes to citizens.",
      "Kolhapur Municipal Corporation publishes its citizen charter as a PDF on its official website. Kolhapur Setu links to it and does not reproduce its contents.",
    ],
    eligibility: ["Open to everyone. No login is needed."],
    documents: ["None."],
    steps: [
      "Open the official citizen charter (PDF).",
      "Find the service you need.",
      "Note the office and details given for that service.",
      "Contact that office or a Citizen Facilitation Centre if you need help.",
    ],
    actionLabel: "Open the official citizen charter (PDF)",
  },

  "right-to-information": {
    title: "Right to Information (RTI)",
    summary: "Request information held by KMC under the RTI Act, 2005.",
    overview: [
      "Under the Right to Information Act, 2005, any citizen of India can request information held by a public authority, including Kolhapur Municipal Corporation.",
      "Requests go to the authority's Public Information Officer (PIO). In Maharashtra, applications can also be filed online through the state RTI portal.",
      "The Act requires the PIO to reply within 30 days of receiving the request.",
    ],
    eligibility: ["Any citizen of India."],
    documents: [
      "An application clearly stating the information you want.",
      "The application fee prescribed under the Maharashtra RTI rules.",
      "Proof of Below Poverty Line status, if claiming the fee exemption the Act provides.",
    ],
    steps: [
      "Write down the information you want as specifically as possible.",
      "File the application with KMC's PIO, or online on the Maharashtra RTI portal.",
      "Keep the acknowledgement or registration number.",
      "If you get no reply within 30 days, or are not satisfied with it, you can file a first appeal.",
    ],
    legalBasis: "Right to Information Act, 2005.",
    actionLabel: "Open the Maharashtra RTI portal",
  },

  "right-to-services": {
    title: "Right to Services",
    summary: "Your right to receive notified public services within a fixed time limit.",
    overview: [
      "The Maharashtra Right to Public Services Act, 2015 gives citizens the right to receive notified public services within a time limit fixed for each service.",
      "If a notified service is delayed or refused, citizens can appeal. Many state services can be applied for on the Aaple Sarkar portal.",
    ],
    eligibility: ["Citizens who are eligible for the notified service they apply for."],
    documents: ["As specified for each notified service."],
    steps: [
      "Check which services are notified and their time limits.",
      "Apply online on Aaple Sarkar or at the designated office.",
      "Keep the acknowledgement with its application number.",
      "If the service is not delivered within the time limit, file an appeal.",
    ],
    legalBasis: "Maharashtra Right to Public Services Act, 2015.",
    actionLabel: "Open Aaple Sarkar",
  },

  "facilitation-centres": {
    title: "Citizen Facilitation Centres",
    summary: "KMC's in-person service counters for citizens.",
    overview: [
      "Citizen Facilitation Centres (nagarik suvidha kendra) are KMC counters where citizens can get help with municipal services in person.",
      "KMC publishes the list of its Citizen Facilitation Centres on its official website. Kolhapur Setu links to that list rather than copying addresses that may change.",
    ],
    eligibility: ["Open to everyone."],
    documents: ["Bring the documents needed for the service you want (see that service's page)."],
    steps: [
      "Open KMC's official list of Citizen Facilitation Centres.",
      "Choose the centre nearest to you.",
      "Visit with the documents for your service.",
    ],
    actionLabel: "View official list of centres",
  },

  "government-services": {
    title: "Government Service Information",
    summary: "State and central government services that complement municipal services.",
    overview: [
      "Some services are provided by the State of Maharashtra or the Government of India rather than by KMC.",
      "Aaple Sarkar is the Maharashtra government's portal for state services. The National Portal of India lists central services, and DigiLocker stores official documents digitally.",
    ],
    eligibility: ["Depends on the service; see each portal."],
    documents: ["Depends on the service; see each portal."],
    steps: [
      "Choose the portal that matches the service you need.",
      "Check eligibility and documents on that portal.",
      "Apply on the official portal.",
    ],
    actionLabel: "Open Aaple Sarkar",
  },
};
