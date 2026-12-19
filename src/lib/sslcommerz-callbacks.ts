/**
 * Payment provider callbacks — POST /api/payment/*
 *
 * Uses TanStack Start's createServerFn with typed validator.
 * aamarPay POSTs form data to these endpoints. The route handler
 * extracts the body and passes it as a plain object to the server fn.
 *
 * Wire this into app.config.ts nitro.handlers if using SSR mode,
 * or register in the TanStack Start server plugin.
 *
 * For now: accessible as a POST-able server fn at /api/payment/ipn
 */
import { createServerFn } from "@tanstack/react-start";
import { handleIPNValidation } from "@/lib/sslcommerz-ipn.server";

export const ipnHandler = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    // The provider sends form-urlencoded; TanStack Start deserializes it as an object
    return data as Record<string, string>;
  })
  .handler(async ({ data }) => {
    const result = await handleIPNValidation(data);
    // The provider expects an acknowledgement after server-side verification.
    return { settled: result.settled, error: result.error };
  });

export const successHandler = createServerFn({ method: "POST" })
  .validator((data: unknown) => data as Record<string, string>)
  .handler(async ({ data }) => {
    await handleIPNValidation(data).catch(() => null);
    const tranId = data["tran_id"] ?? data["mer_txnid"] ?? "";
    return {
      redirectTo: `/dashboard?payment=success${tranId ? `&tran_id=${encodeURIComponent(tranId)}` : ""}`,
    };
  });

export const failHandler = createServerFn({ method: "POST" })
  .validator((data: unknown) => data as Record<string, string>)
  .handler(async ({ data }) => {
    const tranId = data["tran_id"] ?? data["mer_txnid"] ?? "";
    await handleIPNValidation({ ...data, tran_id: tranId }).catch(() => null);
    return {
      redirectTo: `/dashboard?payment=failed${tranId ? `&tran_id=${encodeURIComponent(tranId)}` : ""}`,
    };
  });

export const cancelHandler = createServerFn({ method: "POST" })
  .validator((data: unknown) => data as Record<string, string>)
  .handler(async ({ data }) => {
    const tranId = data["tran_id"] ?? data["mer_txnid"] ?? "";
    await handleIPNValidation({ ...data, tran_id: tranId }).catch(() => null);
    return {
      redirectTo: `/dashboard?payment=cancelled${tranId ? `&tran_id=${encodeURIComponent(tranId)}` : ""}`,
    };
  });
