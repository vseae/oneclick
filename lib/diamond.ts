import {
  AbiDecodingDataSizeInvalidError,
  AbiDecodingDataSizeTooSmallError,
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  SliceOffsetOutOfBoundsError,
  createPublicClient,
  fallback,
  http,
  parseAbi,
  zeroAddress,
  type Abi,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { abiSelector, abiSignature } from "@/lib/abi";

const diamondLoupeAbi = parseAbi([
  "function facets() view returns ((address facetAddress, bytes4[] functionSelectors)[])",
  "function facetAddresses() view returns (address[])",
  "function facetAddress(bytes4 selector) view returns (address)",
  "function facetFunctionSelectors(address facet) view returns (bytes4[])",
]);
const erc165Abi = parseAbi(["function supportsInterface(bytes4 interfaceId) view returns (bool)"]);
const loupeSelectors = diamondLoupeAbi.map(abiSelector);

export function createDiamondClient(chain: Chain) {
  const rpcOptions = { retryCount: 0, timeout: 8_000, batch: true };
  const defaultTransport = http(undefined, rpcOptions);
  return createPublicClient({
    chain,
    transport: chain.id === 1
      ? fallback([http("https://ethereum-rpc.publicnode.com", rpcOptions), defaultTransport], { retryCount: 0 })
      : defaultTransport,
  });
}

async function readSupportedMethod<T>(request: Promise<T>): Promise<T | undefined> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof BaseError && error.walk((cause) =>
      cause instanceof ContractFunctionRevertedError || cause instanceof ContractFunctionZeroDataError ||
      cause instanceof AbiDecodingDataSizeInvalidError || cause instanceof AbiDecodingDataSizeTooSmallError ||
      cause instanceof SliceOffsetOutOfBoundsError
    )) return undefined;
    throw error;
  }
}

function sameMembers<T>(items: readonly T[] | undefined, expected: ReadonlySet<T>) {
  return items?.length === expected.size && new Set(items).size === expected.size &&
    items.every((item) => expected.has(item));
}

export async function inspectDiamond(client: Pick<PublicClient, "readContract">, address: Address, blockNumber: bigint) {
  const loupe = { address, abi: diamondLoupeAbi, blockNumber } as const;
  const facets = await readSupportedMethod(client.readContract({ ...loupe, functionName: "facets" }));
  if (!facets?.length) return null;

  const addresses = new Set<Address>();
  const selectors = new Set<Hex>();
  for (const facet of facets) {
    if (facet.facetAddress === zeroAddress || addresses.has(facet.facetAddress) || !facet.functionSelectors.length) return null;
    addresses.add(facet.facetAddress);
    for (const selector of facet.functionSelectors) {
      if (selectors.has(selector)) return null;
      selectors.add(selector);
    }
  }
  if (!loupeSelectors.every((selector) => selectors.has(selector))) return null;
  const facetsSelector = loupeSelectors[0];
  const facetsRoute = facets.find((facet) => facet.functionSelectors.includes(facetsSelector));
  if (!facetsRoute) return null;

  const supportsInterface = (interfaceId: Hex) => readSupportedMethod(client.readContract({
    address, abi: erc165Abi, blockNumber, functionName: "supportsInterface", args: [interfaceId],
  }));
  const [listedAddresses, facetsAddress, listedSelectors, erc165, invalidInterface] = await Promise.all([
    readSupportedMethod(client.readContract({ ...loupe, functionName: "facetAddresses" })),
    readSupportedMethod(client.readContract({ ...loupe, functionName: "facetAddress", args: [facetsSelector] })),
    readSupportedMethod(client.readContract({
      ...loupe, functionName: "facetFunctionSelectors", args: [facetsRoute.facetAddress],
    })),
    supportsInterface("0x01ffc9a7"),
    supportsInterface("0xffffffff"),
  ]);
  if (facetsAddress !== facetsRoute.facetAddress || !sameMembers(listedAddresses, addresses) ||
      !sameMembers(listedSelectors, new Set(facetsRoute.functionSelectors))) return null;

  if (erc165 !== true || invalidInterface !== false) return { facets, interfaces: null };

  const [declaresLoupe, declaresCut, declaresErc3525] = await Promise.all([
    supportsInterface("0x48e2b093"),
    supportsInterface("0x1f931c1c"),
    supportsInterface("0xd5358140"),
  ]);
  return { facets, interfaces: { declaresLoupe, declaresCut, declaresErc3525 } };
}

export function getFacetMethods(selectors: readonly Hex[], ...abis: (Abi | undefined)[]) {
  const signatures = new Map<Hex, string>();
  for (const abi of abis) {
    for (const item of abi ?? []) {
      if (item.type !== "function") continue;
      const selector = abiSelector(item);
      if (!signatures.has(selector)) signatures.set(selector, abiSignature(item));
    }
  }
  return selectors.map((selector) => ({ selector, signature: signatures.get(selector) }));
}
