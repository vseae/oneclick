"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { useAccount } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileCode2 } from "lucide-react";
import Header from "@/components/layout/Header";
import SideNav from "@/components/layout/SideNav";
import ToolPanel from "@/components/layout/ToolPanel";
import type { InteractionPanelState } from "@/components/interact/ContractInteractView";
import { SUPPORTED_CHAINS } from "@/lib/chains";
import { catalogNetworksKey, contractKeys, historyKeys, useCatalogNetworks, useContracts } from "@/lib/queries";
import { getContractById } from "@/lib/local-store";
import { validateWriteDraft, type AgentInteractionDraft, type ContractReference } from "@/lib/agent/contracts";
import type { ContractRecord } from "@/lib/types";

const ContractInteractView = dynamic(() => import("@/components/interact/ContractInteractView"), { ssr: false });
const WorkspaceAgent = dynamic(() => import("@/components/agent/WorkspaceAgent"), { ssr: false });
const HistoryView = dynamic(() => import("@/components/history/HistoryView"), { ssr: false });

/** Keep a bounded number of panels mounted so switching contracts preserves in-session state. */
const MAX_OPEN_PANELS = 8;

function getContractTargetKey(contract: ContractRecord) {
  return `${contract.chainId}:${contract.address.toLowerCase()}`;
}

export default function Home() {
  const { t } = useLanguage();
  const { isConnected, chainId: accountChainId } = useAccount();
  const walletChainId = isConnected ? accountChainId : undefined;
  const liveWalletChainId = useRef(walletChainId);
  useEffect(() => { liveWalletChainId.current = walletChainId; }, [walletChainId]);
  const [catalogChainId, setCatalogChainId] = useState<number>();
  const { data: savedChainIds, isPending: networksPending } = useCatalogNetworks(!walletChainId);
  const chainId = walletChainId ?? catalogChainId ?? savedChainIds?.[0] ?? (networksPending ? undefined : SUPPORTED_CHAINS[0].id);
  if (chainId !== undefined && chainId !== catalogChainId) {
    setCatalogChainId(chainId);
  }
  const queryClient = useQueryClient();
  const { data: contracts = [], error: contractsError, isPending: contractsPending } = useContracts(chainId);

  const [currentContractId, setCurrentContractId] = useState<number | null>(null);
  const [openPanelIds, setOpenPanelIds] = useState<number[]>([]);
  const [panelStates, setPanelStates] = useState<Record<string, InteractionPanelState>>({});
  const [draftRevisions, setDraftRevisions] = useState<Record<string, number>>({});

  const handlePanelStateChange = useCallback((
    contract: ContractRecord,
    update: (current: InteractionPanelState) => InteractionPanelState,
  ) => {
    const key = getContractTargetKey(contract);
    setPanelStates((current) => ({ ...current, [key]: update(current[key] ?? {}) }));
  }, []);

  useEffect(() => {
    if (contractsError) {
      toast.error(t("获取合约失败"));
    }
  }, [contractsError, t]);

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
    // Imports can span networks, and edits also update the saved System Log entries.
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: contractKeys.all }),
      queryClient.invalidateQueries({ queryKey: historyKeys.all }),
      queryClient.invalidateQueries({ queryKey: catalogNetworksKey }),
    ]);
  }, [queryClient]);

  const handleHistoryUpdate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: historyKeys.byChain(chainId) });
  }, [queryClient, chainId]);

  const handleAgentOpen = useCallback(async (target: ContractReference, draft?: AgentInteractionDraft) => {
    const record = await getContractById(target.id);
    if (!record || record.chainId !== target.chainId || record.address.toLowerCase() !== target.address.toLowerCase()) {
      throw new Error(t("合约已更改，请让助手重新查询。"));
    }
    const walletChain = liveWalletChainId.current;
    if (walletChain && walletChain !== record.chainId) {
      const network = SUPPORTED_CHAINS.find(({ id }) => id === record.chainId)?.name ?? record.chainId;
      throw new Error(t("请先将钱包切换到 {0}。", network));
    }
    if (draft) {
      const signature = validateWriteDraft(record.abi, draft);
      const key = getContractTargetKey(record);
      handlePanelStateChange(record, (previous) => ({
        ...previous,
        activeTab: "write",
        methodSearch: "",
        methods: { ...previous.methods, [signature]: { expanded: true, params: draft.params, valueInput: draft.valueInput } },
      }));
      setDraftRevisions((previous) => ({ ...previous, [key]: (previous[key] ?? 0) + 1 }));
    }
    if (!walletChain) setCatalogChainId(record.chainId);
    queryClient.setQueryData<ContractRecord[]>(contractKeys.byChain(record.chainId), (current) => {
      if (!current) return undefined;
      return current.some(({ id }) => id === record.id)
        ? current.map((item) => item.id === record.id ? record : item)
        : [record, ...current];
    });
    void queryClient.invalidateQueries({ queryKey: contractKeys.byChain(record.chainId) });
    handleSelectContract(record);
  }, [handlePanelStateChange, handleSelectContract, queryClient, t]);

  return (
    <div className="min-h-dvh bg-[var(--terminal-bg)] text-[var(--terminal-text)]">
      <Header />
      <SideNav
        contracts={contracts}
        currentChainId={chainId}
        savedChainIds={savedChainIds}
        onChangeChainId={walletChainId ? undefined : setCatalogChainId}
        currentContractId={visibleCurrentContract?.id ?? null}
        isLoading={contractsPending}
        hasError={Boolean(contractsError)}
        onSelectContract={handleSelectContract}
        onDeleteContracts={handleDeleteContracts}
        onCatalogChanged={handleCatalogChanged}
      />

      <main className="terminal-workspace">
        <div className="terminal-main-grid">
          <div className="terminal-main-contract min-w-0">
            {visiblePanelIds.map((id) => {
              const contract = contractById.get(id);
              if (!contract) return null;
              const isCurrent = visibleCurrentContract?.id === id;
              const targetKey = getContractTargetKey(contract);
              return (
                <div key={`${id}:${targetKey}`} className={isCurrent ? "" : "hidden"} aria-hidden={!isCurrent}>
                  <ContractInteractView
                    key={draftRevisions[targetKey] ?? 0}
                    contract={contract}
                    isCurrent={isCurrent}
                    panelState={panelStates[targetKey]}
                    onPanelStateChange={handlePanelStateChange}
                    onClose={handleClosePanel}
                    onHistoryUpdate={handleHistoryUpdate}
                  />
                </div>
              );
            })}
            {!visibleCurrentContract && (
              <section className="terminal-card" aria-labelledby="contract-workspace-title">
                <div className="terminal-panel-header">
                  <h2 id="contract-workspace-title" className="terminal-section-title">{t("合约交互")}</h2>
                </div>
                <div className="flex min-h-56 flex-col items-center justify-center px-5 py-12 text-center md:min-h-72">
                  <div className="mb-4 grid size-12 place-items-center rounded-xl bg-[var(--terminal-fill-strong)] text-[var(--terminal-text-secondary)]">
                    <FileCode2 size={23} strokeWidth={1.7} aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-semibold">{t("选择一个合约")}</h3>
                  <p className="mt-1.5 text-[13px] text-[var(--terminal-text-secondary)]">{t("从合约目录打开合约，查看并调用它的函数。")}</p>
                </div>
              </section>
            )}
          </div>

          <div className="terminal-main-tools min-w-0">
            <ToolPanel />
          </div>

          {chainId !== undefined && (
            <div className="terminal-main-logs min-w-0">
              <HistoryView chainId={chainId} />
            </div>
          )}
        </div>
      </main>
      <WorkspaceAgent
        chainId={chainId}
        currentContract={visibleCurrentContract}
        onOpenContract={handleAgentOpen}
        onWorkspaceChanged={handleCatalogChanged}
      />
    </div>
  );
}
