/** Authenticated browser-facing wrappers for Moneybag checkout operations. */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { PaymentPurpose } from "./sslcommerz.functions";

type InitiateMoneybagPaymentInput = {
  purpose: PaymentPurpose;
  amount: number;
  institutionId: string;
  feeId?: string;
  feeTitle?: string;
  returnOrigin?: string;
};

export const initiateMoneybagPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown): InitiateMoneybagPaymentInput => {
    if (!value || typeof value !== "object") throw new Error("Invalid payment request.");
    const input = value as Record<string, unknown>;
    if (input["purpose"] !== "fee_payment" && input["purpose"] !== "wallet_topup") {
      throw new Error("Invalid payment purpose.");
    }
    if (typeof input["amount"] !== "number" || !Number.isFinite(input["amount"])) {
      throw new Error("Invalid payment amount.");
    }
    if (typeof input["institutionId"] !== "string" || input["institutionId"].length > 100) {
      throw new Error("Invalid institution.");
    }
    if (input["purpose"] === "fee_payment" && typeof input["feeId"] !== "string") {
      throw new Error("Select a fee before starting checkout.");
    }
    return {
      purpose: input["purpose"],
      amount: input["amount"],
      institutionId: input["institutionId"],
      ...(typeof input["feeId"] === "string" ? { feeId: input["feeId"] } : {}),
      ...(typeof input["feeTitle"] === "string"
        ? { feeTitle: input["feeTitle"].slice(0, 255) }
        : {}),
      ...(typeof input["returnOrigin"] === "string"
        ? { returnOrigin: input["returnOrigin"].slice(0, 300) }
        : {}),
    };
  })
  .handler(async ({ context, data }) => {
    const { createMoneybagCheckout } = await import("@/lib/moneybag-checkout.server");
    const result = await createMoneybagCheckout(context.userId, data);
    if (!result.ok) throw new Error(result.error);
    return result;
  });

export const verifyMoneybagPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown) => {
    if (!value || typeof value !== "object") throw new Error("Invalid payment reference.");
    const input = value as Record<string, unknown>;
    const orderId = input["orderId"];
    const transactionId = input["transactionId"];
    if (typeof orderId !== "string" || orderId.length > 36) {
      throw new Error("Invalid payment order.");
    }
    if (
      transactionId !== undefined &&
      (typeof transactionId !== "string" || transactionId.length > 200)
    ) {
      throw new Error("Invalid payment transaction.");
    }
    return { orderId, ...(transactionId ? { transactionId } : {}) };
  })
  .handler(async ({ context, data }) => {
    const { handleMoneybagValidation, checkMoneybagSessionSettled } = await import(
      "@/lib/moneybag-checkout.server"
    );
    if (!data.transactionId) {
      return checkMoneybagSessionSettled(data.orderId, context.userId);
    }
    return handleMoneybagValidation(data.orderId, data.transactionId, context.userId);
  });
