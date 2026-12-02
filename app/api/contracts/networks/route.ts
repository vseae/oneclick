import { fail, ok } from "@/app/api/_lib/responses";
import { getSqliteStore } from "@/lib/server/sqlite-store";

export const runtime = "nodejs";

export async function GET() {
  try {
    return ok(getSqliteStore().listCatalogChainIds());
  } catch (error) {
    return fail(error);
  }
}
