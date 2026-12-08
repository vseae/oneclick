import { tool } from "ai";
import { createPublicClient, decodeAbiParameters, encodeAbiParameters, encodeFunctionData, http, isHex, keccak256, stringToBytes, toBytes, type Address, type Hex } from "viem";
import { z } from "zod";
import { abiSignature, functionAbi, normalizeAbi, parseParameter } from "@/lib/abi";
import { executeAggregate, type AggregateCall } from "@/lib/batch-read";
import { decodeContractCalldata } from "@/lib/calldata";
import { findContractFunction, validateWriteDraft, type ContractReference } from "@/lib/agent/contracts";
import { SUPPORTED_CHAINS } from "@/lib/chains";
import { contractAddressSchema, contractNameSchema, parseAbiText } from "@/lib/contract-validation";
import { formatResult, isReadMethod, parseAbiSelectors, parseMethodParams } from "@/lib/contract-utils";
import { bytes32ToString, formatAmount, formatBaseValue, parseAmount, parseBaseValue, parseDateTimeLocalUtc, parseEpochInput, stringToBytes32, toUtcString, utcPartsToEpochSeconds } from "@/lib/convert";
import { createDiamondClient, getFacetMethods, inspectDiamond } from "@/lib/diamond";
import { decodeRawLogWithAbi, decodeRawLogWithLocalAbis, decodeRawLogWithSignature, normalizeRawLogInput } from "@/lib/event-log";
import { sourceText } from "@/lib/i18n/translate";
import { formatNativeAmount, getNativeChain } from "@/lib/native-currency";
import { lookupSignatureCandidates } from "@/lib/signature-lookup";
import { resolveContractAbi } from "@/lib/server/contract-abi-lookup";
import { getSqliteStore } from "@/lib/server/sqlite-store";

const chainIdSchema = z.number().int().positive().describe("EVM chain ID from the supported networks");
const contractIdSchema = z.number().int().positive().describe("Saved catalog ID returned by a tool or the current workspace");
const transactionHashSchema = z.string().regex(/^0x[a-fA-F0-9]{64}$/);
const calldataSchema = z.string().max(64000).regex(/^0x(?:[a-fA-F0-9]{2})*$/);
const abiContractIdSchema = contractIdSchema.nullable().describe("Saved contract for the ABI, or null to use the latest user-pasted ABI");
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
  function selectAbi(contractId: number | null) {
    const abi = contractId === null ? suppliedAbi(userText) : savedContract(store, contractId).abi;
    if (!abi) throw new Error("Choose a saved contract or paste its JSON ABI into this message.");
    return normalizeAbi(abi);
  }

  function asReceiptLog(
    byAddress: ReadonlyMap<string, ReturnType<typeof normalizeAbi>>,
    log: { address: Address; logIndex: number | null; topics: readonly Hex[]; data: Hex },
  ) {
    const abi = byAddress.get(log.address.toLowerCase());
    if (abi) {
      try {
        const decoded = decodeRawLogWithAbi(abi, { topics: [...log.topics], data: log.data });
        return { address: log.address, logIndex: log.logIndex, decoded };
      } catch {
        // Keep unmatched logs inspectable as raw data.
      }
    }
    return { address: log.address, logIndex: log.logIndex, topics: log.topics, data: log.data.slice(0, 2048), dataTruncated: log.data.length > 2048 };
  }

  return {
    list_contract_directories: tool({
      description: "List saved contract directories, including empty directories. Returns directory IDs, names, and chain IDs.",
      inputSchema: z.object({
        chainId: chainIdSchema.nullable().describe("Current or requested network, or null when the user asks for all networks"),
      }),
      execute: ({ chainId }) => store.listDirectories(chainId ?? undefined),
    }),
    list_directory_contracts: tool({
      description: "List the saved contracts inside one directory. Get its directory ID and chain ID from list_contract_directories. Returns names, addresses, and saved contract IDs. Use nextOffset to fetch more results.",
      inputSchema: z.object({
        chainId: chainIdSchema,
        directoryId: z.number().int().positive().describe("Directory ID returned by list_contract_directories"),
        offset: z.number().int().min(0).describe("Use zero for the first page, then the returned nextOffset"),
      }),
      execute: ({ chainId, directoryId, offset }) => {
        const directory = store.listDirectories(chainId).find(({ id }) => id === directoryId);
        if (!directory) throw new Error("The directory is no longer in the catalog for this network.");
        const matches = store.listContractsByChainId(chainId).filter((contract) => contract.directoryId === directory.id);
        const contracts = matches.slice(offset, offset + 30).map(reference);
        const end = offset + contracts.length;
        return { directory, contracts, total: matches.length, nextOffset: end < matches.length ? end : null };
      },
    }),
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
    batch_read_contracts: tool({
      description: "Read multiple saved view or pure methods on a single chain in one Multicall3 request. Each call gets an independent result; useful for balances or token metadata.",
      inputSchema: z.object({
        chainId: chainIdSchema,
        calls: z.array(callSchema).min(1).max(20),
      }),
      execute: async ({ chainId, calls }, { abortSignal }) => {
        const entries: AggregateCall[] = calls.map((call, index) => {
          const contract = savedContract(store, call.contractId);
          if (contract.chainId !== chainId) throw new Error("All contracts in a batch must be on the selected network.");
          const method = findContractFunction(contract.abi, call.signature);
          if (!isReadMethod(method)) throw new Error("Batch calls must use view or pure functions.");
          if (call.params.length !== method.inputs.length) throw new Error("The argument count does not match the ABI.");
          const args = parseMethodParams(method, call.params);
          return {
            key: String(index), target: contract.address, address: contract.address,
            label: call.signature, fragment: method, abi: contract.abi, args,
            callData: encodeFunctionData({ abi: [method], functionName: method.name, args }),
          };
        });
        abortSignal?.throwIfAborted();
        const results = await executeAggregate(sourceText, publicClient(chainId), chainId, entries);
        return { chainId, results: results.map((result) => ({ ...result, value: result.value?.slice(0, 1200) })) };
      },
    }),
    abi_selectors: tool({
      description: "List function selectors, event topic hashes, and custom error selectors from a saved or user-pasted ABI.",
      inputSchema: z.object({ contractId: abiContractIdSchema, search: z.string().max(150) }),
      execute: ({ contractId, search }) => {
        const query = search.trim().toLowerCase();
        const entries = parseAbiSelectors(selectAbi(contractId)).filter(({ signature, selector }) =>
          signature.toLowerCase().includes(query) || selector.toLowerCase().includes(query));
        return { total: entries.length, entries: entries.slice(0, 60) };
      },
    }),
    lookup_signature: tool({
      description: "Reverse lookup a 4-byte selector or a 32-byte event topic against saved ABIs, 4byte.directory and Sourcify. Matches are candidates, not proof of a call's function.",
      inputSchema: z.object({ chainId: chainIdSchema, selector: z.string().max(80) }),
      execute: async ({ chainId, selector }, { abortSignal }) => {
        const timeout = AbortSignal.timeout(5000);
        const { candidates, normalized, errors } = await lookupSignatureCandidates(selector, chainId, {
          listContracts: store.listContractsByChainId,
          signal: abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout,
        });
        return { normalized, total: candidates.length, candidates: candidates.slice(0, 30), errors };
      },
    }),
    encode_calldata: tool({
      description: "Encode function calldata with its selector, or encode ABI constructor arguments. Uses a saved or user-pasted ABI and does not submit a transaction.",
      inputSchema: z.object({
        contractId: abiContractIdSchema,
        signature: z.string().max(1000).describe("Exact function signature or the literal constructor"),
        params: argumentSchema,
      }),
      execute: ({ contractId, signature, params }) => {
        const abi = selectAbi(contractId);
        if (signature === "constructor") {
          const inputs = abi.find((item) => item.type === "constructor")?.inputs ?? [];
          if (params.length !== inputs.length) throw new Error("The argument count does not match the constructor.");
          const method = { type: "function", name: "constructor", inputs, outputs: [], stateMutability: "pure" } as const;
          return { signature, data: encodeAbiParameters(inputs, parseMethodParams(method, params)) };
        }
        const method = findContractFunction(abi, signature);
        if (params.length !== method.inputs.length) throw new Error("The argument count does not match the ABI.");
        const data = encodeFunctionData({ abi: [method], functionName: method.name, args: parseMethodParams(method, params) });
        return { signature, selector: data.slice(0, 10), data };
      },
    }),
    decode_calldata: tool({
      description: "Decode calldata into the method signature and arguments using a saved or user-pasted ABI.",
      inputSchema: z.object({ contractId: abiContractIdSchema, data: calldataSchema }),
      execute: ({ contractId, data }) => {
        const call = decodeContractCalldata(selectAbi(contractId), data as Hex);
        if (!call) throw new Error("The supplied ABI has no function matching this selector.");
        return call;
      },
    }),
    decode_transaction: tool({
      description: "Look up a transaction by hash and decode its function call and receipt logs with saved ABIs. Includes addresses, value, status and block number.",
      inputSchema: z.object({ chainId: chainIdSchema, hash: transactionHashSchema }),
      execute: async ({ chainId, hash }) => {
        const client = publicClient(chainId);
        const [tx, receipt] = await Promise.all([
          client.getTransaction({ hash: hash as Hex }),
          client.getTransactionReceipt({ hash: hash as Hex }).catch(() => null),
        ]);
        const byAddress = new Map(store.listContractsByChainId(chainId).map((item) => [item.address.toLowerCase(), item.abi]));
        const abi = tx.to ? byAddress.get(tx.to.toLowerCase()) : undefined;
        let call = null;
        if (abi) {
          try { call = decodeContractCalldata(abi, tx.input); }
          catch { /* A transaction may have calldata that does not match the saved ABI. */ }
        }
        return {
          chainId, hash, from: tx.from, to: tx.to, value: formatNativeAmount(tx.value, chainId),
          blockNumber: tx.blockNumber?.toString() ?? null, status: receipt?.status ?? null,
          gasUsed: receipt?.gasUsed.toString() ?? null, selector: tx.input.slice(0, 10),
          call, totalLogs: receipt?.logs.length ?? null,
          logs: receipt?.logs.slice(0, 12).map((log) => asReceiptLog(byAddress, log)) ?? [],
        };
      },
    }),
    decode_raw_log: tool({
      description: "Decode raw event topics and data against a saved/pasted ABI or local catalog ABIs. Without an ABI match, use an explicit event signature or look up candidate signatures first. Indexed-layout ambiguity is flagged.",
      inputSchema: z.object({
        chainId: chainIdSchema,
        topics: z.array(z.string().max(66)).min(1).max(4),
        data: calldataSchema,
        contractId: contractIdSchema.nullable(),
        signature: z.string().max(1000).nullable().describe("Optional event signature for ABI-free decoding"),
      }),
      execute: ({ chainId, topics, data, contractId, signature }) => {
        const log = normalizeRawLogInput({ topics, data });
        const abi = contractId === null ? suppliedAbi(userText) : savedContract(store, contractId).abi;
        if (abi) {
          try { return { matches: [decodeRawLogWithAbi(abi, log)] }; }
          catch (error) { if (!signature) throw error; }
        }
        const matches = decodeRawLogWithLocalAbis(store.listContractsByChainId(chainId), log);
        if (matches.length || !signature) return { matches: matches.slice(0, 12) };
        return { matches: [{ ...decodeRawLogWithSignature(signature, log), source: "provided_signature" }] };
      },
    }),
    inspect_diamond: tool({
      description: "Inspect the verified EIP-2535 Diamond loupe of a contract on a configured chain. Returns facets, method selectors, and known ABI signatures.",
      inputSchema: z.object({ chainId: chainIdSchema, address: contractAddressSchema }),
      execute: async ({ chainId, address }) => {
        const chain = getNativeChain(chainId);
        if (!chain) throw new Error("Unsupported RPC network. Use a network configured in EVMClick.");
        const client = createDiamondClient(chain);
        const blockNumber = await client.getBlockNumber({ cacheTime: 0 });
        const inspected = await inspectDiamond(client, address.toLowerCase() as Address, blockNumber);
        if (!inspected) return { chainId, address, blockNumber: blockNumber.toString(), diamond: false };
        const byAddress = new Map(store.listContractsByChainId(chainId).map((item) => [item.address.toLowerCase(), item.abi]));
        const diamondAbi = byAddress.get(address.toLowerCase());
        return {
          chainId, address, blockNumber: blockNumber.toString(), diamond: true, interfaces: inspected.interfaces,
          facetCount: inspected.facets.length,
          facets: inspected.facets.slice(0, 24).map(({ facetAddress, functionSelectors }) => ({
            address: facetAddress, methodCount: functionSelectors.length,
            methods: getFacetMethods(functionSelectors.slice(0, 30), byAddress.get(facetAddress.toLowerCase()), diamondAbi),
          })),
        };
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
        hash: transactionHashSchema,
        offset: z.number().int().min(0).max(10000).describe("Log offset. Use zero for the first page."),
      }),
      execute: async ({ chainId, hash, offset }) => {
        const receipt = await publicClient(chainId).getTransactionReceipt({ hash: hash as Hex });
        const byAddress = new Map(store.listContractsByChainId(chainId).map((item) => [item.address, item.abi]));
        const logs = receipt.logs.slice(offset, offset + 12).map((log) => asReceiptLog(byAddress, log));
        return { chainId, hash, status: receipt.status, blockNumber: receipt.blockNumber.toString(), totalLogs: receipt.logs.length, offset, logs };
      },
    }),
    convert_base: tool({
      description: "Convert an integer between binary, octal, decimal, and hexadecimal without precision loss.",
      inputSchema: z.object({ input: z.string().max(1000), from: z.enum(["2", "8", "10", "16"]), to: z.enum(["2", "8", "10", "16"]) }),
      execute: ({ input, from, to }) => {
        const parsed = parseBaseValue(input, Number(from));
        if (!parsed.ok) throw new Error(parsed.error);
        return { result: formatBaseValue(parsed.value, Number(to)) };
      },
    }),
    convert_timestamp: tool({
      description: "Convert a Unix timestamp in seconds or milliseconds to UTC, or an ISO UTC date (YYYY-MM-DDTHH:mm:ss) to Unix seconds and milliseconds.",
      inputSchema: z.object({ input: z.string().max(64), direction: z.enum(["timestamp_to_utc", "utc_to_timestamp"]) }),
      execute: ({ input, direction }) => {
        if (direction === "timestamp_to_utc") {
          const parsed = parseEpochInput(input);
          if (!parsed.ok) throw new Error(parsed.error);
          return { unit: parsed.value.unit, result: toUtcString(parsed.value.ms) };
        }
        const parsed = parseDateTimeLocalUtc(input.trim().replace(/Z$/i, "").replace(" ", "T"));
        if (!parsed.ok) throw new Error(parsed.error);
        const seconds = utcPartsToEpochSeconds(parsed.value);
        if (!seconds.ok) throw new Error(seconds.error);
        return { seconds: seconds.value, milliseconds: seconds.value * 1000 };
      },
    }),
    use_evm_tool: tool({
      description: "Run the project's deterministic unit conversion, ABI encoding and decoding, bytes32, Keccak-256 for UTF-8 text or raw hex bytes, and selector tools.",
      inputSchema: z.object({
        operation: z.enum(["parse_units", "format_units", "string_to_bytes32", "bytes32_to_string", "keccak256_text", "keccak256_hex", "abi_selector", "encode_abi", "decode_abi"]),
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
          case "bytes32_to_string": {
            const result = bytes32ToString(input);
            if (!result.ok) throw new Error(result.error);
            return { operation, result: result.value };
          }
          case "keccak256_text":
            return { operation, result: keccak256(stringToBytes(input)) };
          case "keccak256_hex":
            return { operation, result: keccak256(calldataSchema.parse(input) as Hex) };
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
