import en from "./en.json";
import traditional from "./zh-TW.json";
import type { Locale } from "./locale";

const messages: Record<Exclude<Locale, "zh-CN">, Readonly<Record<string, string>>> = {
  en,
  "zh-TW": traditional,
};

export const sourceText: Translate = interpolate;

export type Translate = (message: string, ...values: unknown[]) => string;

export function createTranslator(locale: Locale): Translate {
  return (message, ...values) => {
    const dictionary = locale === "zh-CN" ? undefined : messages[locale];
    const translated = dictionary && Object.hasOwn(dictionary, message) ? dictionary[message] : message;
    return interpolate(translated, ...values);
  };
}

function interpolate(message: string, ...values: unknown[]): string {
  if (!values.length) return message;
  return message.replace(/\{(\d+)\}/g, (placeholder, index) => (
    Number(index) < values.length ? String(values[Number(index)]) : placeholder
  ));
}
