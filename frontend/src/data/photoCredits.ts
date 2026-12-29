/**
 * Every photograph shown on Kolhapur Setu must have an entry here.
 * Licences were checked on each file's Wikimedia Commons page before use.
 */
export type PhotoCredit = {
  id: string;
  title: { en: string; mr: string };
  author: string;
  licence: string;
  licenceUrl: string;
  sourceUrl: string;
  /** Local files derived from the original (resized and recompressed). */
  files: string[];
  usedOn: { en: string; mr: string };
};

export const PHOTO_CREDITS: PhotoCredit[] = [
  {
    id: "rankala-mandap",
    title: { en: "Rankala Lake Mandap, Kolhapur", mr: "रंकाळा तलाव मंडप, कोल्हापूर" },
    author: "Pradeep717",
    licence: "CC BY-SA 4.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Rankala_Lake_Mandap_Kolhapur.jpg",
    files: [
      "/assets/images/hero/rankala-mandap-1920.webp",
      "/assets/images/hero/rankala-mandap-1024.webp",
    ],
    usedOn: { en: "Home page hero banner", mr: "मुख्यपृष्ठ मुख्य फलक" },
  },
];
