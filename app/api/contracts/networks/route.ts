import { apiResponses } from "@/app/api/_lib/responses";
import { getSqliteStore } from "@/lib/server/sqlite-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { ok, fail } = apiResponses(request);
  try {
    return ok(getSqliteStore().listCatalogChainIds());
  } catch (error) {
    return fail(error);
  }
}
