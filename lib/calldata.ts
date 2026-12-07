import { decodeFunctionData, type Hex } from "viem";
import { abiSelector, abiSignature, normalizeAbi } from "@/lib/abi";
import { formatResult } from "@/lib/contract-utils";

export function decodeContractCalldata(abi: unknown, data: Hex) {
  const selector = data.slice(0, 10).toLowerCase();
  const method = normalizeAbi(abi).find((item) => item.type === "function" && abiSelector(item).toLowerCase() === selector);
  if (!method || method.type !== "function") return null;

  const args = decodeFunctionData({ abi: [method], data }).args ?? [];
  return {
    functionName: method.name,
    signature: abiSignature(method),
    selector,
    params: method.inputs.map((input, index) => ({
      name: input.name ?? "",
      type: input.type,
      value: formatResult(args[index]),
    })),
  };
}
