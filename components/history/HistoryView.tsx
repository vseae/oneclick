"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { useState, useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { clearHistory as clearLocalHistory, type LocalHistoryRecord } from "@/lib/local-store";
import { historyKeys, useHistory } from "@/lib/queries";
import { Trash2, Clock, CircleCheckIcon } from "lucide-react";
import ValueDisplay from "@/components/ValueDisplay";
import { formatNativeAmount } from "@/lib/native-currency";
import ValueDecimalsControl from "@/components/ValueDecimalsControl";
import ExplorerReference from "@/components/ExplorerReference";

export default function HistoryView({ chainId }: { chainId: number }) {
  const { locale, t } = useLanguage();
  const queryClient = useQueryClient();
  const { data: history = [], isPending, error } = useHistory(chainId);
  const [methodFilter, setMethodFilter] = useState<"all" | "read" | "write">("all");

  useEffect(() => {
    if (error) {
      console.error("获取历史失败:", error);
      toast.error(t("获取历史记录失败"));
    }
  }, [error, t]);

  const clearHistory = async () => {
    if (!confirm(t("确定清空当前网络历史记录？"))) return;
    try {
      await clearLocalHistory(undefined, chainId);
      queryClient.setQueryData<LocalHistoryRecord[]>(historyKeys.byChain(chainId), []);
      toast.success(t("历史记录已清空"));
    } catch {
      toast.error(t("清空失败"));
    }
  };

  const filteredHistory = useMemo(() => {
    return history.filter((item) => {
      if (methodFilter !== "all" && item.methodType !== methodFilter) return false;
      return true;
    });
  }, [history, methodFilter]);

  const formatTime = (timestamp: string) => {
    try {
      return new Intl.DateTimeFormat(locale, {
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
      }).format(new Date(timestamp));
    } catch { return timestamp; }
  };

  if (isPending) {
    return (
      <div
        id="system-logs"
        role="region"
        aria-label={t("系统日志")}
        className="terminal-card flex scroll-mt-20 items-center justify-center p-10"
        aria-live="polite"
      >
        <div className="w-6 h-6 border-2 border-[var(--terminal-blue)] border-t-transparent rounded-full animate-spin" role="status">
          <span className="sr-only">{t("加载中…")}</span>
        </div>
      </div>
    );
  }

  return (
    <section
      id="system-logs"
      role="region"
      aria-label={t("系统日志")}
      className="terminal-card scroll-mt-20"
    >
      <div className="terminal-panel-header flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="terminal-section-title">{t("日志")}</h2>
          <div
            role="group"
            aria-label={t("日志筛选")}
            className="terminal-segment"
          >
            {(["all", "read", "write"] as const).map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={methodFilter === type}
                onClick={() => setMethodFilter(type)}
                data-active={methodFilter === type}
                className="terminal-segment-item"
              >
                {type === "all" ? t("全部") : type === "read" ? t("读取") : t("写入")}
              </button>
            ))}
          </div>
        </div>
        <div className="ml-auto flex max-w-full items-center gap-1.5">
          <ValueDecimalsControl />
          {history.length > 0 && (
            <button type="button" onClick={clearHistory} className="terminal-btn terminal-btn-secondary terminal-btn-icon size-9" aria-label={t("清空日志")} data-tooltip={t("清空日志")}>
              <Trash2 size={16} className="text-[var(--terminal-red)]" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div
        className={
          history.length > 0
            ? "terminal-scroll max-h-[460px] overflow-y-auto p-1"
            : "p-1"
        }
      >
        {history.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <Clock size={18} className="mx-auto mb-2 text-[var(--terminal-text-secondary)]" aria-hidden="true" />
            <p className="text-[13px] font-medium">{t("暂无日志")}</p>
            <p className="mt-1 text-[12px] text-[var(--terminal-text-secondary)]">{t("调用合约函数后，结果会显示在这里。")}</p>
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-[13px] text-[var(--terminal-text-secondary)]">{t("没有符合筛选条件的日志")}</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--terminal-separator)]">
            {filteredHistory.map((item) => {
              const isConfirmed = item.methodType === "write" &&
                /^(?:✅ )?Transaction confirmed! Gas used: \d+$/.test(item.result ?? "");

              return (
                <div key={item.id} className="p-4 transition-colors hover:bg-[var(--terminal-hover)]">
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[14px] font-medium truncate">{item.contractName}</span>
                      <span className="shrink-0 rounded bg-[var(--terminal-fill-strong)] px-1.5 py-0.5 text-[11px] text-[var(--terminal-text-secondary)]">
                        {item.methodType === "read" ? t("读取") : t("写入")}
                      </span>
                    </div>
                    <span className="text-[12px] text-[var(--terminal-text-secondary)] tabular-nums shrink-0 ml-2">
                      {formatTime(item.timestamp)}
                    </span>
                  </div>
                  <p className="mb-1 truncate font-mono text-[13px] text-[var(--terminal-text-secondary)]">{item.methodName}</p>
                  {item.params.length > 0 && (
                    <p className="truncate text-[12px] text-[var(--terminal-text-secondary)]">{t("参数：")}{JSON.stringify(item.params)}</p>
                  )}
                  {item.value && (
                    <p className="text-[12px] text-[var(--terminal-text-secondary)]">
                      {t("金额：")}{formatNativeAmount(BigInt(item.value), item.chainId, t)}
                      <span className="ml-1 font-mono opacity-60">({item.value} {t("最小单位)")}</span>
                    </p>
                  )}
                  {item.result && (
                    <div className="mt-1 text-[12px] text-[var(--terminal-green)] break-all">
                      {t("结果：")}
                      {isConfirmed && <CircleCheckIcon className="mx-1 inline-block size-3.5 align-text-bottom" aria-hidden="true" />}
                      <ValueDisplay value={isConfirmed ? item.result.replace(/^✅ /, "") : item.result} />
                    </div>
                  )}
                  {item.error && (
                    <p className="mt-1 break-all text-[12px] text-[var(--terminal-red)]">{t("错误：")}{t(item.error)}</p>
                  )}
                  {item.txHash && (
                    <div className="text-[12px] font-mono text-[var(--terminal-text-secondary)] mt-1">
                      {t("Tx:")} <ExplorerReference kind="transaction" value={item.txHash} chainId={item.chainId} abbreviated />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
