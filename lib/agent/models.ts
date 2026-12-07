export const defaultReasoning = "provider-default" as const;

export const reasoningEfforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ReasoningEffort = (typeof reasoningEfforts)[number];
export type ReasoningPreference = typeof defaultReasoning | ReasoningEffort;

export interface GatewayChatModel {
  id: string;
  name: string;
  provider: string;
  reasoning: ReasoningEffort[];
}

export interface GatewayChatProvider {
  id: string;
  name: string;
}

export interface GatewayProviderList {
  providers: GatewayChatProvider[];
  defaultModel: GatewayChatModel | null;
}

export interface GatewayModelList {
  models: GatewayChatModel[];
}
