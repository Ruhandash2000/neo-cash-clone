import { describe, expect, it } from "vitest";
import {
  extractPaymentReturnIds,
  flattenPaymentPayload,
  parseNormalizedSearchParams,
} from "@/lib/moneybag-callbacks";

describe("Moneybag callback parsing", () => {
  it("extracts order_id and transaction_id from nested Moneybag JSON IPN payloads", () => {
    const payload = {
      event: "payment.success",
      data: {
        order_id: "MB_WLT_1797683806414_TZW1R",
        transaction_id: "txn_cmJBTN3dQTBVk3C6Upxfu2",
        amount: "500.00",
        currency: "BDT",
        status: "success",
      },
      timestamp: "2026-12-19T18:36:46+06:00",
    };

    const flattened = flattenPaymentPayload(payload);
    expect(flattened["order_id"]).toBe("MB_WLT_1797683806414_TZW1R");
    expect(flattened["transaction_id"]).toBe("txn_cmJBTN3dQTBVk3C6Upxfu2");
    expect(extractPaymentReturnIds(flattened, "https://example.com/api/payment/ipn")).toEqual({
      orderId: "MB_WLT_1797683806414_TZW1R",
      transactionId: "txn_cmJBTN3dQTBVk3C6Upxfu2",
    });
  });

  it("preserves flat top-level JSON and form-encoded payloads", () => {
    const flat = flattenPaymentPayload({
      tran_id: "MB_FEE_123456789_ABCDE",
      txn_id: "txn_flat_999",
      amount: 1500,
    });
    expect(extractPaymentReturnIds(flat, "https://example.com/api/payment/ipn")).toEqual({
      orderId: "MB_FEE_123456789_ABCDE",
      transactionId: "txn_flat_999",
    });
  });

  it("recovers orderId and transactionId from malformed double-question-mark URLs", () => {
    const url =
      "https://example.com/api/payment/success?tran_id=MB_WLT_123456789_ABCDE?transaction_id=txn_999";
    const params = parseNormalizedSearchParams(url);
    expect(params.get("tran_id")).toBe("MB_WLT_123456789_ABCDE");
    expect(params.get("transaction_id")).toBe("txn_999");
    expect(extractPaymentReturnIds({}, url)).toEqual({
      orderId: "MB_WLT_123456789_ABCDE",
      transactionId: "txn_999",
    });
  });

  it("supports standard query strings and alternate provider parameter keys", () => {
    expect(
      extractPaymentReturnIds(
        {},
        "https://example.com/api/payment/success?order_id=MB_WLT_123456789_ABCDE&trxID=trx_abc",
      ),
    ).toEqual({
      orderId: "MB_WLT_123456789_ABCDE",
      transactionId: "trx_abc",
    });

    expect(
      extractPaymentReturnIds(
        { mer_txnid: "SSL_123", payment_id: "pay_456" },
        "https://example.com/api/payment/success",
      ),
    ).toEqual({
      orderId: "SSL_123",
      transactionId: "pay_456",
    });
  });

  it("returns empty IDs safely for empty or malformed inputs", () => {
    expect(flattenPaymentPayload(null)).toEqual({});
    expect(flattenPaymentPayload(["invalid"])).toEqual({});
    expect(extractPaymentReturnIds({}, "")).toEqual({ orderId: "", transactionId: "" });
  });
});
