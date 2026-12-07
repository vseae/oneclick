export const locales = ["en", "zh-CN", "zh-TW"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "zh-CN";
export const localeCookie = "evmclick-locale";
export const localeNames: Record<Locale, string> = {
  en: "English",
  "zh-CN": "中文",
  "zh-TW": "繁體",
};

export function isLocale(value: string | undefined): value is Locale {
  return locales.some((locale) => locale === value);
}

export function negotiateLocale(header: string | null): Locale {
  const preferences = (header ?? "").split(",").map((range) => {
    const [tag, ...params] = range.trim().toLowerCase().split(";");
    const quality = params.find((param) => /^q\s*=/.test(param.trim()));
    return { tag: tag.trim(), weight: quality === undefined ? 1 : Number(quality.split("=")[1]) };
  }).filter(({ weight }) => weight > 0 && weight <= 1);

  for (const { tag } of preferences.sort((a, b) => b.weight - a.weight)) {
    if (tag === "*" || /^zh-(?:hans|cn|sg)(?:-|$)/.test(tag) || tag === "zh") return defaultLocale;
    if (/^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(tag)) return "zh-TW";
    if (/^en(?:-|$)/.test(tag)) return "en";
  }

  return defaultLocale;
}
