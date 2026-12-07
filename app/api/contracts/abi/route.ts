import { apiResponses, parseOptionalPositiveInteger } from "@/app/api/_lib/responses";
import { contractAddressSchema } from "@/lib/contract-validation";
import { listEtherscanAbiChains, resolveContractAbi } from "@/lib/server/contract-abi-lookup";

export async function GET(request: Request) {
  const { ok, fail } = apiResponses(request);
  const { searchParams } = new URL(request.url);
  const rawAddress = searchParams.get("address");
  const rawChainId = searchParams.get("chainId");
  let address: string | undefined;
  let chainId: number | undefined;
  if (rawAddress !== null || rawChainId !== null) {
    const parsedAddress = contractAddressSchema.safeParse(rawAddress);
    try {
      chainId = parseOptionalPositiveInteger(rawChainId);
    } catch {
      return fail(new Error("链 ID 必须是正整数"));
    }
    if (!parsedAddress.success || !chainId || !Number.isSafeInteger(chainId)) {
      return fail(new Error("请输入有效的合约地址和链 ID"));
    }
    address = parsedAddress.data.toLowerCase();
  }

  try {
    const apiKey = process.env.ETHERSCAN_API_KEY?.trim();
    const supportedChains = apiKey ? await listEtherscanAbiChains() : [];
    if (!chainId || !address) return ok(supportedChains);

    if (!apiKey || !supportedChains.includes(chainId)) {
      return fail(new Error("当前网络不支持自动获取 ABI"), 422);
    }
    return ok(await resolveContractAbi(apiKey, chainId, address));
  } catch (error) {
    return fail(error, 502);
  }
}
