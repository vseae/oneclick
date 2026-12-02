"use client";

import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { getContractExplorerUrl } from "@/lib/transaction-explorers";

export default function ContractAddressActions({ address, chainId }: { address: string; chainId: number }) {
  const explorerUrl = getContractExplorerUrl(chainId, address);

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address);
      toast.success("合约地址已复制");
    } catch {
      toast.error("复制失败，请手动选择合约地址复制");
    }
  };

  return (
    <div className="flex shrink-0 items-center">
      {explorerUrl && (
        <a
          href={explorerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="side-icon"
          aria-label="前往区块浏览器"
          data-tooltip="前往区块浏览器"
        >
          <ExternalLink size={13} aria-hidden="true" />
        </a>
      )}
      <button type="button" onClick={copyAddress} className="side-icon" aria-label="复制合约地址" data-tooltip="复制合约地址">
        <Copy size={13} aria-hidden="true" />
      </button>
    </div>
  );
}
