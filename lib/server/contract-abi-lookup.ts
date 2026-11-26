import { zeroAddress } from "viem";
import * as z from "zod";
import { contractAddressSchema, contractNameSchema, parseAbiText } from "@/lib/contract-validation";
import type { ContractAbiLookup, ContractAbiLookupTarget } from "@/lib/types";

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

async function lookupTarget(apiKey: string, chainId: number, address: string) {
  const target: ContractAbiLookupTarget = { address, match: null, unavailable: false };
  let implementationAddress: string | null = null;
  try {
    const params = new URLSearchParams({
      chainid: String(chainId), module: "contract", action: "getsourcecode", address, apikey: apiKey,
    });
    const response = await fetch(`https://api.etherscan.io/v2/api?${params}`, {
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Etherscan 查询失败");
    const { status, result } = await response.json();
    if (result === NOT_VERIFIED) return { target, implementationAddress };

    const entry = Array.isArray(result) ? result[0] : null;
    if (status !== "1" || typeof entry?.ABI !== "string") throw new Error("Etherscan 查询失败");
    const parsedAddress = contractAddressSchema.safeParse(entry.Implementation);
    if (parsedAddress.success) {
      const normalizedAddress = parsedAddress.data.toLowerCase();
      if (normalizedAddress !== address && normalizedAddress !== zeroAddress) {
        implementationAddress = normalizedAddress;
      }
    }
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
