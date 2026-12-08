import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, encodeEventTopics, parseAbiItem, toEventSelector, toFunctionSelector } from "viem";
import { DELETE, GET, POST } from "@/app/api/chat/route";
import { GET as GET_MODELS } from "@/app/api/chat/models/route";
import { interactionDraftSchema, validateWriteDraft } from "@/lib/agent/contracts";
import { agentModelRegistry } from "@/lib/server/agent-models";
import { createAgentTools } from "@/lib/server/agent-tools";
import { createSqliteStore, getSqliteStore } from "@/lib/server/sqlite-store";

vi.mock("ai", async (importOriginal) => ({
  ...await importOriginal<typeof import("ai")>(),
  createProviderRegistry: () => ({ languageModel: vi.fn() }),
}));
vi.mock("@/lib/server/sqlite-store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/server/sqlite-store")>(),
  getSqliteStore: vi.fn(),
}));
const { getTransaction, getTransactionReceipt, readContract, simulateContract } = vi.hoisted(() => ({
  getTransaction: vi.fn(),
  getTransactionReceipt: vi.fn(),
  readContract: vi.fn<() => Promise<unknown>>(async () => "TST"),
  simulateContract: vi.fn(),
}));
vi.mock("viem", async (importOriginal) => ({
  ...await importOriginal<typeof import("viem")>(),
  createPublicClient: () => ({ readContract, getTransaction, getTransactionReceipt, simulateContract, getBlockNumber: async () => BigInt(10) }),
}));

const route = "http://localhost:3006/api/chat";
const address = "0x1111111111111111111111111111111111111111";
const abi = [
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "deposit", stateMutability: "payable", inputs: [], outputs: [] },
] as const;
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
  vi.stubEnv("OPENAI_API_KEY", "test-openai");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
  vi.stubEnv("DEEPSEEK_API_KEY", "");
  vi.stubEnv("AI_DEFAULT_MODEL", "openai/gpt-5-mini");
  vi.mocked(agentModelRegistry.languageModel).mockReset();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    const headers = new Headers(init?.headers);
    switch (url.hostname) {
      case "api.openai.com":
        if (headers.get("Authorization") !== "Bearer test-openai") throw new Error("OpenAI key was not forwarded.");
        return Response.json({ data: [{ id: "gpt-5-mini" }, { id: "whisper-1" }, { id: "unknown" }] });
      case "api.anthropic.com":
        if (headers.get("x-api-key") !== "test-anthropic") throw new Error("Anthropic key was not forwarded.");
        return Response.json({ data: [{
          id: "claude-sonnet-4-6", display_name: "Claude Sonnet 4.6",
          capabilities: { effort: { supported: true, high: { supported: true }, low: { supported: false } } },
        }], has_more: false });
      case "generativelanguage.googleapis.com":
        if (headers.get("x-goog-api-key") !== "test-google") throw new Error("Google key was not forwarded.");
        return url.searchParams.has("pageToken")
          ? Response.json({ models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"], thinking: true }] })
          : Response.json({ models: [{ name: "models/gemini-embedding-001", supportedGenerationMethods: ["embedContent"] }], nextPageToken: "next" });
      case "api.deepseek.com":
        if (headers.get("Authorization") !== "Bearer test-deepseek") throw new Error("DeepSeek key was not forwarded.");
        return Response.json({ data: [{ id: "deepseek-flash", name: "DeepSeek Flash", effort: { supported_levels: ["max"] } }] });
      default:
        throw new Error("Unexpected outbound request.");
    }
  }));
  vi.stubEnv("ETHERSCAN_API_KEY", "");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  store.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("Contract Assistant", () => {
  it("imports, reads and persists the tool results in a browser-scoped transcript", async () => {
    const model = new MockLanguageModelV4({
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
    });
    vi.mocked(agentModelRegistry.languageModel).mockReturnValue(model);

    const init = GET(new NextRequest(route));
    const cookie = init.headers.get("Set-Cookie")?.split(";")[0] ?? "";
    const response = await POST(new NextRequest(route, {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({
        message: { id: "user-1", role: "user", parts: [{ type: "text", text: userText }] },
        model: "anthropic/claude-sonnet-4-6",
        reasoning: "high",
        context: { chainId: 1, contractId: null, locale: "en" },
      }),
    }));
    expect(response.status).toBe(200);
    const stream = await response.text();
    expect(stream).toContain("The symbol is TST.");
    expect(agentModelRegistry.languageModel).toHaveBeenCalledWith("anthropic/claude-sonnet-4-6");
    expect(model.doStreamCalls.map(({ reasoning }) => reasoning)).toEqual(["high", "high", "high"]);
    expect(model.doStreamCalls[0].tools).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "list_contract_directories" }),
      expect.objectContaining({ name: "list_directory_contracts" }),
      expect.objectContaining({ name: "batch_read_contracts" }),
      expect.objectContaining({ name: "lookup_signature" }),
      expect.objectContaining({ name: "decode_transaction" }),
      expect.objectContaining({ name: "inspect_diamond" }),
    ]));
    expect(store.listHistory({ chainId: 1 })).toMatchObject([{ contractId: 1, methodName: "symbol", result: "TST" }]);
    const restored = await GET(new NextRequest(route, { headers: { Cookie: cookie } })).json();
    expect(restored.messages).toHaveLength(2);
    expect(restored.messages[1].parts).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "tool-import_contract", state: "output-available" }),
      expect.objectContaining({ type: "tool-read_contract", state: "output-available" }),
    ]));
    expect(await GET(new NextRequest(route)).json()).toMatchObject({ messages: [] });
  });

  it("lists only tool-capable providers and returns the selected provider's reasoning levels", async () => {
    const catalog = await GET_MODELS(new NextRequest(`${route}/models`));
    expect(await catalog.json()).toMatchObject({
      providers: [{ id: "openai", name: "OpenAI" }, { id: "anthropic", name: "Anthropic" }],
      defaultProvider: "openai",
      defaultModelId: "openai/gpt-5-mini",
    });
    const models = await GET_MODELS(new NextRequest(`${route}/models?provider=anthropic`));
    expect(await models.json()).toEqual({
      models: [{ id: "anthropic/claude-sonnet-4-6", name: "Claude Sonnet 4.6", provider: "anthropic", reasoning: ["high"] }],
    });
  });

  it("lists native Google and DeepSeek models and preserves official capability precedence", async () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-google");
    vi.stubEnv("DEEPSEEK_API_KEY", "test-deepseek");
    const google = await GET_MODELS(new NextRequest(`${route}/models?provider=google`));
    expect(await google.json()).toMatchObject({ models: [{ id: "google/gemini-2.5-flash" }] });
    const deepseek = await GET_MODELS(new NextRequest(`${route}/models?provider=deepseek`));
    expect(await deepseek.json()).toMatchObject({ models: [{ id: "deepseek/deepseek-flash", reasoning: ["max"] }] });
    const openai = await GET_MODELS(new NextRequest(`${route}/models?provider=openai`));
    expect(await openai.json()).toMatchObject({ models: [{ id: "openai/gpt-5-mini", reasoning: ["minimal", "low", "medium", "high"] }] });
  });

  it("replays DeepSeek reasoning for later turns without returning it to the browser", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "test-deepseek");
    const model = new MockLanguageModelV4({
      doStream: [1, 2].map(() => ({
        stream: simulateReadableStream({
          chunks: [
            { type: "reasoning-start", id: "reasoning" },
            { type: "reasoning-delta", id: "reasoning", delta: "private replay data" },
            { type: "reasoning-end", id: "reasoning" },
            { type: "text-start", id: "answer" },
            { type: "text-delta", id: "answer", delta: "Visible answer" },
            { type: "text-end", id: "answer" },
            { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
          ],
        }),
      })),
    });
    vi.mocked(agentModelRegistry.languageModel).mockReturnValue(model);
    const cookie = GET(new NextRequest(route)).headers.get("Set-Cookie")?.split(";")[0] ?? "";
    for (const id of ["first", "second"]) {
      const response = await POST(new NextRequest(route, {
        method: "POST",
        headers: { Cookie: cookie },
        body: JSON.stringify({
          message: { id, role: "user", parts: [{ type: "text", text: "Read contract" }] },
          context: { chainId: 1, contractId: null, locale: "en" },
          model: "deepseek/deepseek-flash",
          reasoning: "max",
        }),
      }));
      const stream = await response.text();
      expect(stream).toContain("Visible answer");
      expect(stream).not.toContain("private replay data");
    }
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain("private replay data");
    expect(await GET(new NextRequest(route, { headers: { Cookie: cookie } })).text()).not.toContain("private replay data");
  });

  it("rejects unknown models and unsupported effort before calling a model", async () => {
    const cookie = GET(new NextRequest(route)).headers.get("Set-Cookie")?.split(";")[0] ?? "";
    const request = (model: string, reasoning: string) => new NextRequest(route, {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({
        message: { id: "user-invalid", role: "user", parts: [{ type: "text", text: "Read contract" }] },
        context: { chainId: 1, contractId: null, locale: "en" },
        model, reasoning,
      }),
    });
    expect((await POST(request("unknown/model", "provider-default"))).status).toBe(400);
    expect((await POST(request("anthropic/claude-sonnet-4-6", "medium"))).status).toBe(400);
    expect(agentModelRegistry.languageModel).not.toHaveBeenCalled();
    expect(await GET(new NextRequest(route, { headers: { Cookie: cookie } })).json()).toMatchObject({ messages: [] });
  });

  it("recognizes browser same-origin requests behind Next's internal origin and rejects cross-origin callers", async () => {
    const headers = { Origin: "http://127.0.0.1:3006", "Sec-Fetch-Site": "same-origin" };
    expect(GET(new NextRequest(route, { headers })).status).toBe(200);
    expect(await POST(new NextRequest(route, {
      method: "POST", headers: { ...headers, "Sec-Fetch-Site": "cross-site" },
    }))).toMatchObject({ status: 403 });
  });

  it("clears only the current browser's saved conversation when no reply is in progress", async () => {
    const first = GET(new NextRequest(route)).cookies.get("evmclick-agent-session")!;
    const second = GET(new NextRequest(route)).cookies.get("evmclick-agent-session")!;
    const request = (cookie: typeof first, method = "GET", site = "same-origin") => new NextRequest(route, {
      method,
      headers: { Cookie: `${cookie.name}=${cookie.value}`, "Sec-Fetch-Site": site },
    });
    const message = { id: "saved", role: "user" as const, parts: [{ type: "text" as const, text: "Previous message" }] };
    const now = Date.now();
    store.startAgentChatTurn(first.value, "first-turn", message, now, now + 75_000);
    store.startAgentChatTurn(second.value, "second-turn", message, now, now + 75_000);

    expect(DELETE(request(first, "DELETE", "cross-site")).status).toBe(403);
    expect(DELETE(request(first, "DELETE")).status).toBe(409);
    expect(await GET(request(first)).json()).toMatchObject({ messages: [message] });
    store.finishAgentChatTurn(first.value, "first-turn", [message]);

    expect(DELETE(request(first, "DELETE")).status).toBe(204);
    expect(DELETE(request(first, "DELETE")).status).toBe(204);
    expect(await GET(request(first)).json()).toMatchObject({ messages: [] });
    expect(await GET(request(second)).json()).toMatchObject({ messages: [message] });
    expect(store.startAgentChatTurn(first.value, "next-turn", { ...message, id: "new" }, now, now + 75_000))
      .toEqual([{ ...message, id: "new" }]);
  });

  it("retains the saved ABI and only prepares a draft for a valid write function", async () => {
    const tools = createAgentTools(store, userText);
    const input = { chainId: 1, address, name: "Test" };
    expect(await tools.import_contract.execute(input, execution)).toMatchObject({ status: "imported" });
    expect(await tools.import_contract.execute({ ...input, name: "Changed" }, execution)).toMatchObject({ status: "existing" });
    expect(store.getContractById(1)?.name).toBe("Test");
    const draft = await tools.prepare_write.execute({ contractId: 1, signature: "deposit()", params: [], valueInput: "0.01" }, execution);
    expect(draft).toMatchObject({ address, signature: "deposit()", valueInput: "0.01" });
    expect(validateWriteDraft(store.getContractById(1)?.abi, interactionDraftSchema.parse(draft))).toBe("deposit()");
    expect(() => tools.prepare_write.execute({ contractId: 1, signature: "symbol()", params: [], valueInput: "" }, execution)).toThrow("read-only");
    expect(store.listHistory()).toEqual([]);
  });

  it("lists saved contract directories and pages through only the selected directory", async () => {
    const directory = store.createDirectory({ name: "Tokens", chainId: 1 });
    const empty = store.createDirectory({ name: "Empty", chainId: 1 });
    const otherChain = store.createDirectory({ name: "Tokens", chainId: 56 });
    const contracts = Array.from({ length: 31 }, (_, index) => {
      const address = `0x${(index + 1).toString(16).padStart(40, "0")}`;
      const name = `Token ${index + 1}`;
      const { id } = store.upsertContract({ name, address, chainId: 1, abi, directoryId: directory.id });
      return { id, name, address, chainId: 1 };
    });
    store.upsertContract({ name: "Ungrouped", address, chainId: 1, abi });
    store.upsertContract({ name: "Other network", address, chainId: 56, abi, directoryId: otherChain.id });
    const tools = createAgentTools(store, "");

    expect(await tools.list_contract_directories.execute({ chainId: 1 }, execution)).toEqual([empty, directory]);
    expect(await tools.list_contract_directories.execute({ chainId: null }, execution)).toEqual([empty, directory, otherChain]);
    expect(await tools.list_directory_contracts.execute({ chainId: 1, directoryId: directory.id, offset: 0 }, execution)).toEqual({
      directory,
      total: 31,
      nextOffset: 30,
      contracts: contracts.slice(1).reverse(),
    });
    expect(await tools.list_directory_contracts.execute({ chainId: 1, directoryId: directory.id, offset: 30 }, execution)).toEqual({
      directory,
      total: 31,
      nextOffset: null,
      contracts: contracts.slice(0, 1),
    });
    expect(await tools.list_directory_contracts.execute({ chainId: 1, directoryId: empty.id, offset: 0 }, execution))
      .toEqual({ directory: empty, total: 0, nextOffset: null, contracts: [] });
    expect(() => tools.list_directory_contracts.execute({ chainId: 1, directoryId: otherChain.id, offset: 0 }, execution))
      .toThrow("The directory is no longer in the catalog for this network.");
  });

  it("decodes receipt events against the saved ABI and runs deterministic EVM tools", async () => {
    const event = parseAbiItem("event ValueSet(uint256 value)");
    const hash = `0x${"12".repeat(32)}`;
    store.upsertContract({ name: "Test", address, chainId: 1, abi: [event] });
    getTransactionReceipt.mockResolvedValueOnce({
      status: "success", blockNumber: BigInt(10),
      logs: [{
        address, logIndex: 0, topics: encodeEventTopics({ abi: [event], eventName: "ValueSet" }),
        data: encodeAbiParameters(event.inputs, [BigInt(42)]),
      }],
    });
    const tools = createAgentTools(store, "");
    expect(await tools.decode_receipt_logs.execute({ chainId: 1, hash, offset: 0 }, execution))
      .toMatchObject({ hash, logs: [{ decoded: { name: "ValueSet", params: [{ value: "42" }] } }] });
    expect(await tools.use_evm_tool.execute({
      operation: "parse_units", input: "1", decimals: 18, types: null,
    }, execution)).toMatchObject({ result: "1000000000000000000" });
  });

  it("encodes calldata and constructor arguments, then decodes an actual transaction shape", async () => {
    const transfer = parseAbiItem("function transfer(address recipient, uint256 amount) returns (bool)");
    const constructor = { type: "constructor", stateMutability: "nonpayable", inputs: [{ name: "amount", type: "uint256" }] } as const;
    const { id } = store.upsertContract({ name: "Token", address, chainId: 1, abi: [transfer, constructor] });
    const tools = createAgentTools(store, "");
    const encoded = await tools.encode_calldata.execute({
      contractId: id, signature: "transfer(address,uint256)", params: [address, "42"],
    }, execution);
    expect(encoded).toMatchObject({ selector: "0xa9059cbb" });
    const data = "data" in encoded ? encoded.data : "";
    expect(await tools.decode_calldata.execute({ contractId: id, data }, execution)).toMatchObject({
      signature: "transfer(address,uint256)", params: [{ value: address }, { value: "42" }],
    });
    expect(await tools.encode_calldata.execute({ contractId: id, signature: "constructor", params: ["42"] }, execution))
      .toMatchObject({ data: encodeAbiParameters([{ type: "uint256" }], [BigInt(42)]) });

    getTransaction.mockResolvedValueOnce({ from: address, to: address, input: data, value: BigInt(0), blockNumber: BigInt(10) });
    getTransactionReceipt.mockResolvedValueOnce({ status: "success", gasUsed: BigInt(21000), logs: [] });
    expect(await tools.decode_transaction.execute({ chainId: 1, hash: `0x${"12".repeat(32)}` }, execution))
      .toMatchObject({ status: "success", gasUsed: "21000", call: { signature: "transfer(address,uint256)" } });
  });

  it("runs a read-only Multicall3 batch and reports each result", async () => {
    const abi = [parseAbiItem("function decimals() view returns (uint8)")];
    const { id } = store.upsertContract({ name: "Token", address, chainId: 1, abi });
    const calls = [{ contractId: id, signature: "decimals()", params: [] }];
    simulateContract.mockResolvedValueOnce({ result: [{ success: true, returnData: encodeAbiParameters([{ type: "uint8" }], [18]) }] });
    const tools = createAgentTools(store, "");
    expect(await tools.batch_read_contracts.execute({ chainId: 1, calls }, execution))
      .toMatchObject({ chainId: 1, results: [{ value: "18", success: true, label: "decimals()" }] });
    expect(simulateContract).toHaveBeenCalledWith(expect.objectContaining({ functionName: "aggregate3", args: [[
      expect.objectContaining({ target: address, allowFailure: true }),
    ]] }));
    await expect(tools.batch_read_contracts.execute({ chainId: 146, calls }, execution)).rejects.toThrow("selected network");
  });

  it("looks up selectors and decodes raw events using the saved ABI", async () => {
    const event = parseAbiItem("event ValueSet(uint256 value)");
    const topic = toEventSelector(event);
    const { id } = store.upsertContract({ name: "Test", address, chainId: 1, abi: [event] });
    const tools = createAgentTools(store, "");
    expect(await tools.abi_selectors.execute({ contractId: id, search: "ValueSet" }, execution))
      .toMatchObject({ total: 1, entries: [{ selector: topic, type: "event" }] });
    expect(await tools.lookup_signature.execute({ chainId: 1, selector: topic }, execution))
      .toMatchObject({ candidates: [expect.objectContaining({ source: "local", name: "ValueSet(uint256)" })] });
    const data = encodeAbiParameters(event.inputs, [BigInt(42)]);
    expect(await tools.decode_raw_log.execute({ chainId: 1, topics: [topic], data, contractId: null, signature: null }, execution))
      .toMatchObject({ matches: [{ source: "local", name: "ValueSet", params: [{ value: "42" }] }] });
  });

  it("inspects Diamond facets and combines them with saved ABI signatures", async () => {
    const selectors = ["facets()", "facetAddresses()", "facetAddress(bytes4)", "facetFunctionSelectors(address)"]
      .map(toFunctionSelector);
    store.upsertContract({ name: "Diamond", address, chainId: 1, abi: [parseAbiItem("function facetAddresses() view returns (address[])")] });
    readContract
      .mockResolvedValueOnce([{ facetAddress: address, functionSelectors: selectors }])
      .mockResolvedValueOnce([address])
      .mockResolvedValueOnce(address)
      .mockResolvedValueOnce(selectors)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false);
    const tools = createAgentTools(store, "");
    expect(await tools.inspect_diamond.execute({ chainId: 1, address }, execution))
      .toMatchObject({ diamond: true, facetCount: 1, facets: [{
        address, methodCount: 4, methods: expect.arrayContaining([{ selector: selectors[1], signature: "facetAddresses()" }]),
      }] });
  });

  it("uses exact base and UTC converters and supports bytes32 round trips", async () => {
    const tools = createAgentTools(store, "");
    expect(await tools.convert_base.execute({ input: "0xffffffffffffffff", from: "16", to: "10" }, execution))
      .toEqual({ result: "18446744073709551615" });
    expect(await tools.convert_timestamp.execute({ direction: "utc_to_timestamp", input: "2025-01-01T00:00:00Z" }, execution))
      .toMatchObject({ seconds: 1735689600, milliseconds: 1735689600000 });
    expect(await tools.convert_timestamp.execute({ direction: "timestamp_to_utc", input: "1735689600000" }, execution))
      .toMatchObject({ result: "2025-01-01 00:00:00 UTC" });
    const encoded = await tools.use_evm_tool.execute({ operation: "string_to_bytes32", input: "EVM", decimals: null, types: null }, execution);
    expect(await tools.use_evm_tool.execute({
      operation: "bytes32_to_string", input: String("result" in encoded ? encoded.result : ""), decimals: null, types: null,
    }, execution)).toMatchObject({ result: "EVM" });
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
