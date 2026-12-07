import { z } from "zod";
import { reasoningEfforts, type GatewayChatModel, type GatewayChatProvider } from "@/lib/agent/models";

const catalogSchema = z.object({
  data: z.array(z.object({
    id: z.string(),
    name: z.string(),
    owned_by: z.string(),
    type: z.string(),
    supported_parameters: z.array(z.string()).optional(),
    supported_specifications: z.array(z.string()).optional(),
    reasoning_options: z.array(z.object({
      type: z.string(),
      values: z.array(z.string()).optional(),
    })).optional(),
  })),
});

const providerNames: Record<string, string> = {
  alibaba: "Alibaba",
  anthropic: "Anthropic",
  deepseek: "DeepSeek",
  google: "Google",
  meta: "Meta",
  minimax: "MiniMax",
  mistral: "Mistral AI",
  moonshotai: "Moonshot AI",
  openai: "OpenAI",
  xai: "xAI",
  zai: "Z.ai",
};

export async function listGatewayChatModels(): Promise<GatewayChatModel[]> {
  // The public catalog includes each model's reasoning_options.
  const response = await fetch("https://ai-gateway.vercel.sh/v1/models", {
    next: { revalidate: 300 },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("AI Gateway model catalog is unavailable.");
  const { data } = catalogSchema.parse(await response.json());
  return data.flatMap((model) => {
    if (model.type !== "language" || model.id.endsWith("-batch") || !model.supported_parameters?.includes("tools") ||
      (model.supported_specifications && !model.supported_specifications.includes("v4"))) return [];
    const levels = model.reasoning_options?.find(({ type }) => type === "effort")?.values ?? [];
    return [{
      id: model.id,
      name: model.name,
      provider: model.owned_by,
      reasoning: reasoningEfforts.filter((level) => levels.includes(level)),
    }];
  });
}

export function listGatewayChatProviders(models: GatewayChatModel[]): GatewayChatProvider[] {
  return [...new Set(models.map((model) => model.provider))]
    .map((id) => ({ id, name: providerNames[id] ?? id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function defaultGatewayChatModel() {
  return process.env.AI_GATEWAY_MODEL?.trim() || "openai/gpt-5-mini";
}

export function hasGatewayCredentials() {
  return Boolean(process.env.AI_GATEWAY_API_KEY?.trim() || process.env.VERCEL_OIDC_TOKEN?.trim());
}
