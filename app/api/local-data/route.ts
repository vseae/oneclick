import { apiResponses } from "@/app/api/_lib/responses";
import { getSqliteStore } from "@/lib/server/sqlite-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { ok, fail } = apiResponses(request);
  try {
    return ok(getSqliteStore().exportLocalData());
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  const { ok, fail } = apiResponses(request);
  try {
    return ok(getSqliteStore().importLocalData(await request.json()));
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: Request) {
  const { emptyOk, fail } = apiResponses(request);
  try {
    getSqliteStore().clearAllLocalData();
    return emptyOk();
  } catch (error) {
    return fail(error);
  }
}
