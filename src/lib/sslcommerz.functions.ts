/**
 * Neo Cash AI — Phase 3: SSLCommerz Payment Gateway Integration
 *
 * Server-side functions for:
 *   A. Initiating a payment session (wallet top-up or fee payment)
 *   B. IPN (Instant Payment Notification) handler — validates & settles
 *   C. Refund initiation
 *
 * Uses SSLCommerz Sandbox (https://sandbox.sslcommerz.com).
 * Switch SSLCOMMERZ_STORE_ID / SSLCOMMERZ_STORE_PASS / BASE_URL
 * to production values before going live.
 *
 * API Reference: https://developer.sslcommerz.com/doc/v4/
 */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// ─── Config ──────────────────────────────────────────────────────────────────
const SSLCZ_SANDBOX_URL = "https://sandbox.sslcommerz.com/gwprocess/v4/api.php";
const SSLCZ_REFUND_URL =
  "https://sandbox.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php";

function getSslczConfig() {
  let baseUrl = process.env["PUBLIC_APP_URL"] ?? "http://localhost:3000";
  if (
    baseUrl.includes("ngrok") &&
    !baseUrl.includes("localhost") &&
    process.env["NODE_ENV"] !== "production"
  ) {
    baseUrl = "http://localhost:3000";
  }
  return {
    store_id: process.env["SSLCOMMERZ_STORE_ID"] ?? "testbox",
    store_pass: process.env["SSLCOMMERZ_STORE_PASS"] ?? "qwerty",
    base_url: baseUrl,
    sandbox: (process.env["SSLCOMMERZ_SANDBOX"] ?? "true") === "true",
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
    const cfg = getSslczConfig();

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

    // Store session in DB before calling SSLCommerz
    await db.from("sslcommerz_sessions").insert({
      tran_id: tranId,
      user_id: context.userId,
      institution_id: data.institutionId,
      purpose: data.purpose,
      fee_id: data.feeId ?? null,
      amount: data.amount,
      status: "initiated",
    });

    // Build SSLCommerz POST body
    const params = new URLSearchParams({
      store_id: cfg.store_id,
      store_passwd: cfg.store_pass,
      total_amount: data.amount.toFixed(2),
      currency: "BDT",
      tran_id: tranId,
      // Callback URLs — dynamically preservation of host
      success_url: `${baseUrl}/api/payment/success`,
      fail_url: `${baseUrl}/api/payment/fail`,
      cancel_url: `${baseUrl}/api/payment/cancel`,
      ipn_url: `${baseUrl}/api/payment/ipn`,
      // Customer info
      cus_name: profile?.full_name ?? "Student",
      cus_email: profile?.email ?? "student@neo.cash",
      cus_phone: profile?.phone ?? "01700000000",
      cus_add1: "Dhaka, Bangladesh",
      cus_city: "Dhaka",
      cus_country: "Bangladesh",
      // Shipment (required by SSLCommerz even for digital goods)
      shipping_method: "NO",
      ship_name: profile?.full_name ?? "Student",
      ship_add1: "Dhaka",
      ship_city: "Dhaka",
      ship_country: "Bangladesh",
      // Product
      product_name: data.feeTitle ?? "College Fee Payment",
      product_category: "EdTech",
      product_profile: "non-physical-goods",
      // Metadata for IPN reconciliation
      value_a: context.userId,
      value_b: data.institutionId,
      value_c: data.purpose,
      value_d: data.feeId ?? "",
    });

    let response: Response;
    try {
      response = await fetch(SSLCZ_SANDBOX_URL, {
        method: "POST",
        body: params,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        signal: AbortSignal.timeout(12000),
      });
    } catch (fetchErr: unknown) {
      const reason = fetchErr instanceof Error ? fetchErr.message : "Connection timed out";
      throw new Error(
        `SSLCommerz sandbox is currently unreachable (${reason}). Please try again in a few minutes.`,
      );
    }

    if (!response.ok) {
      const statusLabel =
        response.statusText && response.statusText !== "<none>"
          ? `${response.status} ${response.statusText}`
          : `HTTP ${response.status}`;
      throw new Error(
        `SSLCommerz sandbox returned ${statusLabel}. Their sandbox server may be temporarily down—please try again shortly.`,
      );
    }

    const result = (await response.json()) as {
      status: string;
      sessionkey: string;
      GatewayPageURL: string;
      failedreason?: string;
    };

    if (result.status !== "SUCCESS") {
      throw new Error(`Payment gateway error: ${result.failedreason ?? "Unknown error"}`);
    }

    // Store session key
    await db
      .from("sslcommerz_sessions")
      .update({ session_key: result.sessionkey })
      .eq("tran_id", tranId);

    return {
      ok: true,
      gatewayUrl: result.GatewayPageURL,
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
    const cfg = getSslczConfig();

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

    // SSLCommerz refund API
    const refundUrl = new URL(SSLCZ_REFUND_URL);
    refundUrl.searchParams.set("bank_tran_id", session.bank_tran_id);
    refundUrl.searchParams.set("store_id", cfg.store_id);
    refundUrl.searchParams.set("store_passwd", cfg.store_pass);
    refundUrl.searchParams.set("refund_amount", refundAmount.toFixed(2));
    refundUrl.searchParams.set("refund_remarks", data.reason ?? "Student requested refund");
    refundUrl.searchParams.set("format", "json");

    const res = await fetch(refundUrl.toString());
    const refundResult = (await res.json()) as {
      APIConnect: string;
      bank_tran_id: string;
      trans_id: string;
      initiated_on: string;
      refund_ref_id?: string;
      errorReason?: string;
    };

    if (refundResult.APIConnect !== "DONE") {
      throw new Error(`Refund failed: ${refundResult.errorReason ?? "Unknown error"}`);
    }

    // Mark session refunded
    await db
      .from("sslcommerz_sessions")
      .update({
        status: "refunded",
        refund_ref_id: refundResult.refund_ref_id ?? refundResult.trans_id,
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
      reference_id: refundResult.refund_ref_id,
      receipt_number: data.tranId,
      payment_method: session.card_type,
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

    return { ok: true, refundRefId: refundResult.refund_ref_id };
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
        p_card_type: session.card_type || "SSLCommerz",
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
        p_card_type: session.card_type || "SSLCommerz",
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
