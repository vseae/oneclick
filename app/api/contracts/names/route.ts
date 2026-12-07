import { z } from "zod";
import { apiResponses } from "@/app/api/_lib/responses";
import { contractAddressSchema } from "@/lib/contract-validation";
import { listEtherscanAbiChains, resolveContractNames } from "@/lib/server/contract-abi-lookup";

const requestSchema = z.object({
  chainId: z.number().int().positive(),
  addresses: z.array(contractAddressSchema),
});

export async function POST(request: Request) {
  const { ok, fail } = apiResponses(request);
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(new Error("请输入有效的合约地址和链 ID"));

  const { chainId, addresses } = parsed.data;
  const apiKey = process.env.ETHERSCAN_API_KEY?.trim();
  if (!apiKey || !addresses.length) return ok({});

  try {
    if (!(await listEtherscanAbiChains()).includes(chainId)) return ok({});
    const uniqueAddresses = [...new Set(addresses.map((address) => address.toLowerCase()))];
    return ok(await resolveContractNames(apiKey, chainId, uniqueAddresses, request.signal));
  } catch (error) {
    return fail(error, 502);
  }
}
