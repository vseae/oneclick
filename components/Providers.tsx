"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { RainbowKitProvider, lightTheme } from "@rainbow-me/rainbowkit";
import { config } from "@/lib/wagmi-config";
import AddressAvatar from "@/components/AddressAvatar";
import { Toaster } from "sonner";
import { ThemeProvider } from "next-themes";
import { ReactNode, useState } from "react";
import { LanguageProvider, useLanguage } from "@/contexts/LanguageContext";
import type { Locale } from "@/lib/i18n/locale";

/** RainbowKit chrome follows the app's terminal palette instead of its default violet. */
const rainbowKitTheme = lightTheme({
  accentColor: "#2857cd",
  accentColorForeground: "#ffffff",
  borderRadius: "medium",
  fontStack: "system",
});

export function Providers({ children, initialLocale }: { children: ReactNode; initialLocale: Locale }) {
  return (
    <LanguageProvider initialLocale={initialLocale}>
      <WalletProviders>{children}</WalletProviders>
    </LanguageProvider>
  );
}

function WalletProviders({ children }: { children: ReactNode }) {
  const { locale } = useLanguage();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 2,
            retryDelay: (attemptIndex) =>
              Math.min(1000 * 2 ** attemptIndex, 30000),
          },
        },
      })
  );

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} forcedTheme="light">
      <WagmiProvider config={config}>
        <QueryClientProvider client={queryClient}>
          <RainbowKitProvider theme={rainbowKitTheme} locale={locale} avatar={AddressAvatar}>
            {children}
            <Toaster position="bottom-right" />
          </RainbowKitProvider>
        </QueryClientProvider>
      </WagmiProvider>
    </ThemeProvider>
  );
}
