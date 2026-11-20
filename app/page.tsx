"use client";

import { useState, useCallback, useEffect, useMemo, memo } from "react";
import dynamic from "next/dynamic";
import { useAccount } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plug } from "lucide-react";
import Header from "@/components/layout/Header";
import SideNav from "@/components/layout/SideNav";
import ToolPanel from "@/components/layout/ToolPanel";
import type { InteractionPanelState } from "@/components/interact/ContractInteractView";
import { contractKeys, historyKeys, useContracts } from "@/lib/queries";
import type { ContractRecord } from "@/lib/types";

const ContractInteractView = dynamic(() => import("@/components/interact/ContractInteractView"), { ssr: false });
const HistoryView = dynamic(() => import("@/components/history/HistoryView"), { ssr: false });

/** Keep a bounded number of panels mounted so switching contracts preserves in-session state. */
const MAX_OPEN_PANELS = 8;

function getContractTargetKey(contract: ContractRecord) {
  return `${contract.chainId}:${contract.address.toLowerCase()}`;
}

const EmptyState = memo(function EmptyState({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle: string }) {
  return (
    <div className="terminal-card bg-[var(--terminal-card)]">
      <div className="flex flex-col items-center justify-center py-14">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--terminal-separator)] bg-[var(--terminal-fill)]">
          {icon}
        </div>
        <h3 className="mb-1 text-[14px] font-medium tracking-[0.01em] text-[var(--terminal-text)]">{title}</h3>
        <p className="text-[12px] font-normal text-[var(--terminal-text-secondary)]">{subtitle}</p>
      </div>
    </div>
  );
});

export default function Home() {
  const { isConnected, chainId } = useAccount();
  const queryClient = useQueryClient();
  const { data: contracts = [], error: contractsError, isPending: contractsPending } = useContracts(chainId);

  const [currentContractId, setCurrentContractId] = useState<number | null>(null);
  const [openPanelIds, setOpenPanelIds] = useState<number[]>([]);
  const [panelStates, setPanelStates] = useState<Record<string, InteractionPanelState>>({});

  const handlePanelStateChange = useCallback((
    contract: ContractRecord,
    update: (current: InteractionPanelState) => InteractionPanelState,
  ) => {
    const key = getContractTargetKey(contract);
    setPanelStates((current) => ({ ...current, [key]: update(current[key] ?? {}) }));
  }, []);

  useEffect(() => {
    if (contractsError) {
      toast.error("获取合约失败");
    }
  }, [contractsError]);

  const contractById = useMemo(
    () => new Map(contracts.map((contract) => [contract.id, contract])),
    [contracts]
  );

  // The panel always reads the latest catalog entry, so edits/imports are reflected
  // without duplicating contract snapshots in page state.
  const visibleCurrentContract = currentContractId === null
    ? null
    : contractById.get(currentContractId) ?? null;

  const visiblePanelIds = useMemo(
    () => openPanelIds.filter((id) => contractById.has(id)),
    [openPanelIds, contractById]
  );

  const handleSelectContract = useCallback((contract: ContractRecord) => {
    setOpenPanelIds((current) => {
      const next = current.filter((id) => id !== contract.id);
      next.push(contract.id);
      return next.slice(-MAX_OPEN_PANELS);
    });
    setCurrentContractId(contract.id);
  }, []);

  const handleClosePanel = useCallback(() => {
    setCurrentContractId(null);
  }, []);

  const handleDeleteContracts = useCallback((ids: number[]) => {
    const deletedIds = new Set(ids);
    queryClient.setQueryData<ContractRecord[]>(
      contractKeys.byChain(chainId),
      (current) => current?.filter((contract) => !deletedIds.has(contract.id))
    );
    setOpenPanelIds((current) => current.filter((panelId) => !deletedIds.has(panelId)));
    setCurrentContractId((current) => (current !== null && deletedIds.has(current) ? null : current));
    void queryClient.invalidateQueries({ queryKey: historyKeys.byChain(chainId) });
  }, [queryClient, chainId]);

  const handleCatalogChanged = useCallback(async () => {
    // Editing/upserting a contract also syncs the denormalized name/address on
    // its System Log rows, so refresh both queries together.
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: contractKeys.byChain(chainId) }),
      queryClient.invalidateQueries({ queryKey: historyKeys.byChain(chainId) }),
    ]);
  }, [queryClient, chainId]);

  const handleHistoryUpdate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: historyKeys.byChain(chainId) });
  }, [queryClient, chainId]);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[var(--terminal-bg)] text-[var(--terminal-text)]">
      <Header />
      <SideNav
        contracts={contracts}
        currentChainId={chainId}
        currentContractId={visibleCurrentContract?.id ?? null}
        isLoading={contractsPending && typeof chainId === "number"}
        hasError={Boolean(contractsError)}
        onSelectContract={handleSelectContract}
        onDeleteContracts={handleDeleteContracts}
        onCatalogChanged={handleCatalogChanged}
      />

      <main className="min-w-0 pt-14 md:pl-64">
        <div className="space-y-2 p-2 md:p-3">
          <div className="terminal-main-grid">
            <div className="terminal-main-contract min-w-0">
              {!isConnected ? (
                <EmptyState
                  icon={<Plug size={24} className="text-[var(--terminal-text-secondary)]" />}
                  title="Connect Wallet"
                  subtitle="请连接钱包后加载合约面板与历史记录"
                />
              ) : (
                <>
                  {visiblePanelIds.map((id) => {
                    const contract = contractById.get(id);
                    if (!contract) return null;
                    const isCurrent = visibleCurrentContract?.id === id;
                    const targetKey = getContractTargetKey(contract);
                    return (
                      <div key={`${id}:${targetKey}`} className={isCurrent ? "" : "hidden"} aria-hidden={!isCurrent}>
                        <ContractInteractView
                          contract={contract}
                          panelState={panelStates[targetKey]}
                          onPanelStateChange={handlePanelStateChange}
                          onClose={handleClosePanel}
                          onHistoryUpdate={handleHistoryUpdate}
                        />
                      </div>
                    );
                  })}
                  {!visibleCurrentContract && (
                    <EmptyState
                      icon={<Plug size={24} className="text-[var(--terminal-text-secondary)]" />}
                      title="Select Contract"
                      subtitle="请从左侧合约列表选择一个合约以打开交互面板"
                    />
                  )}
                </>
              )}
            </div>

            <div className="terminal-main-tools min-w-0">
              <ToolPanel />
            </div>

            {isConnected && (
              <div className="terminal-main-logs min-w-0">
                <HistoryView />
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
