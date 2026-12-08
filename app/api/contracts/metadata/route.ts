import { apiResponses } from "@/app/api/_lib/responses";
import { contractAddressSchema } from "@/lib/contract-validation";
import { listEtherscanAbiChains, resolveContractMetadata } from "@/lib/server/contract-abi-lookup";

export async function GET(request: Request) {
  const { ok, fail } = apiResponses(request);
  const { searchParams } = new URL(request.url);
  const address = contractAddressSchema.safeParse(searchParams.get("address"));
  const chainId = Number(searchParams.get("chainId"));
  if (!address.success || !Number.isSafeInteger(chainId) || chainId <= 0) {
    return fail(new Error("请输入有效的合约地址和链 ID"));
  }

  try {
    const apiKey = process.env.ETHERSCAN_API_KEY?.trim();
    if (!apiKey || !(await listEtherscanAbiChains()).includes(chainId)) {
      return ok({ implementationAddress: null, creationTxHash: null });
    }
    return ok(await resolveContractMetadata(apiKey, chainId, address.data.toLowerCase(), request.signal));
  } catch (error) {
    return fail(error, 502);
  }
}
