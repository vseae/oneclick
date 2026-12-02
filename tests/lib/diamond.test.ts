import { expect, it, vi } from "vitest";
import { ContractFunctionZeroDataError, createPublicClient, http, parseAbi, toFunctionSelector, type Address } from "viem";
import { getFacetMethods, inspectDiamond } from "@/lib/diamond";

it("lists only registered selectors and keeps methods without a matching signature", () => {
  const abi = parseAbi([
    "function setValue(uint256 value)",
    "function setValue(address value)",
    "error Unauthorized()",
  ]);
  const registered = toFunctionSelector("setValue(address)");
  const unknown = toFunctionSelector("unverified()");
  const error = toFunctionSelector("Unauthorized()");

  expect(getFacetMethods([registered, unknown, error], abi)).toEqual([
    { selector: registered, signature: "setValue(address)" },
    { selector: unknown, signature: undefined },
    { selector: error, signature: undefined },
  ]);
});

it("can fill in a missing facet signature with the local diamond ABI", () => {
  const selector = toFunctionSelector("getRoleMemberCount(bytes32)");
  expect(getFacetMethods([selector], [], parseAbi(["function getRoleMemberCount(bytes32) view returns (uint256)"])))
    .toEqual([{ selector, signature: "getRoleMemberCount(bytes32)" }]);
});

const diamond = "0x1111111111111111111111111111111111111111";
const facet = "0x2222222222222222222222222222222222222222";
const blockNumber = BigInt(1);
const selectors = ["facets()", "facetAddresses()", "facetAddress(bytes4)", "facetFunctionSelectors(address)"]
  .map(toFunctionSelector);
const facets = [{ facetAddress: facet, functionSelectors: selectors }];

function mockDiamond({ routedFacet = facet as Address, erc165 = true, invalid = false } = {}) {
  const client = createPublicClient({ transport: http("http://example.invalid") });
  const readContract = vi.spyOn(client, "readContract").mockImplementation(async ({ functionName, args }) => {
    switch (functionName) {
      case "facets": return facets;
      case "facetAddresses": return [facet];
      case "facetAddress": return routedFacet;
      case "facetFunctionSelectors": return selectors;
      case "supportsInterface": {
        if (!erc165) throw new ContractFunctionZeroDataError({ functionName });
        const interfaceId = args?.[0];
        return interfaceId === "0xffffffff" ? invalid : interfaceId === "0x01ffc9a7" || interfaceId === "0x48e2b093";
      }
      default: throw new Error(`Unexpected method ${functionName}`);
    }
  });
  return { client, readContract };
}

it("recognizes a diamond declaring Loupe without declaring DiamondCut", async () => {
  await expect(inspectDiamond(mockDiamond().client, diamond, blockNumber)).resolves.toEqual({
    facets, interfaces: { declaresLoupe: true, declaresCut: false, declaresErc3525: false },
  });
});

it("does not recognize a facets response with conflicting loupe data", async () => {
  await expect(inspectDiamond(mockDiamond({ routedFacet: diamond }).client, diamond, blockNumber)).resolves.toBeNull();
});

it.each([{ erc165: false }, { invalid: true }])("accepts consistent loupe data without a valid ERC-165 declaration (%j)", async (options) => {
  const { client, readContract } = mockDiamond(options);
  await expect(inspectDiamond(client, diamond, blockNumber)).resolves.toEqual({ facets, interfaces: null });
  expect(readContract.mock.calls.filter(([call]) => call.functionName === "supportsInterface").map(([call]) => call.args?.[0]))
    .toEqual(["0x01ffc9a7", "0xffffffff"]);
});
