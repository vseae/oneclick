import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/contracts/metadata/route";

const address = "0x1111111111111111111111111111111111111111";
const implementationAddress = "0x2222222222222222222222222222222222222222";
const creationTxHash = `0x${"3".repeat(64)}`;
const request = new Request(`http://localhost/api/contracts/metadata?chainId=1&address=${address}`);

function mockExplorer(source: Response, creation: Response) {
  vi.stubEnv("ETHERSCAN_API_KEY", "fixture");
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.pathname === "/v2/chainlist") return Response.json({ result: [{ chainid: "1" }] });

    expect(url.searchParams.get("chainid")).toBe("1");
    switch (url.searchParams.get("action")) {
      case "getsourcecode":
        expect(url.searchParams.get("address")).toBe(address);
        return source;
      case "getcontractcreation":
        expect(url.searchParams.get("contractaddresses")).toBe(address);
        return creation;
      default:
        throw new Error("Unexpected Etherscan action");
    }
  }));
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("looks up the implementation and the deployment transaction for the interaction address", async () => {
  mockExplorer(
    Response.json({ status: "1", result: [{ Implementation: implementationAddress }] }),
    Response.json({ status: "1", result: [{ contractAddress: address, txHash: creationTxHash }] }),
  );
  expect(await (await GET(request)).json()).toEqual({ data: { implementationAddress, creationTxHash } });
});

it("keeps the deployment transaction available when implementation lookup fails", async () => {
  mockExplorer(
    new Response(null, { status: 429 }),
    Response.json({ status: "1", result: [{ contractAddress: address, txHash: creationTxHash }] }),
  );
  expect(await (await GET(request)).json()).toEqual({ data: { implementationAddress: null, creationTxHash } });
});

it("ignores a self-reference and a deployment transaction for a different contract", async () => {
  mockExplorer(
    Response.json({ status: "1", result: [{ Implementation: address }] }),
    Response.json({ status: "1", result: [{ contractAddress: implementationAddress, txHash: creationTxHash }] }),
  );
  expect(await (await GET(request)).json()).toEqual({ data: { implementationAddress: null, creationTxHash: null } });
});
