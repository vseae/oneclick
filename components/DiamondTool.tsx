"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Search } from "lucide-react";
import { isAddress, type Hex } from "viem";
import { useChainId } from "wagmi";
import ToolHeader from "@/components/tools/ToolHeader";
import { createDiamondClient, getFacetMethods, inspectDiamond } from "@/lib/diamond";
import { useContracts, useDiamondFacetNames } from "@/lib/queries";
import type { ContractRecord } from "@/lib/types";
import { chains } from "@/lib/wagmi-config";

type Inspection = NonNullable<Awaited<ReturnType<typeof inspectDiamond>>>;

function FacetResult({ address, name, selectors, facet, diamond }: {
  address: string;
  name?: string;
  selectors: readonly Hex[];
  facet?: ContractRecord;
  diamond: ContractRecord;
}) {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const facetName = name ?? facet?.name;

  return (
    <details
      name="diamond-facets"
      className="group rounded-xl border border-[var(--terminal-separator)]"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-start gap-2 rounded-xl p-3 hover:bg-[var(--terminal-fill)] [&::-webkit-details-marker]:hidden">
        <ChevronRight size={14} aria-hidden="true" className="mt-0.5 shrink-0 transition-transform group-open:rotate-90" />
        <span className="min-w-0 flex-1">
          {facetName && <span className="block break-all text-sm font-medium">{facetName}</span>}
          <code className="block break-all text-xs">{address}</code>
        </span>
        <span className="shrink-0 text-xs text-[var(--terminal-text-secondary)]">{selectors.length} {t("个方法")}</span>
      </summary>
      {expanded && selectors.length > 0 && (
        <div className="border-t border-[var(--terminal-separator)] px-3">
          <ul className="divide-y divide-[var(--terminal-separator)]">
            {getFacetMethods(selectors, facet?.abi, diamond.id === facet?.id ? undefined : diamond.abi).map(({ selector, signature }) => (
              <li key={selector} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-xs">
                <code className="min-w-0 break-all">{selector}</code>
                <span className="min-w-0 break-all text-[var(--terminal-text-secondary)]">
                  {signature ? <code>{signature}</code> : t("本地 ABI 未匹配")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}

export default function DiamondTool() {
  const { t } = useLanguage();
  const currentChainId = useChainId();
  const [chainId, setChainId] = useState<number>(currentChainId);
  const chain = chains.find((item) => item.id === chainId) ?? chains[0];
  const [selectedAddress, setSelectedAddress] = useState("");
  const { data: catalog = [], isPending: isCatalogPending, isError: isCatalogError } = useContracts(chain.id);
  const contractsByAddress = new Map(catalog.map((contract) => [contract.address.toLowerCase(), contract]));
  const addresses = [...contractsByAddress.keys()].filter((address) => isAddress(address)).sort();
  const detection = useQuery({
    queryKey: ["diamond-detection", chain.id, addresses],
    enabled: addresses.length > 0,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }) => {
      const client = createDiamondClient(chain);
      const blockNumber = await client.getBlockNumber({ cacheTime: 0 });
      const matches: Record<string, Inspection> = {};
      let failures = 0;
      for (let index = 0; index < addresses.length; index += 8) {
        signal.throwIfAborted();
        const group = addresses.slice(index, index + 8);
        const inspections = await Promise.allSettled(group.map((address) => inspectDiamond(client, address, blockNumber)));
        inspections.forEach((result, index) => {
          if (result.status === "rejected") failures++;
          else if (result.value) matches[group[index]] = result.value;
        });
      }
      return { matches, failures };
    },
  });
  const matches = detection.data?.matches;
  const diamonds = catalog.filter((contract) => matches?.[contract.address.toLowerCase()]);
  const diamond = diamonds.find((contract) => contract.address.toLowerCase() === selectedAddress);
  const inspection = diamond && matches?.[selectedAddress];
  const facets = inspection?.facets;
  const failures = detection.data?.failures ?? 0;
  const facetNames = useDiamondFacetNames(chain.id, facets);

  return (
    <div className="terminal-card">
      <ToolHeader title={t("Diamond 解析")} subtitle={t("查询 ERC‑2535 Diamond 的 Facet 地址与方法")} />
      <div className="terminal-panel-body space-y-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <label className="grid gap-1.5 text-xs">
            {t("网络")}<select
              className="terminal-input"
              value={chain.id}
              onChange={(event) => {
                setChainId(Number(event.target.value));
                setSelectedAddress("");
              }}
            >
              {chains.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <button
            type="button"
            className="terminal-btn terminal-btn-secondary h-10 disabled:opacity-60"
            disabled={!addresses.length || detection.isFetching}
            onClick={() => void detection.refetch()}
          >
            <Search size={14} aria-hidden="true" />
            {detection.isFetching ? t("检测中…") : t("重新检测")}
          </button>
          <label className="col-span-2 grid gap-1.5 text-xs">
            {t("本地 Diamond 合约")}<select
              className="terminal-input"
              value={diamond ? selectedAddress : ""}
              disabled={!diamonds.length}
              onChange={(event) => setSelectedAddress(event.target.value)}
            >
              <option value="">{t("请选择 Diamond 合约")}</option>
              {diamonds.map(({ id, name, address }) => (
                <option key={id} value={address.toLowerCase()}>{name} · {address}</option>
              ))}
            </select>
          </label>
        </div>

        {isCatalogPending && <p role="status" className="text-xs">{t("正在读取本地合约…")}</p>}
        {isCatalogError && <p role="alert" className="text-xs text-[var(--terminal-red)]">{t("无法读取本地合约目录")}</p>}
        {detection.isError && <p role="alert" className="text-xs text-[var(--terminal-red)]">{t("网络检测失败，请重试")}</p>}
        {failures > 0 && <p role="status" className="text-xs">{failures} {t("个合约检测失败，可以重新检测")}</p>}
        {!isCatalogPending && !isCatalogError && !addresses.length && <p className="text-xs">{t("当前网络还没有已导入的合约")}</p>}
        {detection.isSuccess && !detection.isFetching && !diamonds.length && failures < addresses.length && (
          <p className="text-xs">{t("当前网络的本地合约中未识别到 Diamond")}</p>
        )}
        {diamond && facets && facetNames.isPending && (
          <p role="status" className="text-xs text-[var(--terminal-text-secondary)]">{t("正在从 Etherscan 获取 Facet 名称…")}</p>
        )}
        {diamond && facets && !facetNames.isPending && (
          <section key={diamond.id} className="space-y-2" aria-label={t("Facet 解析结果")}>
            <p role="status" className="text-xs text-[var(--terminal-text-secondary)]">
              {facets.length} {t("个 Facet ·")} {facets.reduce((total, facet) => total + facet.functionSelectors.length, 0)} {t("个方法")}</p>
            {facets.map(({ facetAddress, functionSelectors }) => (
              <FacetResult
                key={facetAddress}
                address={facetAddress}
                name={facetNames.data?.[facetAddress.toLowerCase()]}
                selectors={functionSelectors}
                facet={contractsByAddress.get(facetAddress.toLowerCase())}
                diamond={diamond}
              />
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
