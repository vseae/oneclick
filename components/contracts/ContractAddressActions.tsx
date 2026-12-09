"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { getContractExplorerUrl } from "@/lib/transaction-explorers";

export default function ContractAddressActions({ address, chainId, onMenuAction }: {
  address: string;
  chainId: number;
  onMenuAction?: () => void;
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
      className={actionClass}
      role={role}
      aria-label={t("复制合约地址")}
      data-tooltip={onMenuAction ? undefined : t("复制合约地址")}
    >
      <Copy size={14} aria-hidden="true" />
      {onMenuAction && t("复制合约地址")}
    </button>
  );

  const actions = (
    <>
      {explorerUrl && (
        <a
          href={explorerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={actionClass}
          role={role}
          onClick={onMenuAction}
          aria-label={t("前往区块浏览器")}
          data-tooltip={onMenuAction ? undefined : t("前往区块浏览器")}
        >
          <ExternalLink size={14} aria-hidden="true" />
          {onMenuAction && t("前往区块浏览器")}
        </a>
      )}
      {copyButton}
    </>
  );

  return onMenuAction ? actions : <div className="flex shrink-0 items-center">{actions}</div>;
}
