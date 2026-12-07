export const modelProviders = ["openai", "google", "anthropic", "deepseek"] as const;
export type ModelProvider = (typeof modelProviders)[number];

export const defaultReasoning = "provider-default" as const;
export const reasoningEfforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ReasoningEffort = (typeof reasoningEfforts)[number];
export type ReasoningPreference = typeof defaultReasoning | ReasoningEffort;

export interface AgentChatModel {
  id: `${ModelProvider}/${string}`;
  name: string;
  provider: ModelProvider;
  reasoning: ReasoningEffort[];
}

export interface AgentProviderList {
  providers: { id: ModelProvider; name: string }[];
  defaultProvider: ModelProvider | null;
  defaultModelId: string | null;
}

export interface AgentModelList {
  models: AgentChatModel[];
}
