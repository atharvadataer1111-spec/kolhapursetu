import { useLanguage } from "./LanguageProvider";
import { serviceContentEn } from "./serviceContent.en";
import { serviceContentMr } from "./serviceContent.mr";

/** Service information in the current language. */
export function useServiceContent() {
  const { lang } = useLanguage();
  return lang === "mr" ? serviceContentMr : serviceContentEn;
}
