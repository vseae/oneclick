"use client";

import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { encodeFunctionData, type AbiFunction, type PublicClient } from "viem";
import ValueDisplay from "@/components/ValueDisplay";
import { useLanguage } from "@/contexts/LanguageContext";
import { abiSelector, abiSignature } from "@/lib/abi";
import { executeAggregate } from "@/lib/batch-read";
import type { ContractRecord } from "@/lib/types";

export default function ContractData({ client, contract, methods, visibleMethods, isCurrent }: {
  client: PublicClient;
  contract: ContractRecord;
  methods: AbiFunction[];
  visibleMethods: AbiFunction[];
  isCurrent: boolean;
}) {
  const { locale, t } = useLanguage();
  const address = contract.address.toLowerCase();
  const batch = useQuery({
    queryKey: ["contract-data", contract.chainId, address, methods, locale],
    enabled: isCurrent,
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () => executeAggregate(t, client, contract.chainId, methods.map((method) => ({
      key: abiSignature(method),
      label: method.name,
      target: address,
      abi: [method],
      fragment: method,
      args: [],
      callData: encodeFunctionData({ abi: [method], functionName: method.name }),
    })), { replayFailures: false }),
  });

  if (!visibleMethods.length) return null;

  const results = new Map(batch.data?.map((result) => [result.key, result]));
  return (
    <section className="divide-y divide-[var(--terminal-separator)]" aria-busy={batch.isFetching}>
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--terminal-fill)] px-3 py-2">
        <h3 className="text-[13px] font-medium">{t("合约数据")}</h3>
        <button
          type="button"
          className="terminal-btn terminal-btn-secondary h-8 gap-1.5 px-2 text-[11px]"
          onClick={() => void batch.refetch()}
          disabled={batch.isFetching}
        >
          <RefreshCw size={13} aria-hidden="true" />
          {batch.isFetching ? t("读取中…") : t("批量读取")}
        </button>
      </div>
      {batch.isError && (
        <p role="status" className="break-all px-3 py-2 text-[12px] text-[var(--terminal-red)]">
          {t("批量读取失败：{0}", batch.error.message)}
        </p>
      )}
      <dl className="divide-y divide-[var(--terminal-separator)]">
        {visibleMethods.map((method) => {
          const signature = abiSignature(method);
          const result = results.get(signature);
          return (
            <div key={signature} className="grid gap-1.5 px-3 py-2.5 text-[12px] sm:grid-cols-2 sm:gap-3">
              <dt className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 font-mono">
                <span className="break-all" title={signature}>{method.name}</span>
                <span className="terminal-badge text-[var(--terminal-text-secondary)]">{abiSelector(method)}</span>
              </dt>
              <dd className="min-w-0 break-all">
                {result?.success ? <ValueDisplay value={result.value === "" ? '""' : result.value ?? "—"} /> : (
                  <span className={result?.error ? "text-[var(--terminal-red)]" : "text-[var(--terminal-text-secondary)]"}>
                    {result?.error ?? "—"}
                  </span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
