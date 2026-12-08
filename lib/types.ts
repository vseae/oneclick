import type { Abi } from "viem";

/** The minimal contract shape used by the catalog, interaction panel and history views. */
export interface ContractRecord {
  id: number;
  name: string;
  address: string;
  chainId: number;
  abi: Abi;
  createdAt?: string;
  directoryId?: number | null;
}

export interface ContractAbiLookupTarget {
  address: string;
  match: { abi: Abi; source: "Etherscan"; name?: string } | null;
  unavailable: boolean;
}

export interface ContractAbiLookup {
  contract: ContractAbiLookupTarget;
  implementation: ContractAbiLookupTarget | null;
}

export interface ContractMetadata {
  implementationAddress: string | null;
  creationTxHash: string | null;
}

export interface ContractDirectoryRecord {
  id: number;
  name: string;
  chainId: number;
}

export type MoveContractInput =
  | { directoryId: number | null }
  | { newDirectoryName: string };
