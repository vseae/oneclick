import { encodeFunctionData, encodeFunctionResult, parseAbiItem } from "viem";
import { expect, it, vi } from "vitest";
import { executeAggregate } from "@/lib/batch-read";
import { sourceText } from "@/lib/i18n/translate";
import { MULTICALL3_CANONICAL_ADDRESS } from "@/lib/multicall3";

it("returns successful and reverted results from one aggregate call without rereading failures", async () => {
  const target = "0x1111111111111111111111111111111111111111";
  const value = parseAbiItem("function value() view returns (uint256)");
  const restricted = parseAbiItem("function restricted() view returns (uint256)");
  const calls = [value, restricted].map((method) => ({
    key: method.name,
    label: method.name,
    target,
    abi: [method],
    fragment: method,
    args: [],
    callData: encodeFunctionData({ abi: [method], functionName: method.name }),
  }));
  const simulateContract = vi.fn().mockResolvedValue({ result: [
    { success: true, returnData: encodeFunctionResult({ abi: [value], result: BigInt(42) }) },
    { success: false, returnData: "0x" },
  ] });
  const readContract = vi.fn();

  const results = await executeAggregate(sourceText, { simulateContract, readContract }, 1, calls, { replayFailures: false });

  expect(simulateContract).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    address: MULTICALL3_CANONICAL_ADDRESS,
    functionName: "aggregate3",
    args: [calls.map(({ callData }) => ({ target, allowFailure: true, callData }))],
  }));
  expect(readContract).not.toHaveBeenCalled();
  expect(results).toMatchObject([
    { key: "value", success: true, value: "42" },
    { key: "restricted", success: false, error: "调用回滚" },
  ]);
});
