"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { defaultLocale, localeCookie, type Locale } from "@/lib/i18n/locale";
import { createTranslator, type Translate } from "@/lib/i18n/translate";

const LanguageContext = createContext<{ locale: Locale; t: Translate; setLocale: (locale: Locale) => void }>({
  locale: defaultLocale as Locale,
  t: createTranslator(defaultLocale),
  setLocale: () => {},
});

export function LanguageProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, updateLocale] = useState(initialLocale);
  const value = useMemo(() => ({
    locale,
    t: createTranslator(locale),
    setLocale(nextLocale: Locale) {
      document.cookie = `${localeCookie}=${nextLocale}; Path=/; Max-Age=31536000; SameSite=Lax`;
      document.documentElement.lang = nextLocale;
      updateLocale(nextLocale);
    },
  }), [locale]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): { locale: Locale; t: Translate; setLocale: (locale: Locale) => void } {
  return useContext(LanguageContext);
}
