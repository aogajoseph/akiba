import { createHash } from "node:crypto";
import type { createServiceClient } from "@/lib/supabase/service";
import type { StkQueryResult } from "./stk";

type ServiceClient = ReturnType<typeof createServiceClient>;

export function buildStkVerificationRecord(input: {
  providerId: string;
  paymentAttemptId: string;
  callbackEventId: string;
  providerStatus: StkQueryResult;
}) {
  const response = {
    checkoutRequestId: input.providerStatus.checkoutRequestId,
    merchantRequestId: input.providerStatus.merchantRequestId,
    resultCode: input.providerStatus.resultCode,
    resultDescription: input.providerStatus.resultDescription,
  };
  const responseDigest = createHash("sha256")
    .update(JSON.stringify(response))
    .digest("hex");

  return {
    provider_id: input.providerId,
    payment_attempt_id: input.paymentAttemptId,
    callback_event_id: input.callbackEventId,
    verification_method: "daraja_stk_query" as const,
    checkout_request_id: response.checkoutRequestId,
    merchant_request_id: response.merchantRequestId,
    result_code: response.resultCode,
    result_description: response.resultDescription,
    verification_status: response.resultCode === "0"
      ? "success" as const
      : response.resultCode === null
        ? "pending" as const
        : "failure" as const,
    response_digest: responseDigest,
  };
}

/**
 * Persist independent provider evidence idempotently. A repeated identical
 * STK Query response reuses the existing evidence row rather than creating
 * duplicate verification records.
 */
export async function recordStkQueryVerification(
  service: ServiceClient,
  input: {
    providerId: string;
    paymentAttemptId: string;
    callbackEventId: string;
    providerStatus: StkQueryResult;
  },
): Promise<string> {
  const record = buildStkVerificationRecord(input);
  const { data, error } = await service
    .from("akiba_provider_verifications")
    .upsert(record, {
      onConflict: "payment_attempt_id,response_digest",
      ignoreDuplicates: true,
    })
    .select("id")
    .maybeSingle();

  if (error) throw error;
  if (data?.id) return data.id;

  const { data: existing, error: lookupError } = await service
    .from("akiba_provider_verifications")
    .select("id")
    .eq("payment_attempt_id", input.paymentAttemptId)
    .eq("response_digest", record.response_digest)
    .single();

  if (lookupError || !existing) {
    throw lookupError ?? new Error("Could not load persisted Safaricom verification evidence.");
  }
  return existing.id;
}
