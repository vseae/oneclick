"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { memo, useId, useState, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { encodeFunctionData, formatUnits, isAddress, type AbiFunction, type Address, type Hex } from "viem";
import { abiSelector, abiSignature, functionAbi, normalizeAbi, parameterType } from "@/lib/abi";
import { useAccount } from "wagmi";
import { toast } from "sonner";
import { useSpring, animated } from "react-spring";
import {
  AlertTriangle,
  BookOpen,
  Send,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  X,
  Fuel,
  Search,
  FlaskConical,
  ScrollText,
} from "lucide-react";
import {
  formatResult,
  isReadMethod,
  isWriteMethod,
  isPayableMethod,
  getReadableContractError,
  parseMethodParams,
} from "@/lib/contract-utils";
import { parseAmount } from "@/lib/convert";
import { createDiamondClient, inspectDiamond } from "@/lib/diamond";
import { formatNativeAmount, getNativeChain, getNativeCurrency } from "@/lib/native-currency";
import AbiParamInput from "@/components/AbiParamInput";
import ContractAddressActions from "@/components/contracts/ContractAddressActions";
import ContractData from "@/components/interact/ContractData";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatValueForDecimals, useValueDecimals } from "@/lib/value-decimals";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { useWalletClients } from "@/lib/use-wallet-clients";
import { addHistory, lookupContractMetadata, updateHistory as updateLocalHistory } from "@/lib/local-store";
import { useDiamondFacetNames } from "@/lib/queries";
import { isMulticall3Supported } from "@/lib/multicall3";
import { getTransactionExplorers } from "@/lib/transaction-explorers";
import type { ContractRecord } from "@/lib/types";
import ValueDisplay from "@/components/ValueDisplay";
import ValueDecimalsControl from "@/components/ValueDecimalsControl";
import TransactionHash, { TransactionHashCopy } from "@/components/TransactionHash";

interface MethodFormState {
  expanded?: boolean;
  params?: string[];
  valueInput?: string;
}

export interface InteractionPanelState {
  activeTab?: "read" | "write";
  methodSearch?: string;
  methods?: Record<string, MethodFormState>;
}

interface ContractInteractViewProps {
  contract: ContractRecord;
  isCurrent: boolean;
  panelState?: InteractionPanelState;
  onPanelStateChange: (contract: ContractRecord, update: (current: InteractionPanelState) => InteractionPanelState) => void;
  onClose?: () => void;
  onHistoryUpdate?: () => void;
}

interface GasEstimate {
  gas: string;
  gasPrice: string;
  totalCost: string;
}

/** Optional transaction overrides collected by a method form. */
interface ExecuteOptions {
  /** Decimal smallest-unit amount; absent means no native currency is attached. */
  valueWei?: string;
  expectedAccount?: string;
}

interface SimulationResult {
  ok: boolean;
  message: string;
}

interface HistoryPayload {
  contractId: number;
  contractName: string;
  contractAddress: string;
  methodName: string;
  methodType: "read" | "write";
  params: unknown[];
  result?: string;
  error?: string;
  txHash?: string;
  /** Decimal wei string for payable writes. */
  value?: string;
  chainId: number;
}

function getMethodKey(method: AbiFunction) {
  return abiSelector(method);
}

function buildOverrides(options?: ExecuteOptions) {
  return options?.valueWei ? { value: BigInt(options.valueWei) } : {};
}

function MethodItem({
  method,
  facet,
  isWrite,
  onExecute,
  onEstimateGas,
  onSimulate,
  loading,
  result,
  transaction,
  contract,
  canInteract,
  onCheckWallet,
  formState,
  onFormStateChange,
}: {
  method: AbiFunction;
  facet?: { address: string; name?: string };
  isWrite: boolean;
  onExecute: (params: string[], options: ExecuteOptions) => void;
  onEstimateGas?: (params: string[], options: ExecuteOptions) => Promise<GasEstimate>;
  onSimulate?: (params: string[], options: ExecuteOptions) => Promise<SimulationResult>;
  loading: boolean;
  result?: string;
  transaction?: { hash: string; chainId: number };
  contract: ContractRecord;
  canInteract: boolean;
  onCheckWallet: (expectedAccount?: string) => Promise<string>;
  formState?: MethodFormState;
  onFormStateChange: (update: MethodFormState) => void;
}) {
  const { t } = useLanguage();
  const { expanded = false, valueInput = "" } = formState ?? {};
  const params = formState?.params ?? new Array<string>(method.inputs.length).fill("");
  const [gasEstimate, setGasEstimate] = useState<GasEstimate | null>(null);
  const [gasError, setGasError] = useState<string | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [showParamErrors, setShowParamErrors] = useState(false);
  const [pendingWrite, setPendingWrite] = useState<{ params: string[]; options: ExecuteOptions; parsed: unknown[]; error?: string } | null>(null);
  const [failedWrite, setFailedWrite] = useState<{ params: string[]; options: ExecuteOptions; parsed: unknown[]; error?: string } | null>(null);
  const revision = useRef(0);
  const decimals = useValueDecimals();
  const reducedMotion = useReducedMotion();
  const convertedResult = result ? formatValueForDecimals(result, decimals) : null;

  const payable = isPayableMethod(method);

  const currency = getNativeCurrency(contract.chainId);
  const valueText = valueInput.trim();
  const validNumber = /^(?:\d+(?:\.\d*)?|\.\d+|0x[0-9a-f]+)$/i.test(valueText);
  const unknownZero = /^(?:0+(?:\.0*)?|\.0+|0x0+)$/i.test(valueText);
  const valueParse = payable && valueText && currency && validNumber ? parseAmount(valueText, currency.decimals, t) : null;
  const valueError = !payable || !valueText ? null : !validNumber ? t("请输入有效的原生币金额") :
    !currency && !unknownZero ? t("此网络缺少原生币信息，不能发送非零金额") :
    valueParse && !valueParse.ok ? valueParse.error :
    valueParse?.ok && valueParse.value >= BigInt(2) ** BigInt(256) ? t("金额超出交易支持的范围") : null;

  const buildOptions = (): ExecuteOptions =>
    valueParse?.ok && valueParse.value > BigInt(0) ? { valueWei: valueParse.value.toString() } : {};

  const invalidate = () => {
    revision.current += 1;
    setPreflightError(null);
    setFailedWrite(null);
    setSimulation(null);
    setPendingWrite(null);
    setGasEstimate(null);
  };
  const updateParam = (index: number, value: string) => {
    const next = [...params];
    next[index] = value;
    onFormStateChange({ params: next });
    invalidate();
  };
  const validate = () => {
    setShowParamErrors(true);
    try { return parseMethodParams(method, params, t); }
    catch (error) { toast.error(error instanceof Error ? t(error.message) : t("参数无效")); return null; }
  };

  const busy = loading || simulating;

  /**
   * Copy the text shown in the result body: when a display precision is set the
   * human readable conversion is copied, otherwise the raw return value is.
   */
  const copyResult = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(convertedResult ?? result);
      toast.success(
        convertedResult !== null ? t("[COPIED] 已复制转换值") : t("[COPIED] 已复制原始值")
      );
    } catch {
      toast.error(t("[COPY_FAILED] 复制失败"));
    }
  };

  const handleEstimateGas = async () => {
    if (!onEstimateGas || !validate() || valueError) return;
    const currentRevision = revision.current;
    setEstimating(true);
    setGasEstimate(null);
    setGasError(null);
    try {
      const estimate = await onEstimateGas(params, buildOptions());
      if (revision.current === currentRevision) setGasEstimate(estimate);
    } catch (error) {
      if (revision.current === currentRevision) setGasError(error instanceof Error ? t(error.message) : t("Gas 估算失败"));
    } finally {
      setEstimating(false);
    }
  };

  const handleSimulate = async () => {
    if (!onSimulate || !validate() || valueError) return;
    const currentRevision = revision.current;
    setSimulating(true);
    setSimulation(null);
    setPreflightError(null);
    try {
      const result = await onSimulate(params, buildOptions());
      if (revision.current === currentRevision) setSimulation(result);
    } catch (error) {
      if (revision.current === currentRevision) {
        setSimulation({
          ok: false,
          message: error instanceof Error ? t(error.message) : t("预演失败"),
        });
      }
    } finally {
      setSimulating(false);
    }
  };

  const handleSend = async () => {
    const parsed = validate();
    if (!parsed || valueError || !onSimulate) return;
    const currentRevision = revision.current;
    const raw = [...params];
    const options = buildOptions();
    setPreflightError(null);
    setFailedWrite(null);
    setSimulation(null);
    setSimulating(true);
    try {
      const account = await onCheckWallet();
      const sim = await onSimulate(raw, options);
      await onCheckWallet(account);
      if (revision.current !== currentRevision) return;
      const snapshot = { params: raw, options: { ...options, expectedAccount: account }, parsed };
      if (!sim.ok) {
        setPreflightError(sim.message);
        setFailedWrite({ ...snapshot, error: sim.message });
        toast.error(t("预演失败，交易未发送"));
        return;
      }
      setSimulation(sim);
      setPendingWrite(snapshot);
    } catch (error) {
      toast.error(error instanceof Error ? t(error.message) : t("无法准备交易"));
    } finally {
      setSimulating(false);
    }
  };

  const contentSpring = useSpring({
    maxHeight: expanded ? 10000 : 0,
    opacity: expanded ? 1 : 0,
    config: { tension: 280, friction: 24 },
    immediate: reducedMotion,
  });

  return (
    <div className="overflow-hidden">
      <button
        type="button"
        className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-[var(--terminal-hover)] aria-expanded:bg-[var(--terminal-fill)] focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--terminal-blue)] sm:px-4"
        onClick={() => onFormStateChange({ expanded: !expanded })}
        aria-expanded={expanded}
        data-tooltip={`${expanded ? t("收起") : t("展开")} ${abiSignature(method)}`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-left">
          <span className="max-w-full break-all font-mono text-[13px] font-medium">{method.name}</span>
          <code className="rounded bg-[var(--terminal-fill-strong)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--terminal-text-secondary)]">
            {abiSelector(method)}
          </code>
          {method.inputs.length > 0 && (
            <span className="text-[11px] text-[var(--terminal-text-secondary)]">
              {method.inputs.length} {t("个参数")}</span>
          )}
          {payable && (
            <span className="rounded bg-[var(--terminal-orange)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[var(--terminal-orange)]">
              {t("可附带金额")}
            </span>
          )}
          {facet && (
            <span className="min-w-0 break-all text-[11px] text-[var(--terminal-text-secondary)]" title={facet.address}>
              {facet.name ?? <code>{facet.address}</code>}
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronUp size={16} className="shrink-0 text-[var(--terminal-text-secondary)]" aria-hidden="true" />
        ) : (
          <ChevronDown size={16} className="shrink-0 text-[var(--terminal-text-secondary)]" aria-hidden="true" />
        )}
      </button>

      <animated.div style={contentSpring} className="overflow-hidden bg-[var(--terminal-fill)]" inert={!expanded}>
        <div className="space-y-3 px-3 pt-2 pb-4 sm:px-4">
          {method.inputs.map((input, i) => (
            <AbiParamInput key={i} index={i} input={input} id={`${abiSelector(method)}-param-${i}`} value={params[i]} showError={showParamErrors} onChange={(value) => updateParam(i, value)} />
          ))}

          {payable && (
            <div>
              <label htmlFor={`${abiSelector(method)}-value`} className="block text-[12px] font-medium text-[var(--terminal-text-secondary)] mb-1">
                {t("Value")}<span className="ml-1 opacity-60">({currency ? currency.name ? `${currency.name} / ${currency.symbol}` : currency.symbol : t("币种未知")})</span>
              </label>
              <div className="terminal-prompt-wrap">
                <input
                  id={`${abiSelector(method)}-value`}
                  name={`${abiSelector(method)}-value`}
                  className="terminal-input font-mono text-[13px]"
                  placeholder="0.0"
                  inputMode="decimal"
                  value={valueInput}
                  onChange={(e) => { onFormStateChange({ valueInput: e.target.value }); invalidate(); }}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(valueError)}
                />
              </div>
              {valueError ? (
                <p className="mt-1 text-[11px] text-[var(--terminal-red)]" role="alert">
                  {valueError}
                </p>
              ) : (
                <p className="mt-1 text-[10px] text-[var(--terminal-text-secondary)]">
                  {t("payable 方法随交易附带的原生币，留空即为 0")}{valueParse?.ok && valueParse.value > BigInt(0)
                    ? t(" · {0} 最小单位", valueParse.value.toString())
                    : ""}
                </p>
              )}
            </div>
          )}

          {isWrite && onEstimateGas ? (
            <div className="flex flex-wrap gap-2">
              <button
                className="terminal-btn terminal-btn-secondary min-w-[104px] flex-1"
                onClick={handleEstimateGas}
                disabled={!canInteract || estimating || busy || Boolean(valueError)}
              >
                {estimating ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-[var(--terminal-text-secondary)] border-t-transparent rounded-full animate-spin" role="status" aria-label={t("估算中…")} />
                    {t("Estimating...")}
                  </span>
                ) : (
                  <><Fuel size={14} aria-hidden="true" /> {t("Estimate")}</>
                )}
              </button>
              <button
                className="terminal-btn terminal-btn-secondary min-w-[84px] flex-1"
                onClick={handleSimulate}
                disabled={!canInteract || busy || Boolean(valueError)}
              >
                {simulating ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-[var(--terminal-text-secondary)] border-t-transparent rounded-full animate-spin" role="status" aria-label={t("预演中…")} />
                    {t("预演中")}
                  </span>
                ) : (
                  <><FlaskConical size={14} aria-hidden="true" /> {t("预演")}</>
                )}
              </button>
              <button
                className="terminal-btn min-w-[110px] flex-1 bg-[var(--terminal-orange)] text-white disabled:opacity-50"
                onClick={handleSend}
                disabled={!canInteract || busy || Boolean(valueError)}
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" role="status" aria-label={t("执行中…")} />
                    {t("Executing...")}
                  </span>
                ) : (
                  <><Send size={14} aria-hidden="true" /> {t("Send Tx")}</>
                )}
              </button>
            </div>
          ) : (
            <button
              className={`terminal-btn w-full ${isWrite ? "bg-[var(--terminal-orange)] text-white" : "terminal-btn-primary"}`}
              onClick={() => { if (validate()) onExecute(params, buildOptions()); }}
              disabled={!canInteract || loading}
            >
              {loading ? (
                <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" role="status" aria-label={t("执行中…")} />
                  {t("Executing...")}
                </span>
              ) : (
                <><BookOpen size={14} aria-hidden="true" /> {t("Query")}</>
              )}
            </button>
          )}

          {preflightError && (
            <div className="border border-[var(--terminal-red)]/30 bg-[var(--terminal-red)]/5 p-2.5" role="alert">
              <p className="text-[11px] font-medium text-[var(--terminal-red)]">
                {t("预演失败 · 交易未发送")}
              </p>
              <p className="mt-1 break-all font-mono text-[11px] text-[var(--terminal-red)]/80">
                {preflightError}
              </p>
              <button
                type="button"
                onClick={() => { if (failedWrite) setPendingWrite(failedWrite); }}
                disabled={!canInteract || !failedWrite || Boolean(valueError)}
                className="terminal-btn terminal-btn-secondary mt-2 w-full text-[11px] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t("忽略预演，仍然发送")}
              </button>
            </div>
          )}

          {gasEstimate && (
            <div className="p-3 bg-[var(--terminal-fill)] border border-[var(--terminal-separator)]" aria-live="polite">
              <div className="flex items-center gap-2 mb-2">
                <Fuel size={12} className="text-[var(--terminal-orange)]" aria-hidden="true" />
                <span className="text-[12px] font-medium text-[var(--terminal-text-secondary)]">{t("Gas Estimate")}</span>
              </div>
              <div className="grid grid-cols-3 gap-3 text-[13px]">
                <div>
                  <p className="text-[11px] text-[var(--terminal-text-secondary)] mb-0.5">Gas</p>
                  <p className="font-mono text-[var(--terminal-text)]">{gasEstimate.gas}</p>
                </div>
                <div>
                  <p className="text-[11px] text-[var(--terminal-text-secondary)] mb-0.5">{t("Gas Price")}</p>
                  <p className="font-mono text-[var(--terminal-text)]">{gasEstimate.gasPrice}</p>
                </div>
                <div>
                  <p className="text-[11px] text-[var(--terminal-text-secondary)] mb-0.5">{t("Total Cost")}</p>
                  <p className="font-mono text-[var(--terminal-text)]">{gasEstimate.totalCost}</p>
                </div>
              </div>
            </div>
          )}
          {gasError && (
            <div className="p-3 bg-[var(--terminal-red)]/5 border border-[var(--terminal-red)]/20" aria-live="polite">
              <div className="flex items-center gap-2 mb-1">
                <Fuel size={12} className="text-[var(--terminal-red)]" aria-hidden="true" />
                <span className="text-[12px] font-medium text-[var(--terminal-red)]">{t("Estimate Failed")}</span>
              </div>
              <p className="text-[12px] text-[var(--terminal-red)]/80 font-mono break-all">{gasError}</p>
            </div>
          )}

          {simulation && (
            <div
              className={`p-2.5 border ${
                simulation.ok
                  ? "border-[var(--terminal-green)]/30 bg-[var(--terminal-green)]/5"
                  : "border-[var(--terminal-red)]/30 bg-[var(--terminal-red)]/5"
              }`}
              aria-live="polite"
            >
              <div className="flex items-center gap-2 mb-1">
                <FlaskConical
                  size={12}
                  className={simulation.ok ? "text-[var(--terminal-green)]" : "text-[var(--terminal-red)]"}
                  aria-hidden="true"
                />
                <span
                  className={`text-[11px] font-medium ${
                    simulation.ok ? "text-[var(--terminal-green)]" : "text-[var(--terminal-red)]"
                  }`}
                >
                  {simulation.ok ? t("预演通过") : t("预演失败")}
                </span>
              </div>
              <p className="break-all font-mono text-[11px] text-[var(--terminal-text-secondary)]">
                {simulation.message}
              </p>
            </div>
          )}

          {result && (
            <div className="p-3 bg-[var(--terminal-fill)] border border-[var(--terminal-separator)]" aria-live="polite">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                <span className="shrink-0 text-[12px] font-medium text-[var(--terminal-text-secondary)]">{t("Result")}</span>
                <div className="ml-auto flex max-w-full items-center gap-1.5">
                  <ValueDecimalsControl />
                  <button
                    type="button"
                    onClick={() => void copyResult()}
                    className="terminal-btn terminal-btn-secondary terminal-btn-icon size-9"
                    aria-label={convertedResult !== null ? t("复制转换后的值") : t("复制原始值")}
                    data-tooltip={convertedResult !== null ? t("复制转换后的值") : t("复制原始值")}
                  >
                    <Copy size={16} className="text-[var(--terminal-text-secondary)]" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <ValueDisplay value={result} className="text-[13px] text-[var(--terminal-text)]" />
            </div>
          )}
          {transaction && (
            <div className="p-3 bg-[var(--terminal-fill)] border border-[var(--terminal-separator)]" aria-live="polite">
              <p className="mb-1 text-[12px] font-medium text-[var(--terminal-text-secondary)]">{t("Transaction Hash")}</p>
              <TransactionHash hash={transaction.hash} chainId={transaction.chainId} />
            </div>
          )}
        </div>
      </animated.div>
      {canInteract && pendingWrite && (
        <Dialog open onOpenChange={(open) => { if (!open) setPendingWrite(null); }}>
          <DialogContent className="max-h-[85vh] overflow-y-auto" showCloseButton={false}>
            <DialogTitle>{t("确认写入交易")}</DialogTitle>
            <DialogDescription>{t("请核对交易内容，确认后将在钱包中请求签名。")}</DialogDescription>
            <dl className="space-y-2 text-[12px]">
              {[
                [t("网络"), `${getNativeChain(contract.chainId)?.name ?? t("未知网络")} (Chain ID: ${contract.chainId})`],
                [t("账户"), pendingWrite.options.expectedAccount ?? ""],
                [t("合约地址"), contract.address],
                [t("方法"), abiSignature(method)],
                [t("附带金额"), formatNativeAmount(BigInt(pendingWrite.options.valueWei ?? "0"), contract.chainId, t)],
              ].map(([label, value]) => <div key={label}><dt className="text-[var(--terminal-text-secondary)]">{label}</dt><dd className="break-all font-mono">{value}</dd></div>)}
              <div><dt className="text-[var(--terminal-text-secondary)]">{t("参数")}</dt><dd className="break-all font-mono whitespace-pre-wrap">{method.inputs.length ? method.inputs.map((input, index) => `${input.name || `param${index}`} (${parameterType(input)}): ${JSON.stringify(pendingWrite.parsed[index], (_, value) => typeof value === "bigint" ? value.toString() : value)}`).join("\n") : t("无")}</dd></div>
            </dl>
            {pendingWrite.error && <p className="break-all text-[12px] text-[var(--terminal-red)]" role="alert">{t("预演失败：")}{pendingWrite.error}</p>}
            <div className="flex gap-2">
              <button type="button" className="terminal-btn terminal-btn-secondary flex-1" onClick={() => setPendingWrite(null)}>{t("取消")}</button>
              <button type="button" className="terminal-btn flex-1 bg-[var(--terminal-orange)] text-white" onClick={() => { const snapshot = pendingWrite; setPendingWrite(null); onExecute(snapshot.params, snapshot.options); }}>{t("确认并打开钱包")}</button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export default memo(function ContractInteractView({
  contract,
  isCurrent,
  panelState,
  onPanelStateChange,
  onClose,
  onHistoryUpdate,
}: ContractInteractViewProps) {
  const { locale, t } = useLanguage();
  const { chainId, address, isConnected } = useAccount();
  const { publicClient: provider, walletClient } = useWalletClients();
  const canInteract = isConnected && chainId === contract.chainId && provider !== null;
  const { activeTab = "read", methodSearch = "", methods: methodForms } = panelState ?? {};
  const [results, setResults] = useState<Record<string, string>>({});
  const [transactions, setTransactions] = useState<Record<string, { hash: string; chainId: number }>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});

  const updatePanelState = (update: InteractionPanelState) => {
    onPanelStateChange(contract, (current) => ({ ...current, ...update }));
  };

  const updateMethodForm = (signature: string, update: MethodFormState) => {
    onPanelStateChange(contract, (current) => ({
      ...current,
      methods: {
        ...current.methods,
        [signature]: { ...current.methods?.[signature], ...update },
      },
    }));
  };

  const ifaceState = useMemo(() => {
    try {
      return { iface: normalizeAbi(contract.abi), error: null as string | null };
    } catch (error) {
      return {
        iface: null,
        error: error instanceof Error ? t(error.message) : t("ABI 无法解析"),
      };
    }
  }, [contract.abi, t]);
  const iface = ifaceState.iface;
  const methods = useMemo(
    () => (iface ? (iface.filter(f => f.type === "function") as AbiFunction[]) : []),
    [iface]
  );
  const readMethods = useMemo(() => methods.filter(isReadMethod), [methods]);
  const dataMethods = useMemo(() => readMethods.filter((method) => method.inputs.length === 0), [readMethods]);
  const writeMethods = useMemo(() => methods.filter(isWriteMethod), [methods]);
  const payableWriteCount = useMemo(
    () => writeMethods.filter(isPayableMethod).length,
    [writeMethods]
  );
  const contractChain = getNativeChain(contract.chainId);
  const contractAddress = contract.address.toLowerCase();
  const chainClient = useMemo(() => contractChain && createDiamondClient(contractChain), [contractChain]);
  const isActiveAddress = isCurrent && isAddress(contractAddress);
  const { data: inspection } = useQuery({
    queryKey: ["diamond-inspection", contract.chainId, contractAddress],
    enabled: isActiveAddress && Boolean(chainClient),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!chainClient || !isAddress(contractAddress)) return null;
      return inspectDiamond(chainClient, contractAddress, await chainClient.getBlockNumber({ cacheTime: 0 }));
    },
  });
  const balance = useQuery({
    queryKey: ["contract-balance", contract.chainId, contractAddress],
    enabled: isActiveAddress && Boolean(chainClient),
    staleTime: 15_000,
    retry: false,
    queryFn: () => chainClient && isAddress(contractAddress) ? chainClient.getBalance({ address: contractAddress }) : null,
  });
  const metadata = useQuery({
    queryKey: ["contract-metadata", contract.chainId, contractAddress],
    enabled: isActiveAddress,
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => lookupContractMetadata(contract.chainId, contractAddress, signal),
  });
  const balanceText = balance.data != null
    ? formatNativeAmount(balance.data, contract.chainId, t)
    : balance.isLoading ? t("加载中…") : "—";
  const { implementationAddress, creationTxHash } = metadata.data ?? {};
  const metadataPlaceholder = metadata.isLoading ? t("加载中…") : "—";
  const creationExplorer = creationTxHash && getTransactionExplorers(contract.chainId, creationTxHash)[0];
  const diamondFacets = inspection?.facets;
  const { data: facetNames } = useDiamondFacetNames(contract.chainId, diamondFacets, isCurrent && methods.length > 0);
  const facetAddressesBySelector = useMemo(() => {
    const addresses = new Map<Hex, Address>();
    for (const { facetAddress, functionSelectors } of diamondFacets ?? []) {
      for (const selector of functionSelectors) addresses.set(selector, facetAddress);
    }
    return addresses;
  }, [diamondFacets]);
  const filterMethods = (items: AbiFunction[]) => {
    const query = methodSearch.trim().toLowerCase();
    if (!query) return items;
    return items.filter((method) => {
      const signature = abiSignature(method).toLowerCase();
      return method.name.toLowerCase().includes(query) || signature.includes(query);
    });
  };

  const getProvider = () => {
    if (!isConnected || !provider) throw new Error(t("请先连接钱包"));
    if (chainId !== contract.chainId) throw new Error(t("钱包网络与合约网络不一致，请切换到 Chain ID {0}", contract.chainId));
    return provider;
  };

  const checkWriteWallet = async (expectedAccount?: string) => {
    const wallet = getProvider();
    const actualChain = await wallet.getChainId();
    if (!walletClient) throw new Error(t("请先连接钱包"));
    const accounts = await walletClient.getAddresses();
    const account = accounts.find((entry) => entry.toLowerCase() === address?.toLowerCase());
    if (actualChain !== contract.chainId || chainId !== contract.chainId) throw new Error(t("钱包网络与合约网络不一致，请切换到 Chain ID {0}", contract.chainId));
    if (!account || !address || account.toLowerCase() !== address.toLowerCase() || (expectedAccount && account.toLowerCase() !== expectedAccount.toLowerCase())) throw new Error(t("钱包账户已变化，请重新核对交易"));
    return account;
  };

  const serializeBigInt = (value: unknown): unknown => {
    if (typeof value === "bigint") {
      return value.toString();
    }

    if (Array.isArray(value)) {
      return value.map(serializeBigInt);
    }

    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, entryValue]) => [key, serializeBigInt(entryValue)])
      );
    }

    return value;
  };

  const saveHistory = async (payload: HistoryPayload) => {
    const serializedPayload = {
      ...payload,
      params: serializeBigInt(payload.params) as unknown[],
      result: payload.result ? String(serializeBigInt(payload.result)) : payload.result,
    };
    const id = await addHistory(serializedPayload);
    onHistoryUpdate?.();
    return id ?? null;
  };

  const updateHistory = async (
    historyId: number,
    updates: Pick<HistoryPayload, "result" | "error" | "txHash">
  ) => {
    await updateLocalHistory(historyId, {
      result: updates.result,
      error: updates.error,
      txHash: updates.txHash,
    });
    onHistoryUpdate?.();
  };

  const getHistoryBase = (method: AbiFunction, params: unknown[]): HistoryPayload => ({
    contractId: contract.id,
    contractName: contract.name,
    contractAddress: contract.address,
    methodName: method.name,
    methodType: isReadMethod(method) ? "read" : "write",
    params,
    chainId: chainId ?? contract.chainId,
  });

  const executeRead = async (method: AbiFunction, params: string[]) => {
    const key = getMethodKey(method);
    setLoading(prev => ({ ...prev, [key]: true }));
    try {
      const provider = getProvider();
      const parsedParams = parseMethodParams(method, params, t);
      const result = await provider.readContract({ address: contract.address as Address, abi: functionAbi(method, iface ?? []), functionName: method.name, args: parsedParams, account: address });
      const formattedResult = formatResult(result);

      await saveHistory({
        ...getHistoryBase(method, parsedParams),
        result: formattedResult,
      });

      setResults(prev => ({ ...prev, [key]: formattedResult }));
      toast.success(t("查询成功"));
    } catch (error) {
      const message = getReadableContractError(error);

      try {
        await saveHistory({
          ...getHistoryBase(method, params),
          error: message,
        });
      } catch (historyError) {
        console.error("保存读取历史失败:", historyError);
      }

      setResults(prev => ({ ...prev, [key]: t("错误: {0}", message) }));
      toast.error(message);
    } finally {
      setLoading(prev => ({ ...prev, [key]: false }));
    }
  };

  const estimateGas = async (
    method: AbiFunction,
    params: string[],
    options: ExecuteOptions
  ): Promise<GasEstimate> => {
    await checkWriteWallet();
    const provider = getProvider();
    const parsedParams = parseMethodParams(method, params, t);
    const estimatedGas = await provider.estimateGas({ to: contract.address as Address, data: encodeFunctionData({ abi: [method], functionName: method.name, args: parsedParams }), account: address, ...buildOverrides(options) });
    const gasPrice = await provider.getGasPrice();
    return {
      gas: estimatedGas.toLocaleString(locale),
      gasPrice: gasPrice === null ? t("未知") : `${formatUnits(gasPrice, 9)} GWei`,
      totalCost: gasPrice === null ? t("未知") : formatNativeAmount(estimatedGas * gasPrice, contract.chainId, t),
    };
  };

  /** Run the write as an `eth_call` from the connected account, without sending. */
  const simulateWrite = async (
    method: AbiFunction,
    params: string[],
    options: ExecuteOptions
  ): Promise<SimulationResult> => {
    try {
      await checkWriteWallet();
      const provider = getProvider();
      const parsedParams = parseMethodParams(method, params, t);
      const { result } = await provider.simulateContract({ address: contract.address as Address, abi: functionAbi(method, iface ?? []), functionName: method.name, args: parsedParams, account: address, ...buildOverrides(options) });
      if (result === null || result === undefined) {
        return { ok: true, message: t("调用成功（无返回值）") };
      }
      return { ok: true, message: formatResult(result) };
    } catch (error) {
      return { ok: false, message: getReadableContractError(error) };
    }
  };

  const executeWrite = async (
    method: AbiFunction,
    params: string[],
    options: ExecuteOptions
  ) => {
    const key = getMethodKey(method);
    setLoading(prev => ({ ...prev, [key]: true }));
    setResults(prev => ({ ...prev, [key]: "" }));
    setTransactions(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    let historyId: number | null = null;
    let txHash: string | undefined;
    let transactionChainId = chainId ?? contract.chainId;
    try {
      const provider = getProvider();
      if (!options.expectedAccount) throw new Error(t("请先确认交易"));
      await checkWriteWallet(options.expectedAccount);
      if (!walletClient) throw new Error(t("请先连接钱包"));
      await checkWriteWallet(options.expectedAccount);
      const parsedParams = parseMethodParams(method, params, t);
      txHash = await walletClient.writeContract({ address: contract.address as Address, abi: functionAbi(method, iface ?? []), functionName: method.name, args: parsedParams, account: options.expectedAccount as Address, chain: walletClient.chain, ...buildOverrides(options) });
      transactionChainId = contract.chainId;
      setTransactions(prev => ({ ...prev, [key]: { hash: txHash!, chainId: transactionChainId } }));
      setResults(prev => ({ ...prev, [key]: t("交易已发送，等待确认…") }));

      historyId = await saveHistory({
        ...getHistoryBase(method, parsedParams),
        chainId: transactionChainId,
        txHash,
        value: options.valueWei,
        result: "⏳ Transaction sent, waiting for confirmation...",
      });

      toast.success(t("交易已发送"));
      let cancelled = false;
      const receipt = await provider.waitForTransactionReceipt({ hash: txHash as `0x${string}`, onReplaced: ({ reason }) => { cancelled = reason === "cancelled"; } });
      if (cancelled) throw new Error(t("交易已取消"));
      if (receipt.status !== "success") throw new Error(t("交易执行失败"));
      const confirmedResult = t("交易已确认");
      setTransactions(prev => ({ ...prev, [key]: { hash: receipt.transactionHash, chainId: transactionChainId } }));

      if (historyId) {
        await updateHistory(historyId, {
          txHash: receipt.transactionHash,
          result: `✅ Transaction confirmed! Gas used: ${receipt.gasUsed.toString()}`,
        });
      }

      setResults(prev => ({ ...prev, [key]: confirmedResult }));
      toast.success(t("交易已确认"));
    } catch (error) {
      const message = getReadableContractError(error);

      try {
        if (historyId) {
          await updateHistory(historyId, {
            txHash,
            error: message,
          });
        } else {
          await saveHistory({
            ...getHistoryBase(method, params),
            chainId: transactionChainId,
            txHash,
            value: options.valueWei,
            error: message,
          });
        }
      } catch (historyError) {
        console.error("保存写入历史失败:", historyError);
      }

      setResults(prev => ({ ...prev, [key]: t("错误: {0}", message) }));
      toast.error(message);
    } finally {
      setLoading(prev => ({ ...prev, [key]: false }));
    }
  };

  const showContractData = activeTab === "read" && chainClient && isAddress(contractAddress)
    && isMulticall3Supported(contract.chainId) && dataMethods.length > 0;
  const visibleDataMethods = showContractData ? filterMethods(dataMethods) : [];
  const currentMethods = filterMethods(activeTab === "write" ? writeMethods
    : showContractData ? readMethods.filter((method) => method.inputs.length > 0) : readMethods);
  const methodsId = useId();
  const showWalletHint = !isConnected && currentMethods.length > 0;
  const showPayableHint = activeTab === "write" && payableWriteCount > 0;

  return (
    <div className="terminal-card">
      <div className="terminal-panel-header">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="min-w-0 truncate text-lg leading-tight font-semibold tracking-tight sm:text-xl" title={contract.name}>{contract.name}</h2>
              {diamondFacets && <span className="terminal-badge shrink-0 text-[var(--terminal-blue)]">{t("钻石代理")}</span>}
            </div>
            <div className="flex items-center gap-1">
              <ContractAddressActions address={contract.address} chainId={contract.chainId} addressClassName="truncate font-mono text-[12px] text-[var(--terminal-text-secondary)]" />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <a
              href="#system-logs"
              className="terminal-btn terminal-btn-secondary h-8 px-2 text-[11px]"
              aria-label={t("查看系统日志")}
              data-tooltip={t("查看系统日志")}
            >
              <ScrollText size={13} aria-hidden="true" />
              <span className="hidden sm:inline">{t("日志")}</span>
            </a>
            {onClose && (
              <button
                onClick={onClose}
                type="button"
                className="side-icon shrink-0"
                aria-label={t("关闭 {0}", contract.name)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-3 text-[12px] text-[var(--terminal-text-secondary)]">
          <dt>Balance</dt>
          <dd className="break-all font-mono text-[var(--terminal-text)]">{balanceText}</dd>
          {implementationAddress && (
            <>
              <dt>Impl</dt>
              <dd className="flex min-w-0 items-center gap-1 font-mono">
                <ContractAddressActions address={implementationAddress} chainId={contract.chainId} addressClassName="break-all text-[var(--terminal-text)]" />
              </dd>
            </>
          )}
          <dt>Created at</dt>
          <dd className="flex min-w-0 items-center gap-1 font-mono">
            {creationTxHash ? (
              <TransactionHashCopy hash={creationTxHash} abbreviated className="min-w-0 cursor-pointer break-all text-left text-[var(--terminal-text)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--terminal-blue)]" />
            ) : metadataPlaceholder}
            {creationExplorer && (
              <a href={creationExplorer.url} target="_blank" rel="noopener noreferrer" className="side-icon shrink-0" aria-label={t("查看交易")} data-tooltip={t("查看交易")}>
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
          </dd>
        </dl>
      </div>

      <div className="p-3 sm:p-4">
        {!iface ? (
          <div className="border border-[var(--terminal-red)]/30 bg-[var(--terminal-red)]/5 p-4" role="alert">
            <div className="mb-2 flex items-center gap-2 text-[var(--terminal-red)]">
              <AlertTriangle size={16} aria-hidden="true" />
              <h3 className="text-[13px] font-medium">{t("ABI 无法解析")}</h3>
            </div>
            <p className="text-[12px] leading-relaxed text-[var(--terminal-text-secondary)]">
              {t("该合约保存的 ABI 不是合法数组，交互面板无法加载。请在左侧合约列表中编辑该合约并粘贴合法的 ABI，或删除后重新导入。")}
            </p>
            {ifaceState.error && (
              <p className="mt-2 break-all font-mono text-[11px] text-[var(--terminal-red)]/80">{ifaceState.error}</p>
            )}
          </div>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div
                className="terminal-segment shrink-0"
                role="tablist"
                aria-label={t("函数类型")}
                onKeyDown={(event) => {
                  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  const next = event.key === "Home" ? "read" : event.key === "End" ? "write" : activeTab === "read" ? "write" : "read";
                  updatePanelState({ activeTab: next });
                  document.getElementById(`${methodsId}-${next}`)?.focus();
                }}
              >
                <button
                  id={`${methodsId}-read`}
                  type="button"
                  role="tab"
                  tabIndex={activeTab === "read" ? 0 : -1}
                  aria-selected={activeTab === "read"}
                  aria-controls={`${methodsId}-panel`}
                  data-active={activeTab === "read"}
                  className="terminal-segment-item whitespace-nowrap"
                  onClick={() => updatePanelState({ activeTab: "read" })}
                >
                  {t("读取")} <span className="ml-0.5 tabular-nums">{readMethods.length}
                </span>
                </button>
                <button
                  id={`${methodsId}-write`}
                  type="button"
                  role="tab"
                  tabIndex={activeTab === "write" ? 0 : -1}
                  aria-selected={activeTab === "write"}
                  aria-controls={`${methodsId}-panel`}
                  data-active={activeTab === "write"}
                  className="terminal-segment-item whitespace-nowrap"
                  onClick={() => updatePanelState({ activeTab: "write" })}
                >
                  {t("写入")} <span className="ml-0.5 tabular-nums">{writeMethods.length}
                </span>
                </button>
              </div>

              <div className="relative min-w-44 flex-1 sm:max-w-md">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--terminal-text-secondary)]" aria-hidden="true" />
                <input
                  type="text"
                  value={methodSearch}
                  onChange={(event) => updatePanelState({ methodSearch: event.target.value })}
                  className="terminal-input terminal-input-search h-9 !py-0"
                  placeholder={t("搜索函数名或签名")}
                  aria-label={t("搜索合约函数")}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            </div>
            {(showWalletHint || showPayableHint) && (
              <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-[var(--terminal-text-secondary)]">
                {showWalletHint && <p>{t("连接钱包后可执行链上查询和交易。")}</p>}
                {showPayableHint && <p>{payableWriteCount} {t("个函数可附带原生币金额")}</p>}
              </div>
            )}

            <div
              id={`${methodsId}-panel`}
              role="tabpanel"
              aria-labelledby={`${methodsId}-${activeTab}`}
              className="terminal-scroll divide-y divide-[var(--terminal-separator)] overflow-y-auto border-y border-[var(--terminal-separator)] md:max-h-[500px]"
            >
              {showContractData && (
                <ContractData
                  client={chainClient}
                  contract={contract}
                  methods={dataMethods}
                  visibleMethods={visibleDataMethods}
                  isCurrent={isCurrent}
                />
              )}
              {visibleDataMethods.length > 0 && currentMethods.length > 0 && (
                <h3 className="bg-[var(--terminal-fill)] px-3 py-2 text-[13px] font-medium">{t("带参数的读取函数")}</h3>
              )}
              {currentMethods.length === 0 && visibleDataMethods.length === 0 ? (
                <p className="text-center py-12 text-[14px] text-[var(--terminal-text-secondary)]">
                  {methodSearch.trim() ? t("没有匹配的函数") : t("暂无{0}函数", activeTab === "read" ? t("读取") : t("写入"))}
                </p>
              ) : (
                currentMethods.map(method => {
                  const signature = abiSignature(method);
                  const methodKey = getMethodKey(method);
                  const facetAddress = facetAddressesBySelector.get(methodKey);
                  return (
                    <MethodItem
                      key={`${signature}-${isConnected ? `${chainId}-${address}` : "disconnected"}`}
                      method={method}
                      facet={diamondFacets ? {
                        address: facetAddress ?? contract.address,
                        name: facetAddress ? facetNames?.[facetAddress.toLowerCase()] : undefined,
                      } : undefined}
                      contract={contract}
                      canInteract={canInteract}
                      formState={methodForms?.[signature]}
                      onFormStateChange={(update) => updateMethodForm(signature, update)}
                      onCheckWallet={checkWriteWallet}
                      isWrite={activeTab === "write"}
                      onExecute={(params, options) =>
                        activeTab === "write"
                          ? executeWrite(method, params, options)
                          : executeRead(method, params)
                      }
                      onEstimateGas={
                        activeTab === "write"
                          ? (params, options) => estimateGas(method, params, options)
                          : undefined
                      }
                      onSimulate={
                        activeTab === "write"
                          ? (params, options) => simulateWrite(method, params, options)
                          : undefined
                      }
                      loading={!!loading[methodKey]}
                      result={results[methodKey]}
                      transaction={transactions[methodKey]}
                    />
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
});
