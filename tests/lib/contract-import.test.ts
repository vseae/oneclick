import { describe, expect, it } from "vitest";

describe("contract import parser", () => {
  it("normalizes a single deployment artifact object with contractName", async () => {
    const mod = await import("../../lib/contract-import");
    const result = mod.parseContractImportPayload(
      {
        address: "0x1111111111111111111111111111111111111111",
        abi: [{ type: "function", name: "symbol", inputs: [], outputs: [] }],
        contractName: "DDVault",
      },
      { defaultChainId: 1, sourceName: "DDVault.json" }
    );

    expect(result).toEqual([
      {
        name: "DDVault",
        address: "0x1111111111111111111111111111111111111111",
        chainId: 1,
        abi: [{ type: "function", name: "symbol", inputs: [], outputs: [] }],
      },
    ]);
  });

  it("normalizes a batch array and falls back to filename names", async () => {
    const mod = await import("../../lib/contract-import");
    const result = mod.parseContractImportPayload(
      [
        {
          name: "TokenA",
          address: "0x2222222222222222222222222222222222222222",
          abi: [],
        },
        {
          contractName: "TokenB",
          address: "0x3333333333333333333333333333333333333333",
          abi: [],
        },
      ],
      { defaultChainId: 56, sourceName: "Batch.json" }
    );

    expect(result).toEqual([
      {
        name: "TokenA",
        address: "0x2222222222222222222222222222222222222222",
        chainId: 56,
        abi: [],
      },
      {
        name: "TokenB",
        address: "0x3333333333333333333333333333333333333333",
        chainId: 56,
        abi: [],
      },
    ]);
  });

  it("reads multiple import sources and preserves per-file parse errors", async () => {
    const mod = await import("../../lib/contract-import");
    const result = await mod.parseContractImportSources(
      [
        {
          name: "TokenA.json",
          text: async () => JSON.stringify({
            address: "0x4444444444444444444444444444444444444444",
            abi: [],
          }),
        },
        {
          name: "Broken.json",
          text: async () => "{",
        },
      ],
      { defaultChainId: 137 }
    );

    expect(result.contracts).toEqual([
      {
        name: "TokenA",
        address: "0x4444444444444444444444444444444444444444",
        chainId: 137,
        abi: [],
      },
    ]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/^Broken\.json:/);
  });

  it("rejects malformed addresses and ABIs", async () => {
    const mod = await import("../../lib/contract-import");

    expect(() =>
      mod.parseContractImportPayload(
        { name: "BadAddress", address: "0x123", abi: [] },
        { defaultChainId: 1 }
      )
    ).toThrow("无效的合约地址");

    expect(() =>
      mod.parseContractImportPayload(
        { name: "BadAbi", address: "0x5555555555555555555555555555555555555555", abi: {} },
        { defaultChainId: 1 }
      )
    ).toThrow("ABI 必须是合法的 JSON ABI 数组");
  });

  it("applies the selected directory only to contracts in the import network", async () => {
    const mod = await import("../../lib/contract-import");
    const payload = [
      { name: "TokenA", address: "0x2222222222222222222222222222222222222222", abi: [] },
      { name: "TokenB", address: "0x3333333333333333333333333333333333333333", chainId: 56, abi: [] },
    ];
    const options = { defaultChainId: 1, directoryId: 8 };

    const contracts = mod.parseContractImportPayload(payload, options);
    expect(contracts[0]).toMatchObject({ chainId: 1, directoryId: 8 });
    expect(contracts[1]).not.toHaveProperty("directoryId");

    const files = [{ name: "Batch.json", text: async () => JSON.stringify(payload) }];
    const result = await mod.parseContractImportSources(files, { ...options, directoryId: null });
    expect(result.contracts[0]).toMatchObject({ chainId: 1, directoryId: null });
    expect(result.contracts[1]).not.toHaveProperty("directoryId");
  });
});
