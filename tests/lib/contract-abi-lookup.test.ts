import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/contracts/abi/route";
import { POST as lookupNames } from "@/app/api/contracts/names/route";

const endpoint = "http://localhost/api/contracts/abi";
const proxy = "0x1111111111111111111111111111111111111111";
const implementation = "0x2222222222222222222222222222222222222222";
const proxyAbi = [{ type: "fallback", stateMutability: "payable" }];
const implementationAbi = [{ type: "function", name: "balance", stateMutability: "view", inputs: [], outputs: [] }];

function lookupRequest(chainId: number) {
  return new Request(`${endpoint}?chainId=${chainId}&address=${proxy}`);
}

function verifiedSource(abi: object[], details: { Implementation?: string; ContractName?: string } = {}) {
  return Response.json({ status: "1", result: [{ ABI: JSON.stringify(abi), ...details }] });
}

function stubEtherscan(lookup: (url: URL) => Response) {
  vi.stubEnv("ETHERSCAN_API_KEY", "fixture");
  const fetchMock = vi.fn(async (input: string | URL) => {
    const url = new URL(input);
    expect(url.hostname).toBe("api.etherscan.io");
    if (url.pathname === "/v2/chainlist") {
      return Response.json({ result: [{ chainid: "1" }, { chainid: "43114" }] });
    }
    expect(url.pathname).toBe("/v2/api");
    expect(url.searchParams.get("action")).toBe("getsourcecode");
    expect(url.searchParams.get("apikey")).toBe("fixture");
    return lookup(url);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("returns only Etherscan names and keeps successful results when another lookup fails", async () => {
  const fetchMock = stubEtherscan((url) => url.searchParams.get("address") === proxy
    ? Response.json({ status: "1", result: [{ ContractName: " VaultFacet ", Implementation: implementation }] })
    : new Response(null, { status: 429 }));

  const response = await lookupNames(new Request("http://localhost/api/contracts/names", {
    method: "POST",
    body: JSON.stringify({ chainId: 1, addresses: [proxy, proxy.toUpperCase(), implementation] }),
  }));

  expect(await response.json()).toEqual({ data: { [proxy]: "VaultFacet" } });
  expect(fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get("address")))
    .toEqual([null, proxy, implementation]);
});

describe("contract ABI lookup", () => {
  it("fetches names and separate proxy and implementation ABIs from Etherscan on the selected network", async () => {
    const fetchMock = stubEtherscan((url) => {
      const address = url.searchParams.get("address");
      expect(url.searchParams.get("chainid")).toBe("43114");
      if (address === proxy) return verifiedSource(proxyAbi, { Implementation: implementation, ContractName: " TokenProxy " });
      expect(address).toBe(implementation);
      return verifiedSource(implementationAbi, { ContractName: "TokenImplementation" });
    });

    const response = await GET(lookupRequest(43114));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: {
      contract: { address: proxy, match: { abi: proxyAbi, source: "Etherscan", name: "TokenProxy" }, unavailable: false },
      implementation: { address: implementation, match: { abi: implementationAbi, source: "Etherscan", name: "TokenImplementation" }, unavailable: false },
    } });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps the proxy ABI available when the implementation lookup fails", async () => {
    stubEtherscan((url) => url.searchParams.get("address") === proxy
      ? verifiedSource(proxyAbi, { Implementation: implementation })
      : new Response(null, { status: 429 }));

    const response = await GET(lookupRequest(1));
    expect(await response.json()).toMatchObject({ data: {
      contract: { match: { abi: proxyAbi, source: "Etherscan" } },
      implementation: { address: implementation, match: null, unavailable: true },
    } });
  });

  it("only enables networks listed by Etherscan", async () => {
    const fetchMock = stubEtherscan(() => {
      throw new Error("Unexpected contract lookup");
    });

    const coverage = await GET(new Request(endpoint));
    expect(await coverage.json()).toEqual({ data: [1, 43114] });
    expect((await GET(lookupRequest(43113))).status).toBe(422);
    expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/v2/chainlist", "/v2/chainlist"]);
  });

  it("disables automatic lookup without a configured key and makes no external requests", async () => {
    vi.stubEnv("ETHERSCAN_API_KEY", undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const coverage = await GET(new Request(endpoint));
    expect(await coverage.json()).toEqual({ data: [] });
    expect((await GET(lookupRequest(1))).status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a missing ABI without attempting another provider when Etherscan finds no verification", async () => {
    const fetchMock = stubEtherscan(() => Response.json({ status: "0", result: "Contract source code not verified" }));

    const response = await GET(lookupRequest(1));
    expect(await response.json()).toEqual({ data: {
      contract: { address: proxy, match: null, unavailable: false },
      implementation: null,
    } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
