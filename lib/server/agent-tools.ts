import { tool } from "ai";
import { createPublicClient, decodeAbiParameters, encodeAbiParameters, http, isHex, keccak256, toBytes, type Address, type Hex } from "viem";
import { z } from "zod";
import { abiSignature, functionAbi, normalizeAbi, parseParameter } from "@/lib/abi";
import { findContractFunction, validateWriteDraft, type ContractReference } from "@/lib/agent/contracts";
import { SUPPORTED_CHAINS } from "@/lib/chains";
import { contractAddressSchema, contractNameSchema, parseAbiText } from "@/lib/contract-validation";
import { formatResult, isReadMethod, parseMethodParams } from "@/lib/contract-utils";
import { formatAmount, parseAmount, stringToBytes32 } from "@/lib/convert";
import { decodeRawLogWithAbi } from "@/lib/event-log";
import { getNativeChain } from "@/lib/native-currency";
import { resolveContractAbi } from "@/lib/server/contract-abi-lookup";
import { getSqliteStore } from "@/lib/server/sqlite-store";

const chainIdSchema = z.number().int().positive().describe("EVM chain ID from the supported networks");
const contractIdSchema = z.number().int().positive().describe("Saved catalog ID returned by a tool or the current workspace");
const argumentSchema = z.array(z.string().max(8000)).max(50)
  .describe("Arguments in ABI order as raw text. Integers must be decimal strings; arrays and tuples use JSON.");
const callSchema = z.object({
  contractId: contractIdSchema,
  signature: z.string().max(1000).describe("Canonical ABI function signature, e.g. balanceOf(address)"),
  params: argumentSchema,
});

function publicClient(chainId: number) {
  const chain = getNativeChain(chainId);
  if (!chain) throw new Error("Unsupported RPC network. Use a network configured in EVMClick.");
  return createPublicClient({ chain, transport: http(undefined, { timeout: 8000, retryCount: 0 }) });
}

function reference({ id, chainId, address, name }: ContractReference): ContractReference {
  return { id, chainId, address, name };
}

function safeJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_, item: unknown) => typeof item === "bigint" ? item.toString() : item));
}

function savedContract(store: ReturnType<typeof getSqliteStore>, id: number) {
  const contract = store.getContractById(id);
  if (!contract) throw new Error("The contract is no longer in the catalog.");
  return contract;
}

function suppliedAbi(text: string) {
  const block = text.match(/\x60\x60\x60(?:json)?[ \t]*\r?\n([\s\S]+?)\x60\x60\x60/i)?.[1];
  const trimmed = text.trim();
  const candidate = block?.trim() ?? (trimmed.startsWith("[") ? trimmed : undefined);
  return candidate?.startsWith("[") ? parseAbiText(candidate) : undefined;
}

export function createAgentTools(store: ReturnType<typeof getSqliteStore>, userText: string) {
  return {
    list_contracts: tool({
      description: "Find saved contracts by name or address on a network. Supply a search for large catalogs.",
      inputSchema: z.object({ chainId: chainIdSchema, search: z.string().max(120) }),
      execute: ({ chainId, search }) => {
        const term = search.trim().toLowerCase();
        return store.listContractsByChainId(chainId)
          .filter(({ name, address }) => name.toLowerCase().includes(term) || address.includes(term))
          .slice(0, 30).map(reference);
      },
    }),
    import_contract: tool({
      description: "Save a contract explicitly requested by the user. Uses a user-pasted JSON ABI or a verified explorer ABI. Keeps existing catalog entries.",
      inputSchema: z.object({
        chainId: chainIdSchema,
        address: contractAddressSchema,
        name: contractNameSchema.nullable().describe("User-supplied name, or null"),
      }),
      execute: async ({ chainId, address, name }, { abortSignal }) => {
        const target = address.toLowerCase();
        const existing = store.listContractsByChainId(chainId).find((item) => item.address === target);
        if (existing) return { status: "existing" as const, contract: reference(existing) };

        let abi = suppliedAbi(userText);
        let verifiedName: string | undefined;
        let abiSourceAddress: string | undefined;
        if (!abi) {
          const apiKey = process.env.ETHERSCAN_API_KEY?.trim();
          if (apiKey) {
            const lookup = await resolveContractAbi(apiKey, chainId, target);
            const source = lookup.implementation?.match ? lookup.implementation : lookup.contract;
            abi = source.match?.abi;
            verifiedName = source.match?.name;
            abiSourceAddress = source.match ? source.address : undefined;
          }
        }
        const contractName = name ?? verifiedName ?? target;
        if (!abi) return { status: "needs_abi" as const, chainId, address: target, name: contractName };

        abortSignal?.throwIfAborted();
        const concurrent = store.listContractsByChainId(chainId).find((item) => item.address === target);
        if (concurrent) return { status: "existing" as const, contract: reference(concurrent) };
        const { id } = store.upsertContract({ chainId, address: target, name: contractName, abi });
        return { status: "imported" as const, contract: reference(savedContract(store, id)), abiSourceAddress };
      },
    }),
    inspect_contract: tool({
      description: "Inspect function signatures and their mutability or event signatures in a saved ABI. Use before guessing a signature.",
      inputSchema: z.object({ contractId: contractIdSchema, search: z.string().max(150) }),
      execute: ({ contractId, search }) => {
        const contract = savedContract(store, contractId);
        const term = search.trim().toLowerCase();
        const entries = normalizeAbi(contract.abi).flatMap((item) => {
          if (item.type !== "function" && item.type !== "event") return [];
          const signature = abiSignature(item);
          return signature.toLowerCase().includes(term)
            ? [{ signature, type: item.type, mutability: item.type === "function" ? item.stateMutability : undefined }]
            : [];
        });
        return { contract: reference(contract), matches: entries.length, entries: entries.slice(0, 60) };
      },
    }),
    read_contract: tool({
      description: "Run a saved contract's view or pure function using its network and record the result in System Log.",
      inputSchema: callSchema.extend({
        account: contractAddressSchema.nullable().describe("Explicit eth_call sender if relevant, otherwise null"),
      }),
      execute: async ({ contractId, signature, params, account }, { abortSignal }) => {
        const contract = savedContract(store, contractId);
        const method = findContractFunction(contract.abi, signature);
        if (!isReadMethod(method)) throw new Error("Only view and pure functions can run here.");
        if (params.length !== method.inputs.length) throw new Error("The argument count does not match the ABI.");
        const args = parseMethodParams(method, params);
        const history = {
          contractId, contractAddress: contract.address, contractName: contract.name,
          chainId: contract.chainId, methodType: "read" as const, methodName: method.name,
          params: args.map(safeJson),
        };
        let result: string;
        try {
          result = formatResult(await publicClient(contract.chainId).readContract({
            address: contract.address as Address, abi: functionAbi(method, contract.abi),
            functionName: method.name, args, account: (account ?? undefined) as Address | undefined,
          }));
        } catch {
          abortSignal?.throwIfAborted();
          const error = "The read failed. Check the network, arguments and saved ABI.";
          store.addHistory({ ...history, error });
          return { contract: reference(contract), signature, error };
        }
        abortSignal?.throwIfAborted();
        store.addHistory({ ...history, result });
        return { contract: reference(contract), signature, result: result.slice(0, 12000), truncated: result.length > 12000 };
      },
    }),
    prepare_write: tool({
      description: "Prepare an Interaction Draft for a saved write function. The user opens it, reviews it, and signs with their wallet.",
      inputSchema: callSchema.extend({
        valueInput: z.string().max(120).describe("Amount in native currency as decimal text, or empty for zero"),
      }),
      execute: ({ contractId, signature, params, valueInput }) => {
        const contract = savedContract(store, contractId);
        const draft = { ...reference(contract), signature, params, valueInput };
        validateWriteDraft(contract.abi, draft);
        return draft;
      },
    }),
    list_system_log: tool({
      description: "Show recent EVMClick operations. This is the app's System Log, including reads and submitted writes.",
      inputSchema: z.object({ chainId: chainIdSchema, contractId: contractIdSchema.nullable() }),
      execute: ({ chainId, contractId }) => store.listHistory({ chainId, contractId: contractId ?? undefined, limit: 12 })
        .map(({ timestamp, chainId, contractName, contractAddress, methodName, methodType, result, error, txHash }) =>
          ({ timestamp, chainId, contractName, contractAddress, methodName, methodType, result: result?.slice(0, 1200), error, txHash })),
    }),
    decode_receipt_logs: tool({
      description: "Fetch a transaction receipt and decode its on-chain event logs using saved ABIs for the emitting address.",
      inputSchema: z.object({
        chainId: chainIdSchema,
        hash: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
        offset: z.number().int().min(0).max(10000).describe("Log offset. Use zero for the first page."),
      }),
      execute: async ({ chainId, hash, offset }) => {
        const receipt = await publicClient(chainId).getTransactionReceipt({ hash: hash as Hex });
        const byAddress = new Map(store.listContractsByChainId(chainId).map((item) => [item.address, item.abi]));
        const logs = receipt.logs.slice(offset, offset + 12).map((log) => {
          const abi = byAddress.get(log.address.toLowerCase());
          if (abi) {
            try {
              const decoded = decodeRawLogWithAbi(abi, { topics: log.topics, data: log.data });
              return { address: log.address, logIndex: log.logIndex, decoded: safeJson(decoded) };
            } catch {
              // Keep unmatched logs inspectable as raw data.
            }
          }
          return { address: log.address, logIndex: log.logIndex, topics: log.topics, data: log.data.slice(0, 2048), dataTruncated: log.data.length > 2048 };
        });
        return { chainId, hash, status: receipt.status, blockNumber: receipt.blockNumber.toString(), totalLogs: receipt.logs.length, offset, logs };
      },
    }),
    use_evm_tool: tool({
      description: "Run the project's deterministic unit conversion, ABI encoding and decoding, bytes32, Keccak-256, and selector tools.",
      inputSchema: z.object({
        operation: z.enum(["parse_units", "format_units", "string_to_bytes32", "keccak256_text", "abi_selector", "encode_abi", "decode_abi"]),
        input: z.string().max(8000).describe("Raw amount, UTF-8 text, canonical signature, hex ABI data, or a JSON array of ABI arguments"),
        decimals: z.number().int().min(0).max(255).nullable(),
        types: z.array(z.string().max(200)).max(50).nullable(),
      }),
      execute: ({ operation, input, decimals, types }) => {
        switch (operation) {
          case "parse_units": {
            if (decimals === null) throw new Error("Token decimals are required.");
            const result = parseAmount(input, decimals);
            if (!result.ok) throw new Error(result.error);
            return { operation, result: result.value.toString() };
          }
          case "format_units":
            if (decimals === null || !/^-?\d+$/.test(input)) throw new Error("An integer and token decimals are required.");
            return { operation, result: formatAmount(BigInt(input), decimals) };
          case "string_to_bytes32": {
            const result = stringToBytes32(input);
            if (!result.ok) throw new Error(result.error);
            return { operation, result: result.value };
          }
          case "keccak256_text":
            return { operation, result: keccak256(toBytes(input)) };
          case "abi_selector":
            if (!/^[\w$]+\(.*\)$/.test(input) || isHex(input)) throw new Error("A canonical function signature is required.");
            return { operation, result: keccak256(toBytes(input)).slice(0, 10) };
          case "decode_abi": {
            if (!isHex(input)) throw new Error("ABI response data must be hexadecimal.");
            return { operation, result: safeJson(decodeAbiParameters(types?.map(parseParameter) ?? [], input)) };
          }
          case "encode_abi": {
            const inputs = types?.map(parseParameter) ?? [];
            const values: unknown = JSON.parse(input);
            if (!Array.isArray(values) || values.length !== inputs.length) throw new Error("Provide one JSON argument for each ABI type.");
            const method = { type: "function", name: "encode", inputs, outputs: [], stateMutability: "pure" } as const;
            return { operation, result: encodeAbiParameters(inputs, parseMethodParams(method, values.map((value) => typeof value === "string" ? value : JSON.stringify(value)))) };
          }
        }
      },
    }),
  };
}

export const supportedAgentNetworks = SUPPORTED_CHAINS.map(({ id, name }) => `${name} (${id})`).join(", ");
