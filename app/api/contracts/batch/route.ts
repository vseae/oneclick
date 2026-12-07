import { apiResponses } from "@/app/api/_lib/responses";
import { getSqliteStore } from "@/lib/server/sqlite-store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const { ok, fail, t } = apiResponses(request);
  try {
    const body = (await request.json()) as { contracts?: unknown };
    if (!Array.isArray(body?.contracts)) {
      throw new Error("contracts 必须是数组");
    }
    const results = getSqliteStore().upsertContractsBatch(body.contracts);
    return ok(results.map((result) => result.success ? result : { ...result, error: t(result.error ?? "未知错误") }));
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: Request) {
  const { ok, fail } = apiResponses(request);
  try {
    const { ids, chainId, ...destination } = await request.json();
    return ok(getSqliteStore().moveContractsToDirectory(ids, chainId, destination));
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: Request) {
  const { emptyOk, fail } = apiResponses(request);
  try {
    const { ids, chainId } = await request.json();
    getSqliteStore().deleteContracts(ids, chainId);
    return emptyOk();
  } catch (error) {
    return fail(error);
  }
}
