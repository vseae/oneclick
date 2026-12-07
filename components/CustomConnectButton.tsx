"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { AlertTriangle, ChevronDown, LogOut, Wallet } from "lucide-react";

/**
 * RainbowKit's wallet modal behind the app's own terminal-styled controls.
 *
 * Using `ConnectButton.Custom` keeps the visual language unchanged while the
 * modal, wallet list and account view all come from RainbowKit.
 */

export default function CustomConnectButton() {
  const { t } = useLanguage();
  return (
    <ConnectButton.Custom>
      {({
        account,
        chain,
        openAccountModal,
        openChainModal,
        openConnectModal,
        mounted,
      }) => {
        const ready = mounted;
        const connected = ready && account && chain;

        if (!connected) {
          return (
            <div
              {...(!ready && {
                "aria-hidden": true,
                style: { opacity: 0, pointerEvents: "none", userSelect: "none" },
              })}
            >
              <button
                type="button"
                onClick={openConnectModal}
                className="terminal-btn terminal-btn-primary"
              >
                <Wallet size={16} aria-hidden="true" />
                <span>{t("连接钱包")}</span>
              </button>
            </div>
          );
        }

        if (chain.unsupported) {
          return (
            <button
              type="button"
              onClick={openChainModal}
              className="terminal-btn border-[var(--terminal-red)] text-[var(--terminal-red)] bg-white/95"
            >
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{t("网络不受支持")}</span>
            </button>
          );
        }

        return (
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={openChainModal}
              className="terminal-btn terminal-btn-secondary min-w-0 !px-2.5"
              aria-label={t("切换网络")}
            >
              <span
                className="size-2 shrink-0 rounded-full bg-[var(--terminal-green)]"
                aria-hidden="true"
              />
              <span className="hidden truncate sm:inline">
                {chain.name ?? t("未知网络")}
              </span>
              <ChevronDown
                size={14}
                className="shrink-0 text-[var(--terminal-text-secondary)]"
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={openAccountModal}
              className="terminal-btn terminal-btn-secondary min-w-0 !px-2.5"
              aria-label={t("钱包账户")}
            >
              <span className="truncate font-mono font-normal">
                {account.displayName}
              </span>
              {account.displayBalance && (
                <span className="hidden shrink-0 text-[11px] text-[var(--terminal-text-secondary)] sm:inline">
                  {account.displayBalance}
                </span>
              )}
            </button>

            <div className="hidden shrink-0 sm:block">
              <button
                type="button"
                onClick={openAccountModal}
                className="side-icon"
                aria-label={t("钱包详情或断开连接")}
              >
                <LogOut size={15} className="text-[var(--terminal-text-secondary)]" aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      }}
    </ConnectButton.Custom>
  );
}
