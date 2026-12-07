import { NextResponse } from "next/server";
import { negotiateLocale } from "@/lib/i18n/locale";
import { createTranslator } from "@/lib/i18n/translate";

export function apiResponses(request: Request) {
  const locale = negotiateLocale(request.headers.get("accept-language"));
  const headers = { "Content-Language": locale, Vary: "Accept-Language" };
  const t = createTranslator(locale);

  return {
    t,
    ok<T>(data: T) {
      return NextResponse.json({ data }, { headers });
    },
    emptyOk() {
      return NextResponse.json({ data: null }, { headers });
    },
    fail(error: unknown, status = 400) {
      const message = error instanceof SyntaxError
        ? t("JSON 请求内容格式错误")
        : error instanceof Error ? t(error.message) : t("请求失败");
      return NextResponse.json({ error: message }, { status, headers });
    },
  };
}

export function parsePositiveId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("id 必须是正整数");
  }
  return id;
}

export function parseOptionalPositiveInteger(value: string | null): number | undefined {
  if (value === null || value === "") {
    return undefined;
  }
  const numberValue = Number(value);
  if (!Number.isInteger(numberValue) || numberValue <= 0) {
    throw new Error("值必须是正整数");
  }
  return numberValue;
}
