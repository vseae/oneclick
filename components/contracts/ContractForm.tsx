"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import type { Translate } from "@/lib/i18n/translate";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import * as z from "zod";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import { SUPPORTED_CHAINS } from "@/lib/chains";
import { parseContractImportPayload } from "@/lib/contract-import";
import { listContractAbiChains, lookupContractAbi, upsertContract, upsertContractsBatch } from "@/lib/local-store";
import { contractAddressSchema, contractNameSchema, parseAbiText } from "@/lib/contract-validation";
import type { ContractAbiLookupTarget } from "@/lib/types";
import ContractDirectorySelect from "@/components/contracts/ContractDirectorySelect";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const formSchema = z.object({
  name: contractNameSchema,
  address: contractAddressSchema,
  chainId: z.string().optional(),
});

interface ContractFormProps {
  onSuccess: () => void | Promise<void>;
  defaultChainId?: number;
}

function parseChainId(input: string | number | undefined): number | null {
  const value = typeof input === "string" ? input.trim() : String(input ?? "");
  const chainId = /^\d+$/.test(value) ? Number(value) : 0;
  return Number.isSafeInteger(chainId) && chainId > 0 ? chainId : null;
}

function describeAbiMatch(t: Translate, target: ContractAbiLookupTarget) {
  return target.match?.source ?? (target.unavailable ? t("查询暂不可用") : t("未找到已验证 ABI"));
}

function parseJsonText(t: Translate, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(t("JSON 格式错误，请检查输入"));
  }
}

export default function ContractForm({ onSuccess, defaultChainId }: ContractFormProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [useCustomChain, setUseCustomChain] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [batchJson, setBatchJson] = useState("");
  const [directory, setDirectory] = useState<{ chainId?: number; id?: number | null }>();
  const [manualAbi, setManualAbi] = useState<string | null>(null);
  const [abiError, setAbiError] = useState<{ value: string; message: string } | null>(null);
  const [abiChoice, setAbiChoice] = useState<{ lookupKey: string; kind: "contract" | "implementation" } | null>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const nameEdited = useRef(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "", address: "", chainId: defaultChainId ? String(defaultChainId) : "" },
  });

  useEffect(() => {
    if (defaultChainId) {
      form.setValue("chainId", String(defaultChainId));
    }
  }, [defaultChainId, form]);

  const [chainInput, addressInput] = useWatch({ control: form.control, name: ["chainId", "address"] });
  const addressField = form.register("address");
  const lookupChainId = parseChainId(chainInput || defaultChainId) ?? 0;
  const directoryChainId = batchMode ? defaultChainId : lookupChainId || undefined;
  const directoryId = directory?.chainId === directoryChainId ? directory?.id : undefined;
  const parsedAddress = contractAddressSchema.safeParse(addressInput);
  const lookupAddress = parsedAddress.success ? parsedAddress.data.toLowerCase() : "";
  const rawAddressError = form.formState.errors.address?.message;
  const addressError = rawAddressError && t(rawAddressError);
  const addressHint = addressError ?? (addressInput?.trim() && !lookupAddress
    ? t("合约地址需以 0x 开头，后面是 40 位十六进制字符。")
    : undefined);
  const lookupKey = `${lookupChainId}:${lookupAddress}`;
  const singleModeOpen = open && !batchMode;
  const supportedChains = useQuery({
    queryKey: ["etherscan-abi-chains"],
    queryFn: ({ signal }) => listContractAbiChains(signal),
    enabled: singleModeOpen,
    staleTime: 60 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const canLookup = singleModeOpen && !!lookupAddress && !!supportedChains.data?.includes(lookupChainId);
  const abiLookup = useQuery({
    queryKey: ["etherscan-contract-abi", singleModeOpen ? lookupChainId : 0, lookupAddress],
    queryFn: async ({ signal }) => {
      await new Promise<void>((resolve) => setTimeout(resolve, 350));
      signal.throwIfAborted();
      return lookupContractAbi(lookupChainId, lookupAddress, signal);
    },
    enabled: canLookup,
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const result = canLookup ? abiLookup.data : undefined;
  const automaticChoice = result?.implementation?.match ? "implementation" : "contract";
  const chosenKind = abiChoice?.lookupKey === lookupKey && result?.[abiChoice.kind]?.match
    ? abiChoice.kind
    : automaticChoice;
  const abiMatch = result?.[chosenKind]?.match;
  const abiText = manualAbi ?? (abiMatch ? JSON.stringify(abiMatch.abi, null, 2) : "");
  const abiErrorMessage = abiError?.value === abiText ? t(abiError.message) : undefined;
  const lookupName = (result?.implementation ?? result?.contract)?.match?.name ?? "";

  useEffect(() => {
    if (!nameEdited.current && form.getValues("name") !== lookupName) {
      form.setValue("name", lookupName, { shouldValidate: !!lookupName });
    }
  }, [form, lookupName]);

  const resolveChainId = (value?: string) => {
    const chainId = parseChainId(value || defaultChainId);
    if (chainId === null) throw new Error(t("链 ID 必须是正整数"));
    return chainId;
  };

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    let abi: ReturnType<typeof parseAbiText>;
    try {
      if (!abiText.trim()) throw new Error(t("请输入 ABI"));
      abi = parseAbiText(abiText);
    } catch (error) {
      setAbiError({ value: abiText, message: error instanceof Error ? error.message : "ABI 无效" });
      return;
    }
    setLoading(true);
    try {
      const chainId = resolveChainId(values.chainId);
      const { updated } = await upsertContract({
        name: values.name,
        address: values.address,
        chainId,
        abi,
        directoryId: directory?.chainId === chainId ? directory.id : undefined,
      });
      await onSuccess();
      toast.success(updated ? t("合约已更新") : t("合约添加成功"));
      setOpen(false);
      nameEdited.current = false;
      form.reset({ name: "", address: "", chainId: defaultChainId ? String(defaultChainId) : "" });
      setManualAbi(null);
      setAbiError(null);
      setAbiChoice(null);
    } catch (error) {
      toast.error(error instanceof Error ? t(error.message) : t("添加失败"));
    } finally {
      setLoading(false);
    }
  };

  const onBatchSubmit = async () => {
    setLoading(true);
    try {
      const contracts = parseContractImportPayload(parseJsonText(t, batchJson), {
        defaultChainId: resolveChainId(),
        sourceName: "batch-json",
        directoryId,
      });

      const results = await upsertContractsBatch(contracts);
      const success = results.filter((result) => result.success).length;
      const failures = results.filter((result) => !result.success);

      await onSuccess();

      if (!success) {
        toast.error(t("添加失败（0/{0}）", contracts.length), {
          description: failures[0]?.error ?? t("没有合约被导入"),
        });
        return;
      }

      toast.success(t("成功添加 {0}/{1} 个合约", success, contracts.length), failures.length
        ? { description: t("{0} 个失败：{1}", failures.length, failures[0].error ?? t("添加失败")) }
        : undefined);
      setOpen(false);
      setBatchJson("");
    } catch (error) {
      toast.error(error instanceof Error ? t(error.message) : t("批量添加失败"));
    } finally {
      setLoading(false);
    }
  };

  const directoryField = (
    <ContractDirectorySelect
      chainId={directoryChainId}
      directoryId={directoryId}
      onChange={(id) => setDirectory({ chainId: directoryChainId, id })}
      disabled={loading}
      batch={batchMode}
    />
  );

  return (
    <div>
      <button
        type="button"
        className="terminal-btn terminal-btn-secondary h-8 !px-2.5 !py-0"
        onClick={() => { setDirectory(undefined); setOpen(true); }}
      >
        <Plus size={14} aria-hidden="true" />
        <span>{t("添加合约")}</span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[88vh] w-full gap-0 overflow-y-auto bg-[var(--terminal-card)] p-0 sm:max-w-[560px]"
          initialFocus={batchMode ? undefined : addressRef}
          showCloseButton={false}
        >
          <DialogTitle className="sr-only">{t("添加合约")}</DialogTitle>
          <DialogDescription className="sr-only">{t("添加单个合约或批量导入合约。")}</DialogDescription>

          <div className="flex items-center justify-between border-b border-[var(--terminal-separator)] p-5">
            <div className="flex items-center gap-3">
              <span className="terminal-section-title">{t("添加合约")}</span>
              <button
                type="button"
                onClick={() => setBatchMode(!batchMode)}
                className="cursor-pointer text-[12px] text-[var(--terminal-blue)] hover:underline"
              >
                {batchMode ? t("切换为单个添加") : t("切换为批量添加")}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex h-8 w-8 cursor-pointer items-center justify-center border border-[var(--terminal-separator)] bg-[var(--terminal-fill)] transition-colors hover:bg-[var(--terminal-separator)] focus-visible:outline-2 focus-visible:outline-[var(--terminal-blue)]"
              aria-label={t("关闭")}
            >
              <X size={14} className="text-[var(--terminal-text-secondary)]" aria-hidden="true" />
            </button>
          </div>

          {batchMode ? (
            <div className="space-y-4 p-5">
              {directoryField}
              <div>
                <label htmlFor="batch-json" className="mb-1.5 block text-[13px] font-medium text-[var(--terminal-text-secondary)]">
                  {t("批量合约 JSON")}
                </label>
                <textarea
                  id="batch-json"
                  value={batchJson}
                  onChange={(event) => setBatchJson(event.target.value)}
                  className="terminal-input resize-none font-mono text-[13px]"
                  rows={12}
                  placeholder='[{"name":"USDT","address":"0x...","abi":[...]},{"contractName":"Vault","address":"0x...","abi":[...]}]'
                  spellCheck={false}
                  autoComplete="off"
                />
                <p className="mt-1 text-[11px] text-[var(--terminal-text-secondary)]">
                  {t("支持数组或单个对象；chainId 缺省时使用合约目录当前选择的网络。")}
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="terminal-btn terminal-btn-secondary" onClick={() => setOpen(false)}>
                  {t("取消")}
                </button>
                <button type="button" className="terminal-btn terminal-btn-primary" onClick={() => void onBatchSubmit()} disabled={loading}>
                  {loading ? t("Importing...") : t("IMPORT_BATCH")}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 p-5">
              <div>
                <label htmlFor="contract-address" className="mb-1.5 block text-[13px] font-medium text-[var(--terminal-text-secondary)]">
                  {t("合约地址")}
                </label>
                <input
                  {...addressField}
                  ref={(element) => {
                    addressField.ref(element);
                    addressRef.current = element;
                  }}
                  id="contract-address"
                  className="terminal-input font-mono"
                  placeholder="0x…"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={!!addressError}
                  aria-describedby={addressHint ? "contract-address-hint" : undefined}
                />
                {addressHint && (
                  <p
                    id="contract-address-hint"
                    className={`mt-1 text-[12px] ${addressError ? "text-[var(--terminal-red)]" : "text-[var(--terminal-text-secondary)]"}`}
                    role={addressError ? "alert" : undefined}
                  >
                    {addressHint}
                  </p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="contract-chainId" className="text-[13px] font-medium text-[var(--terminal-text-secondary)]">
                    {t("链 ID")}
                  </label>
                  <button
                    type="button"
                    onClick={() => setUseCustomChain(!useCustomChain)}
                    className="cursor-pointer text-[12px] text-[var(--terminal-blue)] hover:underline"
                  >
                    {useCustomChain ? t("选择预设") : t("自定义")}
                  </button>
                </div>
                {useCustomChain ? (
                  <input {...form.register("chainId")} id="contract-chainId" className="terminal-input" placeholder={defaultChainId ? String(defaultChainId) : "1…"} type="number" inputMode="numeric" autoComplete="off" />
                ) : (
                  <select {...form.register("chainId")} id="contract-chainId" className="terminal-input">
                    <option value="">{t("选择网络")}</option>
                    {SUPPORTED_CHAINS.map((chain) => (
                      <option key={chain.id} value={chain.id}>{chain.name}</option>
                    ))}
                    {defaultChainId && !SUPPORTED_CHAINS.some((chain) => chain.id === defaultChainId) && (
                      <option value={defaultChainId}>{t("Chain")} {defaultChainId}</option>
                    )}
                  </select>
                )}
                {form.formState.errors.chainId && (
                  <p className="mt-1 text-[12px] text-[var(--terminal-red)]" role="alert">{t(form.formState.errors.chainId.message ?? "合约参数无效")}</p>
                )}
              </div>

              <div>
                <label htmlFor="contract-name" className="mb-1.5 block text-[13px] font-medium text-[var(--terminal-text-secondary)]">
                  {t("合约名称")}
                </label>
                <input
                  {...form.register("name", { onChange: () => { nameEdited.current = true; } })}
                  id="contract-name"
                  className="terminal-input"
                  placeholder={t("例如: USDT…")}
                  autoComplete="off"
                />
                {form.formState.errors.name && (
                  <p className="mt-1 text-[12px] text-[var(--terminal-red)]" role="alert">{t(form.formState.errors.name.message ?? "请输入合约名称")}</p>
                )}
              </div>

              {directoryField}

              <div>
                <label htmlFor="contract-abi" className="mb-1.5 block text-[13px] font-medium text-[var(--terminal-text-secondary)]">
                  ABI (JSON)
                </label>
                {result?.implementation && (
                  <div className="mb-2 space-y-1.5">
                    <select
                      aria-label={t("ABI 来源")}
                      className="terminal-input"
                      value={manualAbi === null && abiMatch ? chosenKind : ""}
                      onChange={(event) => {
                        const kind = event.target.value === "implementation" ? "implementation" : "contract";
                        setAbiChoice({ lookupKey, kind });
                        setManualAbi(null);
                      }}
                    >
                      <option value="" disabled>{manualAbi === null ? t("暂无可用 ABI") : t("手动输入")}</option>
                      <option value="implementation" disabled={!result.implementation.match}>
                        {t("实现合约 ABI（")}{describeAbiMatch(t, result.implementation)}）
                      </option>
                      <option value="contract" disabled={!result.contract.match}>
                        {t("代理合约 ABI（")}{describeAbiMatch(t, result.contract)}）
                      </option>
                    </select>
                    <p className="break-all font-mono text-[11px] text-[var(--terminal-text-secondary)]">
                      {t("实现地址")} {result.implementation.address}
                    </p>
                  </div>
                )}
                <textarea
                  id="contract-abi"
                  value={abiText}
                  onChange={(event) => setManualAbi(event.target.value)}
                  aria-invalid={!!abiErrorMessage}
                  className="terminal-input resize-none font-mono text-[13px]"
                  rows={6}
                  placeholder='[{"inputs":[],"name":"totalSupply","type":"function"}]'
                  spellCheck={false}
                  autoComplete="off"
                />
                {abiErrorMessage && (
                  <p className="mt-1 text-[12px] text-[var(--terminal-red)]" role="alert">{abiErrorMessage}</p>
                )}
                {supportedChains.isError && lookupAddress && lookupChainId > 0 && (
                  <p className="mt-1 text-[11px] text-[var(--terminal-text-secondary)]" role="status">{t("自动获取 ABI 暂不可用，可以手动粘贴。")}</p>
                )}
                {canLookup && (
                  <div className="mt-1 text-[11px] text-[var(--terminal-text-secondary)]" role="status">
                    {abiLookup.isFetching ? t("正在获取 ABI…") : abiLookup.isError ? t("获取 ABI 失败，可以手动粘贴。") : null}
                    {result && !result.implementation && (
                      abiMatch && manualAbi !== null ? (
                        <button type="button" className="cursor-pointer text-[var(--terminal-blue)] hover:underline" onClick={() => setManualAbi(null)}>
                          {t("使用查询结果（")}{abiMatch.source}）
                        </button>
                      ) : <p>{describeAbiMatch(t, result.contract)}</p>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="terminal-btn terminal-btn-secondary" onClick={() => setOpen(false)}>
                  {t("取消")}
                </button>
                <button type="submit" className="terminal-btn terminal-btn-primary" disabled={loading}>
                  {loading ? t("Saving...") : t("SAVE")}
                </button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
