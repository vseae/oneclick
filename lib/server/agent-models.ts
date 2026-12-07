import { createAnthropic, anthropicModelCapabilities } from "@ai-sdk/anthropic";
import { createDeepSeek, deepSeekModelCapabilities } from "@ai-sdk/deepseek";
import { createGoogle, googleModelCapabilities } from "@ai-sdk/google";
import { createOpenAI, openaiModelCapabilities } from "@ai-sdk/openai";
import { createProviderRegistry } from "ai";
import { z } from "zod";
import { modelProviders, reasoningEfforts, type AgentChatModel, type AgentProviderList, type ModelProvider } from "@/lib/agent/models";

const providers = {
  openai: { name: "OpenAI", key: "OPENAI_API_KEY", defaultModel: "gpt-5-mini", baseURL: "https://api.openai.com/v1" },
  google: { name: "Google Gemini", key: "GOOGLE_GENERATIVE_AI_API_KEY", defaultModel: "gemini-2.5-flash", baseURL: "https://generativelanguage.googleapis.com/v1beta" },
  anthropic: { name: "Anthropic", key: "ANTHROPIC_API_KEY", defaultModel: "claude-sonnet-4-6", baseURL: "https://api.anthropic.com/v1" },
  deepseek: { name: "DeepSeek", key: "DEEPSEEK_API_KEY", defaultModel: "deepseek-flash", baseURL: "https://api.deepseek.com" },
} satisfies Record<ModelProvider, { name: string; key: string; defaultModel: string; baseURL: string }>;

export const modelProviderSchema = z.enum(modelProviders);
export const agentModelRegistry = createProviderRegistry({
  openai: createOpenAI({ baseURL: providers.openai.baseURL }),
  google: createGoogle({ baseURL: providers.google.baseURL }),
  anthropic: createAnthropic({ baseURL: providers.anthropic.baseURL }),
  deepseek: createDeepSeek({ baseURL: providers.deepseek.baseURL }),
}, { separator: "/" });

function credential(provider: ModelProvider) {
  return process.env[providers[provider].key]?.trim();
}

export function agentProviderList(): AgentProviderList {
  const configured = modelProviders.filter((id) => credential(id)).map((id) => ({ id, name: providers[id].name }));
  const preferred = process.env.AI_DEFAULT_MODEL?.trim();
  const defaultProvider = configured.find(({ id }) => preferred?.startsWith(`${id}/`))?.id ?? configured[0]?.id;
  const defaultModelId = defaultProvider
    ? preferred?.startsWith(`${defaultProvider}/`) ? preferred : `${defaultProvider}/${providers[defaultProvider].defaultModel}`
    : null;
  return { providers: configured, defaultProvider: defaultProvider ?? null, defaultModelId };
}

export function hasAgentProvider(provider: ModelProvider) {
  return Boolean(credential(provider));
}

const openAiModels = z.object({
  data: z.array(z.object({ id: z.string(), shutdown_date: z.string().nullish() })),
});
const geminiModels = z.object({
  models: z.array(z.object({
    name: z.string(),
    displayName: z.string().optional(),
    supportedGenerationMethods: z.array(z.string()).optional(),
    thinking: z.boolean().optional(),
  })).default([]),
  nextPageToken: z.string().optional(),
});
const anthropicModels = z.object({
  data: z.array(z.object({
    id: z.string(),
    display_name: z.string(),
    lifecycle: z.string().optional(),
    capabilities: z.object({
      effort: z.record(z.string(), z.union([z.boolean(), z.object({ supported: z.boolean() }).nullable()])).nullish(),
      thinking: z.object({
        types: z.object({ disabled: z.object({ supported: z.boolean() }).nullish() }).optional(),
      }).nullish(),
    }).nullish(),
  })),
  has_more: z.boolean(),
  last_id: z.string().nullish(),
});
const deepSeekModels = z.object({
  data: z.array(z.object({
    id: z.string(),
    name: z.string().optional(),
    effort: z.object({ supported_levels: z.array(z.string()) }).nullish(),
  })),
});

interface ListedModel {
  id: string;
  name?: string;
  reasoning?: string[];
}

async function providerJson(url: string | URL, headers: HeadersInit, signal: AbortSignal) {
  const response = await fetch(url, { headers, signal, next: { revalidate: 300 } });
  if (!response.ok) throw new Error(`Model listing failed with status ${response.status}.`);
  return response.json();
}

async function getOfficialModels(provider: ModelProvider, key: string): Promise<ListedModel[]> {
  const signal = AbortSignal.timeout(8000);
  const endpoint = `${providers[provider].baseURL}/models`;
  switch (provider) {
    case "openai": {
      const data = await providerJson(endpoint, { Authorization: `Bearer ${key}` }, signal);
      return openAiModels.parse(data).data.filter(({ shutdown_date }) => !shutdown_date || Date.parse(shutdown_date) > Date.now());
    }
    case "google": {
      const url = new URL(`${endpoint}?pageSize=1000`);
      const models: ListedModel[] = [];
      do {
        const data = await providerJson(url, { "x-goog-api-key": key }, signal);
        const page = geminiModels.parse(data);
        for (const model of page.models) {
          if (!model.supportedGenerationMethods?.includes("generateContent")) continue;
          models.push({
            id: model.name.replace(/^models\//, ""), name: model.displayName,
            reasoning: model.thinking === false ? [] : undefined,
          });
        }
        if (!page.nextPageToken) return models;
        url.searchParams.set("pageToken", page.nextPageToken);
      } while (true);
    }
    case "anthropic": {
      const url = new URL(`${endpoint}?limit=100`);
      const models: ListedModel[] = [];
      do {
        const data = await providerJson(url, { "x-api-key": key, "anthropic-version": "2026-10-21" }, signal);
        const page = anthropicModels.parse(data);
        for (const model of page.data) {
          if (model.lifecycle === "retired") continue;
          const effort = model.capabilities?.effort;
          const reasoning = effort && Object.entries(effort)
            .filter(([, capability]) => typeof capability === "object" && capability?.supported)
            .map(([level]) => level);
          if (reasoning && model.capabilities?.thinking?.types?.disabled?.supported) reasoning.push("none");
          models.push({ id: model.id, name: model.display_name, reasoning: reasoning ?? undefined });
        }
        if (!page.has_more) return models;
        if (!page.last_id) throw new Error("The model list did not include its next cursor.");
        url.searchParams.set("after_id", page.last_id);
      } while (true);
    }
    case "deepseek": {
      const data = await providerJson(endpoint, { Authorization: `Bearer ${key}` }, signal);
      return deepSeekModels.parse(data).data.map(({ id, name, effort }) => ({
        id, name, reasoning: effort?.supported_levels,
      }));
    }
  }
}

const capabilities = {
  openai: (id: string) => openaiModelCapabilities(id)?.endpoints.responses?.capabilities,
  google: (id: string) => googleModelCapabilities(id)?.endpoints.generateContent?.capabilities,
  anthropic: (id: string) => anthropicModelCapabilities(id)?.endpoints.messages?.capabilities,
  deepseek: (id: string) => deepSeekModelCapabilities(id)?.endpoints.chat?.capabilities,
};

export async function listAgentChatModels(provider: ModelProvider): Promise<AgentChatModel[]> {
  const key = credential(provider);
  if (!key) return [];
  const models = await getOfficialModels(provider, key);
  return models.flatMap((model) => {
    const known = capabilities[provider](model.id);
    if (known?.tools.usage !== true || known.tools.streaming === false) return [];
    const levels = model.reasoning ?? known.reasoning.efforts ?? [];
    return [{
      id: `${provider}/${model.id}`,
      name: model.name ?? model.id,
      provider,
      reasoning: reasoningEfforts.filter((level) => levels.includes(level)),
    }];
  });
}
