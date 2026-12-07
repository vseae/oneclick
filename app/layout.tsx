import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import "@rainbow-me/rainbowkit/styles.css";
import "./globals.css";
import { Providers } from "@/components/Providers";
import ButtonTooltips from "@/components/ButtonTooltips";
import { isLocale, localeCookie, negotiateLocale } from "@/lib/i18n/locale";
import { createTranslator } from "@/lib/i18n/translate";

const getLocale = cache(async () => {
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()]);
  const savedLocale = cookieStore.get(localeCookie)?.value;
  return isLocale(savedLocale) ? savedLocale : negotiateLocale(requestHeaders.get("accept-language"));
});

export async function generateMetadata(): Promise<Metadata> {
  const t = createTranslator(await getLocale());
  return {
    title: "EVMClick",
    description: t("轻松与 EVM 智能合约交互"),
    icons: {
      icon: { url: "/evmclick-mark.png", type: "image/png", sizes: "256x256" },
    },
  };
}

export const viewport: Viewport = {
  themeColor: "#f5f6f8",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();

  return (
    <html lang={locale} suppressHydrationWarning>
      <body className="antialiased">
        <Providers initialLocale={locale}>{children}</Providers>
        <ButtonTooltips />
      </body>
    </html>
  );
}
