"use client";

import { useQuery } from "@tanstack/react-query";
import {
  listCatalogChainIds,
  listContractsByChainId,
  listDirectoriesByChainId,
  listHistory,
  lookupContractNames,
  type LocalHistoryRecord,
} from "@/lib/local-store";
import type { ContractDirectoryRecord, ContractRecord } from "@/lib/types";

export const contractKeys = {
  all: ["contracts"] as const,
  byChain: (chainId?: number) => ["contracts", chainId] as const,
};

export const historyKeys = {
  all: ["history"] as const,
  byChain: (chainId?: number) => ["history", chainId] as const,
};

export const directoryKeys = {
  byChain: (chainId?: number) => ["directories", chainId] as const,
};

export const catalogNetworksKey = ["catalog-networks"] as const;

export function useCatalogNetworks(enabled: boolean) {
  return useQuery({
    queryKey: catalogNetworksKey,
    queryFn: listCatalogChainIds,
    enabled,
    staleTime: 30_000,
  });
}

export function useDirectories(chainId?: number) {
  return useQuery<ContractDirectoryRecord[]>({
    queryKey: directoryKeys.byChain(chainId),
    queryFn: () => listDirectoriesByChainId(chainId as number),
    enabled: typeof chainId === "number",
    staleTime: 30_000,
  });
}

export function useContracts(chainId?: number) {
  return useQuery<ContractRecord[]>({
    queryKey: contractKeys.byChain(chainId),
    queryFn: () => listContractsByChainId(chainId as number),
    enabled: typeof chainId === "number",
    staleTime: 30_000,
  });
}

export function useDiamondFacetNames(chainId: number, facets?: readonly { facetAddress: string }[], enabled = true) {
  const addresses = facets?.map(({ facetAddress }) => facetAddress.toLowerCase()).sort() ?? [];
  return useQuery({
    queryKey: ["diamond-facet-names", chainId, addresses],
    queryFn: ({ signal }) => lookupContractNames(chainId, addresses, signal),
    enabled: enabled && addresses.length > 0,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    networkMode: "always",
  });
}

export function useHistory(chainId?: number) {
  return useQuery<LocalHistoryRecord[]>({
    queryKey: historyKeys.byChain(chainId),
    queryFn: () => listHistory({ chainId: chainId as number }),
    enabled: typeof chainId === "number",
    staleTime: 10_000,
  });
}
