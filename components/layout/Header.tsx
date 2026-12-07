"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { Languages, Wrench } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import { localeNames, locales } from "@/lib/i18n/locale";
import styles from "./Header.module.css";

const CustomConnectButton = dynamic(() => import("@/components/CustomConnectButton"), {
  ssr: false,
});

export default function Header() {
  const { locale, setLocale, t } = useLanguage();
  return (
    <header className="terminal-topbar">
      <div className="flex h-full w-full min-w-0 items-center justify-between gap-2 px-3 sm:px-5">
        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          <Image src="/evmclick-mark.png" alt="" width={32} height={32} className="size-8 shrink-0" loading="eager" unoptimized />
          <h1 className={styles.wordmark}>EVMClick</h1>
        </div>

        <div className="flex min-w-0 items-center justify-end gap-1.5">
          <div className="xl:hidden">
            <a
              href="#toolkit"
              className="side-icon h-9 w-9"
              aria-label={t("跳到工具箱")}
              data-tooltip={t("工具箱")}
            >
              <Wrench size={16} aria-hidden="true" />
            </a>
          </div>
          <Select id="language-picker" value={locale} onValueChange={(value) => { if (value) setLocale(value); }} modal={false}>
            <SelectTrigger
              aria-label={t("语言")}
              className="w-[104px] shrink-0 cursor-pointer px-2 text-[12px] font-medium hover:bg-[var(--terminal-fill)]"
            >
              <Languages aria-hidden="true" className="size-4 text-[var(--terminal-text-secondary)]" />
              <SelectValue lang={locale}>{localeNames[locale]}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" sideOffset={6} alignItemWithTrigger={false} className="min-w-28 rounded-xl bg-white p-1">
              {locales.map((value) => (
                <SelectItem key={value} value={value} lang={value} className="cursor-pointer rounded-lg pl-2">
                  {localeNames[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <CustomConnectButton />
        </div>
      </div>
    </header>
  );
}
