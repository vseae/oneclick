import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/chat/route";
import { createAgentTools } from "@/lib/server/agent-tools";
import { createSqliteStore, getSqliteStore } from "@/lib/server/sqlite-store";

vi.mock("@ai-sdk/openai", () => ({ openai: vi.fn() }));
vi.mock("@/lib/server/sqlite-store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/server/sqlite-store")>(),
  getSqliteStore: vi.fn(),
}));
vi.mock("viem", async (importOriginal) => ({
  ...await importOriginal<typeof import("viem")>(),
  createPublicClient: () => ({ readContract: async () => "TST" }),
}));

const { openai } = await import("@ai-sdk/openai");
const route = "http://localhost:3006/api/chat";
const address = "0x1111111111111111111111111111111111111111";
const abi = [
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "deposit", stateMutability: "payable", inputs: [], outputs: [] },
];
const userText = ["Import this contract and read the symbol.", "```json", JSON.stringify(abi), "```"].join("\n");
const execution = { messages: [], toolCallId: "tool", context: {} };
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 2, text: 2, reasoning: 0 },
};

function toolStep(name: string, toolCallId: string, input: object) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: "tool-call" as const, toolName: name, toolCallId, input: JSON.stringify(input) },
        { type: "finish" as const, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage },
      ],
    }),
  };
}

let directory: string;
let store: ReturnType<typeof createSqliteStore>;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "evmclick-agent-"));
  store = createSqliteStore(join(directory, "app.sqlite"));
  vi.mocked(getSqliteStore).mockReturnValue(store);
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.stubEnv("ETHERSCAN_API_KEY", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  store.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("Contract Assistant", () => {
  it("imports, reads and persists the tool results in a browser-scoped transcript", async () => {
    vi.mocked(openai).mockReturnValue(new MockLanguageModelV4({
      doStream: [
        toolStep("import_contract", "import-1", { chainId: 1, address, name: "Test" }),
        toolStep("read_contract", "read-1", { contractId: 1, signature: "symbol()", params: [], account: null }),
        {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "text" },
              { type: "text-delta", id: "text", delta: "The symbol is TST." },
              { type: "text-end", id: "text" },
              { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
            ],
          }),
        },
      ],
    }) as unknown as ReturnType<typeof openai>);

    const init = GET(new NextRequest(route));
    const cookie = init.headers.get("Set-Cookie")?.split(";")[0] ?? "";
    const response = await POST(new NextRequest(route, {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({
        message: { id: "user-1", role: "user", parts: [{ type: "text", text: userText }] },
        context: { chainId: 1, contractId: null, locale: "en" },
      }),
    }));
    expect(response.status).toBe(200);
    const stream = await response.text();
    expect(stream).toContain("The symbol is TST.");
    expect(store.listHistory({ chainId: 1 })).toMatchObject([{ contractId: 1, methodName: "symbol", result: "TST" }]);
    const restored = await GET(new NextRequest(route, { headers: { Cookie: cookie } })).json();
    expect(restored.messages).toHaveLength(2);
    expect(restored.messages[1].parts).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "tool-import_contract", state: "output-available" }),
      expect.objectContaining({ type: "tool-read_contract", state: "output-available" }),
    ]));
    expect(await GET(new NextRequest(route)).json()).toMatchObject({ messages: [] });
  });

  it("retains the saved ABI and only prepares a draft for a valid write function", async () => {
    const tools = createAgentTools(store, userText);
    const input = { chainId: 1, address, name: "Test" };
    expect(await tools.import_contract.execute(input, execution)).toMatchObject({ status: "imported" });
    expect(await tools.import_contract.execute({ ...input, name: "Changed" }, execution)).toMatchObject({ status: "existing" });
    expect(store.getContractById(1)?.name).toBe("Test");
    expect(await tools.prepare_write.execute({ contractId: 1, signature: "deposit()", params: [], valueInput: "0.01" }, execution))
      .toMatchObject({ address, signature: "deposit()", valueInput: "0.01" });
    expect(() => tools.prepare_write.execute({ contractId: 1, signature: "symbol()", params: [], valueInput: "" }, execution)).toThrow("read-only");
    expect(store.listHistory()).toEqual([]);
  });

  it("keeps simultaneous turns from overwriting one another", () => {
    const message = { id: "first", role: "user", parts: [{ type: "text", text: "First" }] } as const;
    const first = { ...message, parts: [...message.parts] };
    const second = { ...first, id: "second" };
    expect(store.startAgentChatTurn("chat", "a", first, 100, 200)).toEqual([first]);
    expect(store.startAgentChatTurn("chat", "b", second, 110, 210)).toBeNull();
    expect(store.startAgentChatTurn("chat", "b", second, 210, 310)).toEqual([first, second]);
    store.finishAgentChatTurn("chat", "a", [first]);
    expect(store.loadAgentChat("chat")).toEqual([first, second]);
  });
});
