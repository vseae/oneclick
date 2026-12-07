import type { Metadata, Viewport } from "next";
import "@rainbow-me/rainbowkit/styles.css";
import "./globals.css";
import { Providers } from "@/components/Providers";
import ButtonTooltips from "@/components/ButtonTooltips";

export const metadata: Metadata = {
  title: "EVMClick",
  description: "Interact with EVM smart contracts easily",
  icons: {
    icon: { url: "/evmclick-mark.png", type: "image/png", sizes: "256x256" },
  },
};

export const viewport: Viewport = {
  themeColor: "#f5f6f8",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="antialiased">
        <Providers>{children}</Providers>
        <ButtonTooltips />
      </body>
    </html>
  );
}
