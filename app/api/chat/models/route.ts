import { NextRequest, NextResponse } from "next/server";
import { defaultGatewayChatModel, listGatewayChatModels, listGatewayChatProviders } from "@/lib/server/agent-models";

export async function GET(request: NextRequest) {
  try {
    const models = await listGatewayChatModels();
    const provider = request.nextUrl.searchParams.get("provider");
    if (provider) {
      return NextResponse.json({ models: models.filter((model) => model.provider === provider) });
    }
    const defaultModel = models.find(({ id }) => id === defaultGatewayChatModel()) ?? models[0];
    return NextResponse.json({
      providers: listGatewayChatProviders(models),
      defaultModel: defaultModel ?? null,
    });
  } catch {
    return NextResponse.json({ error: "AI Gateway model catalog is unavailable." }, { status: 502 });
  }
}
