import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockHandleMoneybagValidation } = vi.hoisted(() => ({
  mockHandleMoneybagValidation: vi.fn(),
}));

vi.mock("@/lib/moneybag-checkout.server", () => ({
  handleMoneybagValidation: mockHandleMoneybagValidation,
}));

import { handleMoneybagIpn } from "@/lib/moneybag-ipn.server";
import { extractPaymentReturnIds, flattenPaymentPayload } from "@/lib/moneybag-callbacks";

describe("Moneybag IPN handling", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("acknowledges an IPN only after server-side verification settles it", async () => {
    mockHandleMoneybagValidation.mockResolvedValue({ settled: true });

    const result = await handleMoneybagIpn("MB_WLT_123456789_ABCDE", "txn_test_123");

    expect(mockHandleMoneybagValidation).toHaveBeenCalledWith(
      "MB_WLT_123456789_ABCDE",
      "txn_test_123",
    );
    expect(result).toEqual({ status: 200, body: "OK" });
  });

  it("does not trust a payment reference without a transaction ID", async () => {
    const result = await handleMoneybagIpn("MB_WLT_123456789_ABCDE", "");

    expect(mockHandleMoneybagValidation).not.toHaveBeenCalled();
    expect(result.status).toBe(400);
  });

  it("does not acknowledge a provider-unverified payment", async () => {
    mockHandleMoneybagValidation.mockResolvedValue({
      settled: false,
      error: "Payment is not verified.",
    });

    const result = await handleMoneybagIpn("MB_WLT_123456789_ABCDE", "txn_test_123");

    expect(result.status).toBe(400);
    expect(result.body).not.toBe("OK");
  });

  it("asks Moneybag to retry if verification processing throws", async () => {
    mockHandleMoneybagValidation.mockRejectedValue(new Error("temporary database failure"));

    const result = await handleMoneybagIpn("MB_WLT_123456789_ABCDE", "txn_test_123");

    expect(result.status).toBe(503);
  });

  it("handles nested Moneybag JSON IPN envelopes through extractPaymentReturnIds", async () => {
    mockHandleMoneybagValidation.mockResolvedValue({ settled: true });

    const body = flattenPaymentPayload({
      event: "payment.success",
      data: {
        order_id: "MB_WLT_123456789_ABCDE",
        transaction_id: "txn_nested_123",
        status: "success",
      },
    });
    const { orderId, transactionId } = extractPaymentReturnIds(
      body,
      "https://neo-cash-clone.sp2khb.workers.dev/api/payment/ipn",
    );
    const result = await handleMoneybagIpn(orderId, transactionId);

    expect(mockHandleMoneybagValidation).toHaveBeenCalledWith(
      "MB_WLT_123456789_ABCDE",
      "txn_nested_123",
    );
    expect(result).toEqual({ status: 200, body: "OK" });
  });
});
