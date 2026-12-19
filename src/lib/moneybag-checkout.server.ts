/**
 * Moneybag sandbox checkout and authoritative payment verification.
 * This module is server-only: the merchant API key never enters browser code.
 */

import type { PaymentPurpose } from "./sslcommerz.functions";

const MONEYBAG_API_BASE = "https://sandbox.api.moneybag.com.bd/api/v2";

type MoneybagCheckoutResponse = {
  success?: boolean;
  message?: string | null;
  data?: {
    checkout_url?: string;
    session_id?: string;
    expires_at?: string;
  } | null;
};

type MoneybagVerificationResponse = {
  success?: boolean;
  data?: {
    amount?: string | number;
    currency?: string;
    order_id?: string;
    payment_method?: string;
    payment_reference_id?: string;
    status?: string;
    transaction_id?: string;
    verified?: boolean;
  } | null;
};

type PaymentRequest = {
  purpose: PaymentPurpose;
  amount: number;
  institutionId: string;
  feeId?: string;
  feeTitle?: string;
  returnOrigin?: string;
};

function getApiKey() {
  const key = process.env["MONEYBAG_API_KEY"]?.trim();
  if (!key) throw new Error("Moneybag sandbox is not configured on the server.");
  return key;
}

function getReturnOrigin(requestedOrigin?: string) {
  const publicOrigin = process.env["PUBLIC_APP_URL"] ?? "http://localhost:3000";
  let result: URL;
  try {
    result = new URL(publicOrigin);
  } catch {
    throw new Error("Payment return URL is not configured correctly.");
  }

  if (!requestedOrigin) return result.origin;

  try {
    const requested = new URL(requestedOrigin);
    const isLocalDevelopmentOrigin =
      process.env["NODE_ENV"] !== "production" &&
      requested.protocol === "http:" &&
      (requested.hostname === "localhost" || requested.hostname === "127.0.0.1");
    if (requested.origin === result.origin || isLocalDevelopmentOrigin) return requested.origin;
  } catch {
    // Ignore an invalid client-provided origin and use the configured application origin.
  }

  return result.origin;
}

function makeOrderId(purpose: PaymentPurpose) {
  const kind = purpose === "wallet_topup" ? "WLT" : "FEE";
  return `MB_${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

function safeCheckoutUrl(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".moneybag.com.bd")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Create a checkout after validating the owner and the payable amount on the server. */
export async function createMoneybagCheckout(userId: string, request: PaymentRequest) {
  const amount = Number(request.amount);
  if (!Number.isFinite(amount) || amount < 10 || amount > 1_000_000) {
    throw new Error("Moneybag checkout amounts must be between ৳10 and ৳1,000,000.");
  }
  if (request.purpose === "wallet_topup" && amount > 50_000) {
    throw new Error("Wallet top-ups are limited to ৳50,000 per checkout.");
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("full_name, email, phone, institution_id")
    .eq("id", userId)
    .maybeSingle();

  if (profileError || !profile) throw new Error("Could not load your payment profile.");
  if (profile.institution_id !== request.institutionId) {
    throw new Error("You can only pay fees for your own institution.");
  }

  let description =
    request.purpose === "wallet_topup" ? "Neo Cash wallet top-up" : "College fee payment";
  let feeId: string | null = null;
  if (request.purpose === "fee_payment") {
    if (!request.feeId) throw new Error("Select a fee before starting checkout.");
    const { data: fee, error: feeError } = await db
      .from("fees")
      .select("id, title, amount, approved_partial_amt, status")
      .eq("id", request.feeId)
      .eq("user_id", userId)
      .eq("institution_id", request.institutionId)
      .maybeSingle();

    if (feeError || !fee) throw new Error("Fee not found or access denied.");
    if (["paid", "approved", "pending_partial"].includes(String(fee.status))) {
      throw new Error("This fee is not currently payable.");
    }

    const payableAmount = Number(fee.approved_partial_amt ?? fee.amount);
    if (!Number.isFinite(payableAmount) || Math.abs(payableAmount - amount) > 0.01) {
      throw new Error("The fee amount changed. Refresh the page and try again.");
    }
    description = String(fee.title || description).slice(0, 255);
    feeId = fee.id;
  }

  const orderId = makeOrderId(request.purpose);
  const { error: insertError } = await db.from("sslcommerz_sessions").insert({
    tran_id: orderId,
    user_id: userId,
    institution_id: request.institutionId,
    purpose: request.purpose,
    fee_id: feeId,
    amount: amount.toFixed(2),
    currency: "BDT",
    status: "initiated",
    ipn_raw: { provider: "moneybag" },
  });
  if (insertError) throw new Error("Could not create a payment session. Please retry.");

  const returnOrigin = getReturnOrigin(request.returnOrigin);
  const apiKey = getApiKey();
  const callbackUrl = (path: string, origin = returnOrigin) => {
    const url = new URL(path, origin);
    url.searchParams.set("tran_id", orderId);
    return url.toString();
  };
  const email =
    typeof profile.email === "string" && profile.email.includes("@")
      ? profile.email.slice(0, 100)
      : "student@neo.cash";
  const customerName = String(profile.full_name || "Neo Cash Student").slice(0, 255);
  const phone = String(profile.phone || "+8801700000000").slice(0, 32);

  let response: Response;
  try {
    response = await fetch(`${MONEYBAG_API_BASE}/payments/checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Merchant-API-Key": apiKey,
        Accept: "application/json",
      },
      body: JSON.stringify({
        order_id: orderId,
        order_amount: amount.toFixed(2),
        currency: "BDT",
        order_description: description,
        checkout_source: "WEBSITE_CHECKOUT",
        success_url: callbackUrl("/api/payment/success"),
        // Provider callbacks need a publicly reachable server even when checkout starts on localhost.
        ipn_url: callbackUrl("/api/payment/ipn", getReturnOrigin()),
        cancel_url: callbackUrl("/api/payment/cancel"),
        fail_url: callbackUrl("/api/payment/fail"),
        customer: {
          name: customerName,
          email,
          phone,
          address: "Dhaka",
          city: "Dhaka",
          postcode: "1205",
          country: "Bangladesh",
        },
      }),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    return {
      ok: false as const,
      error: "Moneybag sandbox is unavailable. Please try again shortly.",
    };
  }

  if (!response.ok) {
    console.error(`[Moneybag] Checkout creation failed with HTTP ${response.status}.`);
    return { ok: false as const, error: "Moneybag could not start checkout. Please try again." };
  }

  let result: MoneybagCheckoutResponse;
  try {
    result = (await response.json()) as MoneybagCheckoutResponse;
  } catch {
    return { ok: false as const, error: "Moneybag returned an unreadable checkout response." };
  }

  const checkoutUrl = safeCheckoutUrl(result.data?.checkout_url);
  const sessionId = result.data?.session_id;
  if (result.success !== true || !checkoutUrl || !sessionId) {
    console.error("[Moneybag] Checkout response did not include a valid session.");
    return { ok: false as const, error: "Moneybag returned an invalid checkout session." };
  }

  const { data: updatedRows, error: updateError } = await db
    .from("sslcommerz_sessions")
    .update({ session_key: sessionId })
    .eq("tran_id", orderId)
    .eq("status", "initiated")
    .select("tran_id");
  if (updateError || !updatedRows?.length) {
    throw new Error("Could not save the checkout session. Please contact support.");
  }

  return { ok: true as const, gatewayUrl: checkoutUrl, tranId: orderId };
}

/** Check whether an initiated Moneybag session was already settled (e.g. via IPN). */
export async function checkMoneybagSessionSettled(
  orderId: string,
  expectedUserId?: string,
): Promise<{ settled: boolean; error?: string }> {
  if (!/^MB_(?:FEE|WLT)_[A-Za-z0-9_]{8,28}$/.test(orderId)) {
    return { settled: false, error: "Missing or invalid payment order reference." };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  let query = db.from("sslcommerz_sessions").select("status, ipn_raw").eq("tran_id", orderId);
  if (expectedUserId) query = query.eq("user_id", expectedUserId);
  const { data: session, error } = await query.maybeSingle();
  if (error || !session) return { settled: false, error: "Payment session not found." };
  if (session.ipn_raw?.provider !== "moneybag") {
    return { settled: false, error: "Payment provider does not match this session." };
  }
  if (session.status === "validated") return { settled: true };
  return {
    settled: false,
    error: "Moneybag did not return a transaction ID and IPN has not confirmed it yet.",
  };
}

/** Verify with Moneybag, validate against the stored order, and fulfill through idempotent RPCs. */
export async function handleMoneybagValidation(
  orderId: string,
  transactionId: string,
  expectedUserId?: string,
): Promise<{ settled: boolean; error?: string }> {
  if (
    !/^MB_(?:FEE|WLT)_[A-Za-z0-9_]{8,28}$/.test(orderId) ||
    !transactionId ||
    transactionId.length > 200
  ) {
    return { settled: false, error: "Missing or invalid payment reference." };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  let query = db.from("sslcommerz_sessions").select("*").eq("tran_id", orderId);
  if (expectedUserId) query = query.eq("user_id", expectedUserId);
  const { data: session, error: sessionError } = await query.maybeSingle();
  if (sessionError || !session) return { settled: false, error: "Payment session not found." };
  if (session.ipn_raw?.provider !== "moneybag") {
    return { settled: false, error: "Payment provider does not match this session." };
  }
  if (session.status === "validated") return { settled: true };
  if (["refunded", "cancelled"].includes(String(session.status))) {
    return { settled: false, error: "Payment session is no longer payable." };
  }

  let response: Response;
  try {
    response = await fetch(
      `${MONEYBAG_API_BASE}/payments/verify/${encodeURIComponent(transactionId)}`,
      {
        headers: { "X-Merchant-API-Key": getApiKey(), Accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
      },
    );
  } catch {
    return { settled: false, error: "Moneybag verification is temporarily unavailable." };
  }
  if (!response.ok) return { settled: false, error: "Moneybag could not verify this payment yet." };

  let result: MoneybagVerificationResponse;
  try {
    result = (await response.json()) as MoneybagVerificationResponse;
  } catch {
    return { settled: false, error: "Moneybag returned an unreadable verification response." };
  }
  const verified = result.data;
  if (!result.success || !verified) {
    return { settled: false, error: "Moneybag has not confirmed this payment." };
  }

  const status = String(verified.status ?? "")
    .trim()
    .toUpperCase();
  const successfulTerminalStatus = ["SUCCESS", "COMPLETED", "PAID"].includes(status);
  const paidAmount = Number(verified.amount);
  const orderMatch = verified.order_id === orderId;
  const txnMatch = verified.transaction_id === transactionId;
  const currencyMatch = String(verified.currency ?? "").toUpperCase() === "BDT";
  const amountMatch = Number.isFinite(paidAmount) && Math.abs(paidAmount - Number(session.amount)) <= 0.01;
  if (
    verified.verified !== true ||
    !successfulTerminalStatus ||
    !orderMatch ||
    !txnMatch ||
    !currencyMatch ||
    !amountMatch
  ) {
    console.warn("[Moneybag] Verification mismatch", {
      status,
      verified: verified.verified === true,
      orderMatch,
      txnMatch,
      currencyMatch,
      amountMatch,
    });
    return { settled: false, error: "Moneybag payment details do not match this order." };
  }

  const providerReference = verified.payment_reference_id || transactionId;
  const paymentMethod = String(verified.payment_method || "Moneybag").slice(0, 80);
  let transactionRecordId: string | null = null;
  let settlementError: { code?: string; message?: string } | null = null;

  if (session.purpose === "fee_payment" && session.fee_id) {
    const { data, error } = await db.rpc("pay_fee_from_gateway", {
      p_user_id: session.user_id,
      p_fee_id: session.fee_id,
      p_institution_id: session.institution_id,
      p_amount: Number(session.amount),
      p_tran_id: orderId,
      p_val_id: providerReference,
      p_card_type: paymentMethod,
    });
    transactionRecordId = data;
    settlementError = error;
  } else if (session.purpose === "wallet_topup") {
    const { data, error } = await db.rpc("credit_wallet_after_payment", {
      p_user_id: session.user_id,
      p_institution_id: session.institution_id,
      p_amount: Number(session.amount),
      p_tran_id: orderId,
      p_val_id: providerReference,
      p_card_type: paymentMethod,
    });
    transactionRecordId = data;
    settlementError = error;
  } else {
    return { settled: false, error: "Invalid payment purpose." };
  }

  if (settlementError || !transactionRecordId) {
    console.error(
      "[Moneybag] Verified payment could not be fulfilled by the database:",
      settlementError?.code ?? "unknown",
      settlementError?.message ?? "",
    );
    return { settled: false, error: "Failed to record the verified payment." };
  }

  const verifiedAt = new Date().toISOString();
  const { data: updatedSessions, error: updateError } = await db
    .from("sslcommerz_sessions")
    .update({
      status: "validated",
      val_id: providerReference,
      card_type: paymentMethod,
      store_amount: paidAmount,
      ipn_received_at: verifiedAt,
      ipn_raw: {
        provider: "moneybag",
        status,
        transaction_id: transactionId,
      },
      transaction_id: transactionRecordId,
    })
    .eq("tran_id", orderId)
    .eq("status", "initiated")
    .select("tran_id");

  if (updateError) {
    console.error("[Moneybag] Could not mark the verified payment session as settled.");
    return { settled: false, error: "Payment was recorded but its status could not be refreshed." };
  }

  if (updatedSessions?.length) {
    const { error: notificationError } = await db.from("notifications").insert({
      user_id: session.user_id,
      title:
        session.purpose === "fee_payment" ? "Fee Payment Confirmed" : "Wallet Top-up Confirmed",
      body: `Your payment of ৳${Number(session.amount).toLocaleString()} was verified by Moneybag.`,
      type: "payment",
      is_read: false,
      entity_type: "transaction",
      entity_id: transactionRecordId,
    });
    if (notificationError) console.error("[Moneybag] Payment notification could not be saved.");
  }

  return { settled: true };
}
