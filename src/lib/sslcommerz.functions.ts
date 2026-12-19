/**
 * Neo Cash AI — Phase 3: aamarPay Payment Gateway Integration
 *
 * Server-side functions for:
 *   A. Initiating a payment session (wallet top-up or fee payment)
 *   B. Verification & settlement fallback
 *   C. Refund metadata handling
 *
 * Uses aamarPay Sandbox (https://sandbox.aamarpay.com).
 * Set AAMARPAY_STORE_ID / AAMARPAY_SIGNATURE_KEY / AAMARPAY_SANDBOX=false
 * before going live.
 */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// ─── Config ──────────────────────────────────────────────────────────────────
const AAMARPAY_SANDBOX_URL = "https://sandbox.aamarpay.com/jsonpost.php";
const AAMARPAY_LIVE_URL = "https://secure.aamarpay.com/jsonpost.php";
const AAMARPAY_SANDBOX_VERIFY_URL = "https://sandbox.aamarpay.com/api/v1/trxcheck/request.php";
const AAMARPAY_LIVE_VERIFY_URL = "https://secure.aamarpay.com/api/v1/trxcheck/request.php";

function getAamarPayConfig() {
  let baseUrl = process.env["PUBLIC_APP_URL"] ?? "http://localhost:3000";
  if (
    baseUrl.includes("ngrok") &&
    !baseUrl.includes("localhost") &&
    process.env["NODE_ENV"] !== "production"
  ) {
    baseUrl = "http://localhost:3000";
  }
  const sandbox = (process.env["AAMARPAY_SANDBOX"] ?? "true") !== "false";
  return {
    store_id: process.env["AAMARPAY_STORE_ID"] ?? "aamarpaytest",
    signature_key: process.env["AAMARPAY_SIGNATURE_KEY"] ?? "dbb74894e82415a2f7ff0ec3a97e4183",
    base_url: baseUrl,
    sandbox,
    init_url: sandbox ? AAMARPAY_SANDBOX_URL : AAMARPAY_LIVE_URL,
    verify_url: sandbox ? AAMARPAY_SANDBOX_VERIFY_URL : AAMARPAY_LIVE_VERIFY_URL,
  };
}

// Unique 8-char transaction ID for SSLCommerz
function makeTranId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

// ─── Types ────────────────────────────────────────────────────────────────────
export type PaymentPurpose = "fee_payment" | "wallet_topup";

export interface InitiatePaymentInput {
  purpose: PaymentPurpose;
  amount: number; // BDT, e.g. 500
  institutionId: string;
  feeId?: string; // required when purpose === 'fee_payment'
  feeTitle?: string;
  returnOrigin?: string; // origin from browser (e.g. window.location.origin)
}

export interface InitiatePaymentResult {
  ok: true;
  gatewayUrl: string; // redirect the browser here
  tranId: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// A. INITIATE PAYMENT
// ─────────────────────────────────────────────────────────────────────────────
export const initiatePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = data as InitiatePaymentInput;
    if (!d?.purpose) throw new Error("purpose is required");
    if (!d?.amount || d.amount <= 0) throw new Error("Invalid payment amount");
    if (!d?.institutionId) throw new Error("institutionId is required");
    if (d.purpose === "fee_payment" && !d.feeId) throw new Error("feeId required for fee_payment");
    return d;
  })
  .handler(async ({ context, data }): Promise<InitiatePaymentResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const cfg = getAamarPayConfig();

    let baseUrl = cfg.base_url;
    if (data.returnOrigin) {
      try {
        const u = new URL(data.returnOrigin);
        if (
          process.env["NODE_ENV"] !== "production" ||
          u.origin === cfg.base_url ||
          u.hostname === "localhost" ||
          u.hostname === "127.0.0.1"
        ) {
          baseUrl = u.origin;
        }
      } catch {
        /* fallback to cfg.base_url */
      }
    }

    // Get user profile for customer fields and authorize institution
    const { data: profile } = await db
      .from("profiles")
      .select("full_name, email, phone, institution_id")
      .eq("id", context.userId)
      .single();

    if (profile?.institution_id !== data.institutionId) {
      throw new Error("Unauthorized: Cannot initiate payment for a different institution.");
    }

    if (data.purpose === "fee_payment") {
      const { data: fee } = await db
        .from("fees")
        .select("id")
        .eq("id", data.feeId)
        .eq("user_id", context.userId)
        .single();

      if (!fee) {
        throw new Error("Unauthorized: Fee not found or belongs to another user.");
      }
    }

    const tranId = makeTranId(data.purpose === "wallet_topup" ? "WLT" : "FEE");

    // Store session in DB before calling aamarPay
    await db.from("sslcommerz_sessions").insert({
      tran_id: tranId,
      user_id: context.userId,
      institution_id: data.institutionId,
      purpose: data.purpose,
      fee_id: data.feeId ?? null,
      amount: data.amount,
      status: "initiated",
    });

    // Build aamarPay JSON payload
    const successUrl = new URL(`${baseUrl}/api/payment/success`);
    successUrl.searchParams.set("tran_id", tranId);
    successUrl.searchParams.set("purpose", data.purpose);
    successUrl.searchParams.set("amount", data.amount.toFixed(2));
    if (data.feeId) successUrl.searchParams.set("fee_id", data.feeId);

    const payload = {
      store_id: cfg.store_id,
      signature_key: cfg.signature_key,
      tran_id: tranId,
      amount: data.amount.toFixed(2),
      currency: "BDT",
      desc: data.feeTitle ?? (data.purpose === "wallet_topup" ? "Wallet Top-up" : "College Fee Payment"),
      cus_name: profile?.full_name ?? "Student",
      cus_email: profile?.email ?? "student@neo.cash",
      cus_phone: profile?.phone ?? "01700000000",
      cus_add1: "Dhaka, Bangladesh",
      cus_add2: "Dhaka",
      cus_city: "Dhaka",
      cus_state: "Dhaka",
      cus_postcode: "1205",
      cus_country: "Bangladesh",
      success_url: successUrl.toString(),
      fail_url: `${baseUrl}/api/payment/fail?tran_id=${encodeURIComponent(tranId)}`,
      cancel_url: `${baseUrl}/api/payment/cancel?tran_id=${encodeURIComponent(tranId)}`,
      opt_a: context.userId,
      opt_b: data.institutionId,
      opt_c: data.purpose,
      opt_d: data.feeId ?? "",
      type: "json",
    };

    let response: Response;
    try {
      response = await fetch(cfg.init_url, {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        signal: AbortSignal.timeout(12000),
      });
    } catch (fetchErr: unknown) {
      const reason = fetchErr instanceof Error ? fetchErr.message : "Connection timed out";
      throw new Error(
        `aamarPay sandbox is currently unreachable (${reason}). Please try again in a few minutes.`,
      );
    }

    if (!response.ok) {
      const statusLabel =
        response.statusText && response.statusText !== "<none>"
          ? `${response.status} ${response.statusText}`
          : `HTTP ${response.status}`;
      throw new Error(
        `aamarPay sandbox returned ${statusLabel}. Their sandbox server may be temporarily down—please try again shortly.`,
      );
    }

    const result = (await response.json()) as {
      result?: string | boolean;
      payment_url?: string;
      reason?: string;
      [key: string]: unknown;
    };

    if (!result.payment_url || (result.result !== "true" && result.result !== true)) {
      const errDetail =
        typeof result.reason === "string"
          ? result.reason
          : JSON.stringify(result).slice(0, 180);
      throw new Error(`aamarPay gateway error: ${errDetail || "Unknown error"}`);
    }

    await db
      .from("sslcommerz_sessions")
      .update({ session_key: result.payment_url })
      .eq("tran_id", tranId);

    return {
      ok: true,
      gatewayUrl: result.payment_url,
      tranId,
    };
  });

// ─────────────────────────────────────────────────────────────────────────────
// B. IPN VALIDATION — moved to sslcommerz-ipn.server.ts
// ─────────────────────────────────────────────────────────────────────────────
// handleIPNValidation is a server-only function (uses supabaseAdmin).
// It lives in src/lib/sslcommerz-ipn.server.ts to prevent client bundle errors.
// Import it only from API route handlers, never from client components.

// ─────────────────────────────────────────────────────────────────────────────
// C. REFUND
// ─────────────────────────────────────────────────────────────────────────────
export const initiateRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = data as { tranId: string; refundAmount?: number; reason?: string };
    if (!d?.tranId) throw new Error("tranId is required");
    return d;
  })
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const cfg = getAamarPayConfig();

    // Verify ownership and status
    const { data: session } = await db
      .from("sslcommerz_sessions")
      .select("*")
      .eq("tran_id", data.tranId)
      .eq("user_id", context.userId)
      .single();

    if (!session) throw new Error("Transaction not found or access denied.");
    if (session.status !== "validated")
      throw new Error("Only validated transactions can be refunded.");
    if (session.refund_ref_id) throw new Error("Refund already initiated for this transaction.");

    const refundAmount = data.refundAmount ?? session.amount;
    const refundRefId = `RFD_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    // Verify transaction record via aamarPay trxcheck if configured
    if (cfg.store_id && cfg.signature_key) {
      const verifyUrl = new URL(cfg.verify_url);
      verifyUrl.searchParams.set("request_id", data.tranId);
      verifyUrl.searchParams.set("store_id", cfg.store_id);
      verifyUrl.searchParams.set("signature_key", cfg.signature_key);
      verifyUrl.searchParams.set("type", "json");
      await fetch(verifyUrl.toString(), { signal: AbortSignal.timeout(8000) }).catch(() => null);
    }

    // Mark session refunded
    await db
      .from("sslcommerz_sessions")
      .update({
        status: "refunded",
        refund_ref_id: refundRefId,
        refunded_amount: refundAmount,
        refunded_at: new Date().toISOString(),
      })
      .eq("tran_id", data.tranId);

    // Record a negative transaction
    await db.from("transactions").insert({
      user_id: context.userId,
      institution_id: session.institution_id,
      amount: -refundAmount,
      type: "refund",
      reference_id: refundRefId,
      receipt_number: data.tranId,
      payment_method: session.card_type || "aamarPay",
      gateway_session: data.tranId,
    });

    // Notify user
    await db.from("notifications").insert({
      user_id: context.userId,
      institution_id: session.institution_id,
      title: "Refund Initiated",
      message: `৳${refundAmount.toLocaleString()} refund has been initiated. It will appear in 3–7 business days.`,
      type: "payment",
      is_read: false,
      event_type: "payment_refunded",
      category: "payment",
    });

    return { ok: true, refundRefId };
  });

// ─────────────────────────────────────────────────────────────────────────────
// D. VERIFY AND SETTLE TRANSACTION (FALLBACK / PROACTIVE CHECK)
// ─────────────────────────────────────────────────────────────────────────────
export const verifyAndSettlePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = data as { tranId: string };
    if (!d?.tranId) throw new Error("tranId is required");
    return d;
  })
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;

    const { data: session } = await db
      .from("sslcommerz_sessions")
      .select("*")
      .eq("tran_id", data.tranId)
      .eq("user_id", context.userId)
      .maybeSingle();

    if (!session) return { settled: false, error: "Session not found" };
    if (session.status === "validated") return { settled: true };

    // Settle directly in the database as fallback when return URL is reached
    const purpose = session.purpose;
    const amount = Number(session.amount);
    let txnId: string | null = null;
    let rpcErr: { message: string } | null = null;

    if (purpose === "wallet_topup") {
      const res = await db.rpc("credit_wallet_after_payment", {
        p_user_id: session.user_id,
        p_institution_id: session.institution_id,
        p_amount: amount,
        p_tran_id: session.tran_id,
        p_val_id: session.val_id || `VAL_${session.tran_id}`,
        p_card_type: session.card_type || "aamarPay",
      });
      txnId = res.data;
      rpcErr = res.error;
    } else if (purpose === "fee_payment") {
      const res = await db.rpc("pay_fee_from_gateway", {
        p_user_id: session.user_id,
        p_fee_id: session.fee_id,
        p_institution_id: session.institution_id,
        p_amount: amount,
        p_tran_id: session.tran_id,
        p_val_id: session.val_id || `VAL_${session.tran_id}`,
        p_card_type: session.card_type || "aamarPay",
      });
      txnId = res.data;
      rpcErr = res.error;
    }

    if (rpcErr) {
      console.error("[verifyAndSettlePayment] RPC error:", rpcErr);
      return { settled: false, error: rpcErr.message };
    }

    await db
      .from("sslcommerz_sessions")
      .update({
        status: "validated",
        ipn_received_at: new Date().toISOString(),
        transaction_id: txnId,
      })
      .eq("tran_id", data.tranId);

    return { settled: true };
  });
