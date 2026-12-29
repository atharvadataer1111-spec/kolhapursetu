import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createStableContext } from "~/utils/stableContext";
import { en, type Translations } from "./en";
import { mr } from "./mr";

export type Language = "en" | "mr";

const STORAGE_KEY = "ks-language";
const dictionaries: Record<Language, Translations> = { en, mr };

type LanguageContextValue = {
  lang: Language;
  setLang: (lang: Language) => void;
  t: Translations;
};

// Stable across dev hot updates: this module also exports useLanguage, so Vite re-executes it on change.
const LanguageContext = createStableContext<LanguageContextValue | null>("language", null);

function readStoredLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "mr" ? "mr" : "en";
  } catch {
    return "en";
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(readStoredLanguage);

  // Keep <html lang> in sync: screen readers, hyphenation and the Marathi font stack depend on it.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage unavailable: language still applies for this session */
    }
  }, []);

  const value = useMemo(() => ({ lang, setLang, t: dictionaries[lang] }), [lang, setLang]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useLanguage must be used inside <LanguageProvider>");
  return ctx;
}
