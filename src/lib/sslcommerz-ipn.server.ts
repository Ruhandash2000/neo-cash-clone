/**
 * Server-only aamarPay callback verification and payment settlement.
 * The provider's browser callback is treated only as a lookup hint. Settlement
 * requires a successful server-to-server transaction lookup and a DB session
 * whose amount, currency, owner, and merchant transaction ID all match.
 */

import type { PaymentPurpose } from "./sslcommerz.functions";

const AAMARPAY_SANDBOX_VERIFY_URL = "https://sandbox.aamarpay.com/api/v1/trxcheck/request.php";
const AAMARPAY_LIVE_VERIFY_URL = "https://secure.aamarpay.com/api/v1/trxcheck/request.php";

function getAamarPayConfig() {
  const sandbox = (process.env["AAMARPAY_SANDBOX"] ?? "true") !== "false";
  return {
    storeId: process.env["AAMARPAY_STORE_ID"] ?? "aamarpaytest",
    signatureKey: process.env["AAMARPAY_SIGNATURE_KEY"] ?? "dbb74894e82415a2f7ff0ec3a97e4183",
    verifyUrl: sandbox ? AAMARPAY_SANDBOX_VERIFY_URL : AAMARPAY_LIVE_VERIFY_URL,
  };
}

type AamarPayTransaction = {
  mer_txnid?: string;
  store_id?: string;
  amount?: string;
  amount_bdt?: string;
  pay_status?: string;
  status_code?: string;
  currency?: string;
  currency_merchant?: string;
  pg_txnid?: string;
  bank_trxid?: string;
  payment_type?: string;
  payment_processor?: string;
};

function callbackTransactionId(body: Record<string, string>) {
  return body["tran_id"] || body["mer_txnid"] || body["request_id"] || "";
}

/**
 * Verify the transaction with aamarPay and settle its matching DB session.
 * When expectedUserId is provided, the lookup is restricted to that owner.
 */
export async function handleAamarPayValidation(
  body: Record<string, string>,
  expectedUserId?: string,
): Promise<{ settled: boolean; error?: string }> {
  const tranId = callbackTransactionId(body);
  if (!tranId || tranId.length > 64) {
    return { settled: false, error: "Missing or invalid merchant transaction ID." };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  let sessionQuery = db.from("sslcommerz_sessions").select("*").eq("tran_id", tranId);
  if (expectedUserId) sessionQuery = sessionQuery.eq("user_id", expectedUserId);
  const { data: session, error: sessionLookupError } = await sessionQuery.maybeSingle();

  if (sessionLookupError || !session) {
    return { settled: false, error: "Payment session not found." };
  }
  if (session.status === "validated") return { settled: true };
  if (session.status === "refunded" || session.status === "cancelled") {
    return { settled: false, error: "Payment session is no longer payable." };
  }

  const cfg = getAamarPayConfig();
  const verifyUrl = new URL(cfg.verifyUrl);
  verifyUrl.searchParams.set("request_id", tranId);
  verifyUrl.searchParams.set("store_id", cfg.storeId);
  verifyUrl.searchParams.set("signature_key", cfg.signatureKey);
  verifyUrl.searchParams.set("type", "json");

  let verified: AamarPayTransaction;
  try {
    const response = await fetch(verifyUrl, { signal: AbortSignal.timeout(8000) });
    if (!response.ok)
      return { settled: false, error: "Payment provider verification is unavailable." };
    verified = (await response.json()) as AamarPayTransaction;
  } catch {
    // A timeout or network error must leave the session retryable and unpaid.
    return { settled: false, error: "Payment provider verification is unavailable." };
  }

  const payStatus = verified.pay_status?.trim().toLowerCase();
  const isSuccessful = verified.status_code === "2" && payStatus === "successful";
  if (!isSuccessful) {
    if (payStatus === "failed" || payStatus === "cancelled") {
      await db
        .from("sslcommerz_sessions")
        .update({
          status: payStatus === "cancelled" ? "cancelled" : "failed",
          ipn_received_at: new Date().toISOString(),
          ipn_raw: {
            provider: "aamarPay",
            status_code: verified.status_code,
            pay_status: verified.pay_status,
          },
        })
        .eq("tran_id", tranId);
    }
    return { settled: false, error: "The payment provider has not confirmed this transaction." };
  }

  const reportedStoreId = verified.store_id;
  const reportedTranId = verified.mer_txnid;
  const currency = (verified.currency_merchant || verified.currency || "").toUpperCase();
  const paidAmount = Number(verified.amount_bdt || verified.amount);
  const expectedAmount = Number(session.amount);

  if (reportedStoreId !== cfg.storeId) {
    return { settled: false, error: "Payment provider store mismatch." };
  }
  if (reportedTranId !== tranId) {
    return { settled: false, error: "Payment provider transaction ID mismatch." };
  }
  if (currency !== "BDT") {
    return { settled: false, error: "Payment currency mismatch." };
  }
  if (
    !Number.isFinite(paidAmount) ||
    paidAmount <= 0 ||
    Math.abs(paidAmount - expectedAmount) > 0.01
  ) {
    return { settled: false, error: "Payment amount does not match the session." };
  }

  const userId = session.user_id as string;
  const institutionId = session.institution_id as string;
  const purpose = session.purpose as PaymentPurpose;
  const feeId = session.fee_id as string | null;
  const providerRef = verified.pg_txnid || verified.bank_trxid || tranId;
  const paymentMethod = verified.payment_type || verified.payment_processor || "aamarPay";

  let transactionId: string | null = null;
  let settlementError: { message?: string } | null = null;

  if (purpose === "fee_payment" && feeId) {
    const { data, error } = await db.rpc("pay_fee_from_gateway", {
      p_user_id: userId,
      p_fee_id: feeId,
      p_institution_id: institutionId,
      p_amount: expectedAmount,
      p_tran_id: tranId,
      p_val_id: providerRef,
      p_card_type: paymentMethod,
    });
    transactionId = data;
    settlementError = error;
  } else if (purpose === "wallet_topup") {
    const { data, error } = await db.rpc("credit_wallet_after_payment", {
      p_user_id: userId,
      p_institution_id: institutionId,
      p_amount: expectedAmount,
      p_tran_id: tranId,
      p_val_id: providerRef,
      p_card_type: paymentMethod,
    });
    transactionId = data;
    settlementError = error;
  } else {
    return { settled: false, error: "Invalid payment purpose." };
  }

  if (settlementError) {
    console.error("[aamarPay] Settlement RPC failed.");
    return { settled: false, error: "Failed to settle the verified payment." };
  }

  const { error: sessionError } = await db
    .from("sslcommerz_sessions")
    .update({
      status: "validated",
      val_id: providerRef,
      bank_tran_id: verified.bank_trxid ?? null,
      card_type: paymentMethod,
      store_amount: paidAmount,
      ipn_received_at: new Date().toISOString(),
      ipn_raw: {
        provider: "aamarPay",
        status_code: verified.status_code,
        pay_status: verified.pay_status,
      },
      transaction_id: transactionId,
    })
    .eq("tran_id", tranId);

  if (sessionError) {
    console.error("[aamarPay] Could not mark verified session as settled.");
    return { settled: false, error: "Failed to record the verified payment." };
  }

  const { error: notificationError } = await db.from("notifications").insert({
    user_id: userId,
    title: purpose === "fee_payment" ? "Fee Payment Confirmed" : "Wallet Top-up Confirmed",
    body: `Your payment of ৳${expectedAmount.toLocaleString()} was verified.`,
    type: "payment",
    is_read: false,
    entity_type: "transaction",
    entity_id: transactionId,
  });
  if (notificationError) {
    console.error("[aamarPay] Verified payment notification could not be saved.");
  }

  return { settled: true };
}

/** Backward-compatible name used by the existing payment callback routes. */
export const handleIPNValidation = handleAamarPayValidation;
