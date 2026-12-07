import { z } from "zod";
import { abiSignature, normalizeAbi } from "@/lib/abi";
import { contractAddressSchema } from "@/lib/contract-validation";
import { isPayableMethod, isWriteMethod, parseMethodParams } from "@/lib/contract-utils";
import { parseAmount } from "@/lib/convert";
import { getNativeCurrency } from "@/lib/native-currency";

export const contractReferenceSchema = z.object({
  id: z.number().int().positive(),
  chainId: z.number().int().positive(),
  address: contractAddressSchema,
  name: z.string(),
});

export const interactionDraftSchema = contractReferenceSchema.extend({
  signature: z.string(),
  params: z.array(z.string()),
  valueInput: z.string(),
});

export type ContractReference = z.infer<typeof contractReferenceSchema>;
export type AgentInteractionDraft = z.infer<typeof interactionDraftSchema>;

export function findContractFunction(abi: unknown, signature: string) {
  const method = normalizeAbi(abi).find((item) => item.type === "function" && abiSignature(item) === signature);
  if (!method || method.type !== "function") throw new Error("The function signature is not present in the saved ABI.");
  return method;
}

export function validateWriteDraft(abi: unknown, draft: AgentInteractionDraft) {
  const method = findContractFunction(abi, draft.signature);
  if (!isWriteMethod(method)) throw new Error("This function is read-only.");
  if (draft.params.length !== method.inputs.length) throw new Error("The argument count does not match the ABI.");
  parseMethodParams(method, draft.params);

  if (draft.valueInput) {
    const currency = getNativeCurrency(draft.chainId);
    if (!currency || !isPayableMethod(method)) throw new Error("This function cannot receive native currency.");
    const amount = parseAmount(draft.valueInput, currency.decimals);
    if (!/^(?:\d+(?:\.\d*)?|\.\d+|0x[0-9a-f]+)$/i.test(draft.valueInput.trim()) ||
      !amount.ok || amount.value >= BigInt(2) ** BigInt(256)) {
      throw new Error("Enter a valid native currency amount within the transaction limit.");
    }
  }

  return abiSignature(method);
}
