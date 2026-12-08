"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { getContractExplorerUrl } from "@/lib/transaction-explorers";

export default function ContractAddressActions({ address, chainId, onMenuAction, addressClassName }: {
  address: string;
  chainId: number;
  onMenuAction?: () => void;
  addressClassName?: string;
}) {
  const { t } = useLanguage();
  const explorerUrl = getContractExplorerUrl(chainId, address);
  const actionClass = onMenuAction ? "menu-item" : "side-icon";
  const role = onMenuAction ? "menuitem" : undefined;

  const copyAddress = async () => {
    onMenuAction?.();
    try {
      await navigator.clipboard.writeText(address);
      toast.success(t("合约地址已复制"));
    } catch {
      toast.error(t("复制失败，请手动选择合约地址复制"));
    }
  };

  const copyButton = (
    <button
      type="button"
      onClick={copyAddress}
      className={addressClassName ? `min-w-0 cursor-pointer text-left hover:underline focus-visible:outline-2 focus-visible:outline-[var(--terminal-blue)] ${addressClassName}` : actionClass}
      role={role}
      aria-label={addressClassName ? `${t("复制合约地址")} ${address}` : t("复制合约地址")}
      title={addressClassName ? address : undefined}
      data-tooltip={onMenuAction || addressClassName ? undefined : t("复制合约地址")}
    >
      {addressClassName ? address : <Copy size={14} aria-hidden="true" />}
      {onMenuAction && t("复制合约地址")}
    </button>
  );

  const actions = (
    <>
      {addressClassName && copyButton}
      {explorerUrl && (
        <a
          href={explorerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={addressClassName ? `${actionClass} shrink-0` : actionClass}
          role={role}
          onClick={onMenuAction}
          aria-label={t("前往区块浏览器")}
          data-tooltip={onMenuAction ? undefined : t("前往区块浏览器")}
        >
          <ExternalLink size={14} aria-hidden="true" />
          {onMenuAction && t("前往区块浏览器")}
        </a>
      )}
      {!addressClassName && copyButton}
    </>
  );

  return onMenuAction || addressClassName ? actions : <div className="flex shrink-0 items-center">{actions}</div>;
}
