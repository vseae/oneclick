import { decodeFunctionResult, type Abi, type AbiFunction, type Address, type Hex, type PublicClient } from "viem";
import { functionAbi, normalizeAbi } from "@/lib/abi";
import { formatResult, getReadableContractError } from "@/lib/contract-utils";
import type { Translate } from "@/lib/i18n/translate";
import { getMulticall3Address, MULTICALL3_ABI } from "@/lib/multicall3";

export interface RunResult {
  key: string;
  /** Method name in MULTI_METHOD mode, contract name in MULTI_CONTRACT mode. */
  label: string;
  address?: string;
  success: boolean;
  value?: string;
  error?: string;
}

/** One read to include in a Multicall3 `aggregate3` batch. */
export interface AggregateCall {
  key: string;
  label: string;
  address?: string;
  target: string;
  abi: Abi;
  fragment: AbiFunction;
  args: unknown[];
  callData: string;
}

/**
 * Run every call through Multicall3 in a single `eth_call`.
 *
 * `aggregate3` reports a success flag per call, so one reverting method never
 * hides the others. Callers can skip the individual reads used to diagnose
 * failed calls.
 */
export async function executeAggregate(
  t: Translate,
  provider: Pick<PublicClient, "simulateContract" | "readContract">,
  chainId: number,
  calls: AggregateCall[],
  { account, replayFailures = true }: { account?: Address; replayFailures?: boolean } = {},
): Promise<RunResult[]> {
  const multicallAddress = getMulticall3Address(chainId);
  if (!multicallAddress) throw new Error(t("当前网络未部署 Multicall3"));

  const { result: responses } = await provider.simulateContract({
    address: multicallAddress as Address, abi: MULTICALL3_ABI, functionName: "aggregate3", account,
    args: [calls.map((call) => ({ target: call.target as Address, allowFailure: true, callData: call.callData as Hex }))],
  });

  const results: RunResult[] = [];

  for (let index = 0; index < calls.length; index += 1) {
    const call = calls[index];
    const response = responses[index];
    const base = { key: call.key, label: call.label, address: call.address };

    if (!response) {
      results.push({ ...base, success: false, error: t("Multicall3 未返回该调用的结果") });
      continue;
    }

    if (!response.success) {
      let message = t("调用回滚");
      if (replayFailures) {
        try {
          await provider.readContract({ address: call.target as Address, abi: functionAbi(call.fragment, normalizeAbi(call.abi)), functionName: call.fragment.name, args: call.args, account });
        } catch (error) {
          message = getReadableContractError(error);
        }
      }
      results.push({ ...base, success: false, error: message });
      continue;
    }

    try {
      const decoded = decodeFunctionResult({ abi: [call.fragment], functionName: call.fragment.name, data: response.returnData });
      const value = formatResult(decoded);
      results.push({ ...base, success: true, value });
    } catch (error) {
      results.push({
        ...base,
        success: false,
        error: t("返回数据解码失败：{0}", error instanceof Error ? t(error.message) : t("未知错误")),
      });
    }
  }

  return results;
}
