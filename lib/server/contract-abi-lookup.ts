import { setTimeout as delay } from "node:timers/promises";
import { zeroAddress } from "viem";
import * as z from "zod";
import { contractAddressSchema, contractNameSchema, parseAbiText } from "@/lib/contract-validation";
import type { ContractAbiLookup, ContractAbiLookupTarget, ContractMetadata } from "@/lib/types";

const NOT_VERIFIED = "Contract source code not verified";
const etherscanChainsSchema = z.object({
  result: z.array(z.object({ chainid: z.coerce.number().int().positive() })),
});

export async function listEtherscanAbiChains() {
  const response = await fetch("https://api.etherscan.io/v2/chainlist", {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("无法获取 Etherscan 支持的网络");
  const { result } = etherscanChainsSchema.parse(await response.json());
  return result.map(({ chainid }) => chainid);
}

async function fetchContractData(apiKey: string, chainId: number, query: Record<string, string>, signal: AbortSignal) {
  const params = new URLSearchParams({
    chainid: String(chainId), module: "contract", ...query, apikey: apiKey,
  });
  const response = await fetch(`https://api.etherscan.io/v2/api?${params}`, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Etherscan 查询失败");
  return response.json();
}

function fetchContractSource(apiKey: string, chainId: number, address: string, signal: AbortSignal) {
  return fetchContractData(apiKey, chainId, { action: "getsourcecode", address }, signal);
}

function parseImplementation(value: unknown, address: string) {
  const parsed = contractAddressSchema.safeParse(value);
  if (!parsed.success) return null;
  const implementation = parsed.data.toLowerCase();
  return implementation === address || implementation === zeroAddress ? null : implementation;
}

async function lookupTarget(apiKey: string, chainId: number, address: string) {
  const target: ContractAbiLookupTarget = { address, match: null, unavailable: false };
  let implementationAddress: string | null = null;
  try {
    const { status, result } = await fetchContractSource(apiKey, chainId, address, AbortSignal.timeout(5000));
    if (result === NOT_VERIFIED) return { target, implementationAddress };

    const entry = Array.isArray(result) ? result[0] : null;
    if (status !== "1" || typeof entry?.ABI !== "string") throw new Error("Etherscan 查询失败");
    implementationAddress = parseImplementation(entry.Implementation, address);
    if (entry.ABI !== NOT_VERIFIED) {
      const name = contractNameSchema.safeParse(entry.ContractName);
      target.match = {
        abi: parseAbiText(entry.ABI),
        source: "Etherscan",
        name: name.success ? name.data : undefined,
      };
    }
  } catch {
    target.unavailable = true;
  }
  return { target, implementationAddress };
}

export async function resolveContractAbi(apiKey: string, chainId: number, address: string): Promise<ContractAbiLookup> {
  const { target: contract, implementationAddress } = await lookupTarget(apiKey, chainId, address);
  const implementation = implementationAddress
    ? (await lookupTarget(apiKey, chainId, implementationAddress)).target
    : null;
  return { contract, implementation };
}

export async function resolveContractMetadata(apiKey: string, chainId: number, address: string, signal: AbortSignal): Promise<ContractMetadata> {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  const [source, creation] = await Promise.all([
    fetchContractSource(apiKey, chainId, address, requestSignal).catch(() => null),
    fetchContractData(apiKey, chainId, { action: "getcontractcreation", contractaddresses: address }, requestSignal).catch(() => null),
  ]);
  const sourceEntry = source?.status === "1" && Array.isArray(source.result) ? source.result[0] : null;
  const creationEntry = creation?.status === "1" && Array.isArray(creation.result) ? creation.result[0] : null;
  const txHash = typeof creationEntry?.contractAddress === "string" && creationEntry.contractAddress.toLowerCase() === address
    ? creationEntry.txHash : null;
  return {
    implementationAddress: parseImplementation(sourceEntry?.Implementation, address),
    creationTxHash: typeof txHash === "string" && /^0x[0-9a-f]{64}$/i.test(txHash) ? txHash : null,
  };
}

export async function resolveContractNames(apiKey: string, chainId: number, addresses: string[], signal: AbortSignal) {
  const names: Record<string, string> = {};
  for (const [index, address] of addresses.entries()) {
    signal.throwIfAborted();
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
    const [source] = await Promise.all([
      fetchContractSource(apiKey, chainId, address, requestSignal).catch(() => undefined),
      // Space request starts to stay within Etherscan's free-tier rate limit.
      index < addresses.length - 1 ? delay(400, undefined, { signal }) : undefined,
    ]);
    if (source?.status !== "1" || !Array.isArray(source.result)) continue;
    const name = contractNameSchema.safeParse(source.result[0]?.ContractName);
    if (name.success) names[address] = name.data;
  }
  return names;
}
