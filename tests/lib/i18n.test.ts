import { describe, expect, it } from "vitest";
import { GET as getAbi } from "@/app/api/contracts/abi/route";
import { POST as lookupNames } from "@/app/api/contracts/names/route";
import { apiResponses } from "@/app/api/_lib/responses";
import { negotiateLocale } from "@/lib/i18n/locale";
import { createTranslator } from "@/lib/i18n/translate";

describe("language negotiation", () => {
  it.each([
    [null, "zh-CN"],
    ["fr-FR", "zh-CN"],
    ["zh-CN", "zh-CN"],
    ["en-GB", "en"],
    ["zh-Hant-HK", "zh-TW"],
    ["zh-HK", "zh-TW"],
    ["zh-TW;q=0.2,en-US;q=0.9", "en"],
    ["en;q=0,zh-TW;q=0.8", "zh-TW"],
  ] as const)("negotiates %s as %s", (header, locale) => {
    expect(negotiateLocale(header)).toBe(locale);
  });

  it("interpolates translated strings without changing the argument values", () => {
    expect(createTranslator("en")("复制 {0} 的读取结果", "balanceOf(address)"))
      .toBe("Copy the result of balanceOf(address)");
  });
});

describe("API language responses", () => {
  it.each([
    ["en-US", "en", "Chain ID must be a positive integer"],
    ["zh-CN", "zh-CN", "链 ID 必须是正整数"],
    ["zh-TW", "zh-TW", "鏈 ID 必須是正整數"],
  ])("localizes a validation failure for %s", async (language, locale, error) => {
    const response = await getAbi(new Request("http://localhost/api/contracts/abi?chainId=-1", {
      headers: { "Accept-Language": language },
    }));
    expect(response.status).toBe(400);
    expect(response.headers.get("Content-Language")).toBe(locale);
    expect(response.headers.get("Vary")).toBe("Accept-Language");
    expect(await response.json()).toEqual({ error });
  });

  it("returns the same data envelope for localized success responses", async () => {
    const response = await lookupNames(new Request("http://localhost/api/contracts/names", {
      method: "POST",
      headers: { "Accept-Language": "zh-HK" },
      body: JSON.stringify({ chainId: 1, addresses: [] }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Language")).toBe("zh-TW");
    expect(await response.json()).toEqual({ data: {} });
  });

  it("localizes malformed JSON errors", async () => {
    const request = new Request("http://localhost/api/contracts", { headers: { "Accept-Language": "en" } });
    const response = apiResponses(request).fail(new SyntaxError("Unexpected end of JSON"));
    expect(await response.json()).toEqual({ error: "Malformed JSON body" });
  });
});
