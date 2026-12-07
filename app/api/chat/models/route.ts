import { NextRequest, NextResponse } from "next/server";
import { agentProviderList, hasAgentProvider, listAgentChatModels, modelProviderSchema } from "@/lib/server/agent-models";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("provider");
  if (!query) return NextResponse.json(agentProviderList(), { headers });

  const provider = modelProviderSchema.safeParse(query);
  if (!provider.success) return NextResponse.json({ error: "Unknown model provider." }, { status: 400, headers });
  if (!hasAgentProvider(provider.data)) return NextResponse.json({ error: "The model provider has no API key." }, { status: 503, headers });
  try {
    return NextResponse.json({ models: await listAgentChatModels(provider.data) }, { headers });
  } catch {
    return NextResponse.json({ error: "The provider's model list is unavailable." }, { status: 502, headers });
  }
}
