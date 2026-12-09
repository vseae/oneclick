import {
  avalanche,
  avalancheFuji,
  exsat,
  mainnet,
  monad,
  monadTestnet,
  sepolia,
  sonic,
} from "viem/chains";
import { exsatTestnet, sonicTestnet } from "@/lib/chains";

const chains = [
  mainnet, sepolia, sonic, sonicTestnet, avalanche, avalancheFuji,
  exsat, exsatTestnet, monad, monadTestnet,
];

function getExplorerUrl(chainId: number, route: "address" | "tx", value: string) {
  const explorer = chains.find((chain) => chain.id === chainId)?.blockExplorers?.default;
  return explorer ? `${explorer.url.replace(/\/$/, "")}/${route}/${encodeURIComponent(value)}` : undefined;
}

export function getContractExplorerUrl(chainId: number, address: string) {
  return getExplorerUrl(chainId, "address", address);
}

export function getTransactionExplorerUrl(chainId: number, hash: string) {
  return getExplorerUrl(chainId, "tx", hash);
}
