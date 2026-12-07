import { apiResponses, parsePositiveId } from "@/app/api/_lib/responses";
import { getSqliteStore } from "@/lib/server/sqlite-store";

export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const { ok, fail } = apiResponses(request);
  try {
    const { id: rawId } = await context.params;
    const id = parsePositiveId(rawId);
    return ok(getSqliteStore().getContractById(id));
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const { emptyOk, fail } = apiResponses(request);
  try {
    const { id: rawId } = await context.params;
    const id = parsePositiveId(rawId);
    const expectedAddressChainKey = new URL(request.url).searchParams.get("expectedAddressChainKey");
    getSqliteStore().updateContractById(id, await request.json(), expectedAddressChainKey);
    return emptyOk();
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const { emptyOk, fail } = apiResponses(request);
  try {
    const { id: rawId } = await context.params;
    const id = parsePositiveId(rawId);
    getSqliteStore().deleteContract(id);
    return emptyOk();
  } catch (error) {
    return fail(error);
  }
}
