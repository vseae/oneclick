import { describe, expect, it } from "vitest";
import { getContractExplorerUrl, getTransactionExplorerUrl } from "@/lib/transaction-explorers";

const hash = `0x${"a".repeat(64)}`;
const address = "0x3fea1cb36d2c5523c062d0e060eac253608b4daf";

describe("block explorers", () => {
  it.each([
    [1, "https://etherscan.io"],
    [11155111, "https://sepolia.etherscan.io"],
    [146, "https://sonicscan.org"],
    [14601, "https://testnet.sonicscan.org"],
    [43114, "https://snowtrace.io"],
    [43113, "https://testnet.snowtrace.io"],
    [7200, "https://scan.exsat.network"],
    [840000, "https://scan-testnet.exsat.network"],
    [143, "https://monadvision.com"],
    [10143, "https://testnet.monadexplorer.com"],
  ])("uses the configured explorer for chain %i", (chainId, baseUrl) => {
    expect(getTransactionExplorerUrl(chainId, hash)).toBe(`${baseUrl}/tx/${hash}`);
    expect(getContractExplorerUrl(chainId, address)).toBe(`${baseUrl}/address/${address}`);
  });

  it("does not guess an explorer for an unknown chain", () => {
    expect(getTransactionExplorerUrl(64165, hash)).toBeUndefined();
    expect(getTransactionExplorerUrl(57054, hash)).toBeUndefined();
    expect(getContractExplorerUrl(64165, address)).toBeUndefined();
  });
});
