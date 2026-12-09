"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { getContractExplorerUrl, getTransactionExplorerUrl } from "@/lib/transaction-explorers";

export default function ExplorerReference({ value, chainId, kind, abbreviated = false }: {
  value: string;
  chainId: number;
  kind: "address" | "transaction";
  abbreviated?: boolean;
}) {
  const { t } = useLanguage();
  const isAddress = kind === "address";
  const explorerUrl = isAddress ? getContractExplorerUrl(chainId, value) : getTransactionExplorerUrl(chainId, value);
  const text = abbreviated ? `${value.slice(0, 10)}…${value.slice(-8)}` : value;
  const copyLabel = t(isAddress ? "复制合约地址" : "复制交易哈希");

  const copyValue = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t(isAddress ? "合约地址已复制" : "交易哈希已复制"));
    } catch {
      toast.error(t(isAddress ? "复制失败，请手动选择合约地址复制" : "复制失败，请手动选择哈希复制"));
    }
  };

  return (
    <span className="inline-flex max-w-full items-center gap-1 align-middle font-mono">
      {explorerUrl ? (
        <a
          href={explorerUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={abbreviated ? value : undefined}
          data-tooltip={t(isAddress ? "前往区块浏览器" : "查看交易")}
          className="min-w-0 break-all text-[var(--terminal-blue)] underline decoration-[var(--terminal-blue)]/40 underline-offset-2 hover:decoration-[var(--terminal-blue)] focus-visible:outline-2 focus-visible:outline-[var(--terminal-blue)]"
        >
          {text}
        </a>
      ) : (
        <span className="min-w-0 break-all" title={abbreviated ? value : undefined}>{text}</span>
      )}
      <button type="button" onClick={copyValue} className="side-icon shrink-0" aria-label={copyLabel} data-tooltip={copyLabel}>
        <Copy size={14} aria-hidden="true" />
      </button>
    </span>
  );
}
