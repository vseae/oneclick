"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import { defaultReasoning, type GatewayModelList, type GatewayProviderList, type ReasoningPreference } from "@/lib/agent/models";

async function fetchCatalog<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("AI Gateway model catalog is unavailable.");
  return response.json();
}

const catalogPath = "/api/chat/models";
const staleTime = 5 * 60 * 1000;

const reasoningLabels: Record<ReasoningPreference, string> = {
  "provider-default": "模型默认",
  none: "关闭",
  minimal: "最低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "很高",
  max: "最高",
};

export function useAgentModelPicker() {
  const [provider, setProvider] = useState<string | null>(null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [reasoning, setReasoning] = useState<ReasoningPreference>(defaultReasoning);

  const providers = useQuery({
    queryKey: ["agent-model-providers"],
    queryFn: ({ signal }) => fetchCatalog<GatewayProviderList>(catalogPath, signal),
    staleTime,
  });
  const defaultModel = providers.data?.defaultModel;
  const activeProvider = provider ?? defaultModel?.provider ?? providers.data?.providers[0]?.id;
  const models = useQuery({
    queryKey: ["agent-models", activeProvider],
    queryFn: ({ signal }) => fetchCatalog<GatewayModelList>(
      `${catalogPath}?provider=${encodeURIComponent(activeProvider ?? "")}`, signal,
    ),
    enabled: Boolean(activeProvider),
    staleTime,
  });
  const modelList = models.data?.models ?? [];
  const selectedModel = modelId ?? (provider === null ? defaultModel?.id : undefined);
  const model = modelList.find(({ id }) => id === selectedModel);
  const effectiveReasoning: ReasoningPreference = reasoning !== defaultReasoning && model?.reasoning.includes(reasoning) ? reasoning : defaultReasoning;

  return {
    providers, models, model, modelList, activeProvider, reasoning: effectiveReasoning,
    selectProvider(value: string | null) {
      setProvider(value);
      setModelId(null);
      setReasoning(defaultReasoning);
    },
    selectModel(value: string | null) {
      setModelId(value);
      setReasoning(defaultReasoning);
    },
    selectReasoning(value: ReasoningPreference | null) {
      setReasoning(value ?? defaultReasoning);
    },
  };
}

export function AgentModelPicker({
  picker, disabled,
}: { picker: ReturnType<typeof useAgentModelPicker>; disabled: boolean }) {
  const { t } = useLanguage();
  const { providers, models, modelList, activeProvider, model, reasoning } = picker;
  const providerList = providers.data?.providers ?? [];
  const providerItems = providerList.map(({ id, name }) => ({ value: id, label: name }));
  const modelItems = modelList.map(({ id, name }) => ({ value: id, label: name }));
  const levels: ReasoningPreference[] = [defaultReasoning, ...(model?.reasoning ?? [])];
  const reasoningItems = levels.map((level) => ({ value: level, label: t(reasoningLabels[level]) }));
  const error = providers.isError || models.isError;

  return (
    <div className="shrink-0 space-y-2 border-b bg-muted/20 px-3 py-2">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] gap-2">
        <div className="min-w-0">
          <label htmlFor="agent-provider" className="mb-1 block truncate text-[11px] text-muted-foreground">{t("模型服务商")}</label>
          <Select items={providerItems} value={activeProvider ?? null} onValueChange={picker.selectProvider} disabled={disabled || !providerItems.length}>
            <SelectTrigger id="agent-provider" size="sm" className="w-full min-w-0">
              <SelectValue placeholder={t(providers.isPending ? "加载中" : "请选择")} />
            </SelectTrigger>
            <SelectContent>
              {providerItems.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0">
          <label htmlFor="agent-model" className="mb-1 block truncate text-[11px] text-muted-foreground">{t("模型")}</label>
          <Select items={modelItems} value={model?.id ?? null} onValueChange={picker.selectModel} disabled={disabled || !modelItems.length}>
            <SelectTrigger id="agent-model" size="sm" className="w-full min-w-0">
              <SelectValue placeholder={t(activeProvider && models.isPending ? "加载中" : "请选择")} />
            </SelectTrigger>
            <SelectContent className="min-w-52">
              {modelItems.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0">
          <label htmlFor="agent-reasoning" className="mb-1 block truncate text-[11px] text-muted-foreground">{t("推理强度")}</label>
          <Select<ReasoningPreference> items={reasoningItems} value={reasoning} onValueChange={picker.selectReasoning} disabled={disabled || !model?.reasoning.length}>
            <SelectTrigger id="agent-reasoning" size="sm" className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {reasoningItems.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      {error && (
        <div className="flex items-center justify-between gap-2" role="alert">
          <p className="text-xs text-muted-foreground">{t("无法加载 AI Gateway 模型目录。")}</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => {
            if (providers.isError) void providers.refetch();
            if (models.isError) void models.refetch();
          }}>{t("重试")}</Button>
        </div>
      )}
      {!error && providers.isSuccess && (!activeProvider || (models.isSuccess && !modelList.length)) && (
        <p className="text-xs text-muted-foreground">{t("暂无支持工具调用的模型。")}</p>
      )}
    </div>
  );
}
