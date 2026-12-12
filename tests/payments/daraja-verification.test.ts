import { describe, expect, it } from "vitest";
import { buildStkVerificationRecord } from "../../lib/payments/providers/safaricom-daraja/verification";

describe("buildStkVerificationRecord", () => {
  const input = {
    providerId: "provider-1",
    paymentAttemptId: "attempt-1",
    callbackEventId: "event-1",
    providerStatus: {
      checkoutRequestId: "ws_CO_123",
      merchantRequestId: "merchant-123",
      resultCode: "0",
      resultDescription: "The service request is processed successfully.",
    },
  };

  it("binds independent successful provider evidence to the attempt and authenticated callback", () => {
    expect(buildStkVerificationRecord(input)).toMatchObject({
      provider_id: "provider-1",
      payment_attempt_id: "attempt-1",
      callback_event_id: "event-1",
      verification_method: "daraja_stk_query",
      checkout_request_id: "ws_CO_123",
      merchant_request_id: "merchant-123",
      result_code: "0",
      verification_status: "success",
    });
  });

  it("produces a stable SHA-256 digest for an identical provider response", () => {
    const first = buildStkVerificationRecord(input);
    const second = buildStkVerificationRecord(input);
    expect(first.response_digest).toMatch(/^[a-f0-9]{64}$/);
    expect(second.response_digest).toBe(first.response_digest);
  });

  it("does not treat pending or failed provider responses as successful evidence", () => {
    expect(buildStkVerificationRecord({
      ...input,
      providerStatus: { ...input.providerStatus, resultCode: null },
    }).verification_status).toBe("pending");

    expect(buildStkVerificationRecord({
      ...input,
      providerStatus: { ...input.providerStatus, resultCode: "1032" },
    }).verification_status).toBe("failure");
  });
});
