import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { v4 as uuidv4 } from "uuid";
import { handleIPNValidation } from "../src/lib/sslcommerz-ipn.server";

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "http://127.0.0.1:54321";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const isConfigured = !!SUPABASE_SERVICE_ROLE_KEY;

// Ensure process.env is available for the module under test
if (isConfigured) {
  process.env.VITE_SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = SUPABASE_SERVICE_ROLE_KEY;
}

describe.skipIf(!isConfigured)("Phase 7: SSLCommerz IPN & Settlements", () => {
  let adminClient: ReturnType<typeof createClient>;
  let testUserId: string;
  let testUserId2: string;
  let testInstitutionId: string;
  let testFeeId: string;

  beforeAll(async () => {
    adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY!);
    testUserId = uuidv4();
    testUserId2 = uuidv4();
    testInstitutionId = "test-inst-" + uuidv4().slice(0, 8);
    testFeeId = uuidv4();

    // Create test institution
    await adminClient.from("institutions").insert({
      id: testInstitutionId,
      name: "Test Payment Inst",
      domain: "payment.test.edu",
    });

    // Create dummy user
    await adminClient.auth.admin.createUser({
      id: testUserId,
      email: `testpayment-${Date.now()}@example.com`,
      email_confirm: true,
      user_metadata: { role: "student" },
    });

    // Create profile 1
    await adminClient.from("profiles").insert({
      id: testUserId,
      full_name: "Payment Tester",
      role: "student",
      institution_id: testInstitutionId,
    });

    // Create dummy user 2
    await adminClient.auth.admin.createUser({
      id: testUserId2,
      email: `testpayment2-${Date.now()}@example.com`,
      email_confirm: true,
      user_metadata: { role: "student" },
    });

    // Create profile 2
    await adminClient.from("profiles").insert({
      id: testUserId2,
      full_name: "Payment Tester 2",
      role: "student",
      institution_id: testInstitutionId,
    });

    // Create wallet explicitly
    await adminClient.from("wallets").insert({
      user_id: testUserId,
      institution_id: testInstitutionId,
      wallet_balance: 0,
      available_balance: 0,
    });

    // Create test fee
    await adminClient.from("fees").insert({
      id: testFeeId,
      user_id: testUserId,
      institution_id: testInstitutionId,
      title: "Test Fee IPN",
      amount: 1500,
      due_date: new Date(Date.now() + 86400000).toISOString(),
      status: "due",
    });
  });

  afterAll(async () => {
    if (adminClient && testUserId) {
      await adminClient.from("notifications").delete().eq("user_id", testUserId);
      await adminClient.from("transactions").delete().eq("user_id", testUserId);
      await adminClient.from("sslcommerz_sessions").delete().eq("user_id", testUserId);
      await adminClient.from("wallets").delete().eq("user_id", testUserId);
      await adminClient.from("fees").delete().eq("id", testFeeId);
      await adminClient.from("profiles").delete().in("id", [testUserId, testUserId2]);
      await adminClient.from("institutions").delete().eq("id", testInstitutionId);
      await adminClient.auth.admin.deleteUser(testUserId);
      await adminClient.auth.admin.deleteUser(testUserId2);
    }
    vi.restoreAllMocks();
  });

  describe("Wallet RPC Idempotency and Validation", () => {
    it("should securely top-up wallet and log transaction, and ignore duplicate calls", async () => {
      const tranId = "TXN_TOPUP_" + Date.now();

      const { error: sessionErr } = await adminClient.from("sslcommerz_sessions").insert({
        tran_id: tranId,
        user_id: testUserId,
        institution_id: testInstitutionId,
        purpose: "wallet_topup",
        amount: 500,
      });
      expect(sessionErr).toBeNull();

      // Trigger RPC 1
      const { data: txnId1, error: rpcErr1 } = await adminClient.rpc(
        "credit_wallet_after_payment",
        {
          p_user_id: testUserId,
          p_institution_id: testInstitutionId,
          p_amount: 500,
          p_tran_id: tranId,
          p_val_id: "VAL_" + Date.now(),
          p_card_type: "VISA",
        },
      );

      expect(rpcErr1).toBeNull();
      expect(txnId1).toBeDefined();

      // Verify wallet balance
      const { data: wallet1 } = await adminClient
        .from("wallets")
        .select("available_balance")
        .eq("user_id", testUserId)
        .single();
      expect(wallet1.available_balance).toBe(500);

      // Trigger RPC 2 (duplicate)
      const { data: txnId2, error: rpcErr2 } = await adminClient.rpc(
        "credit_wallet_after_payment",
        {
          p_user_id: testUserId,
          p_institution_id: testInstitutionId,
          p_amount: 500,
          p_tran_id: tranId,
          p_val_id: "VAL_" + Date.now(),
          p_card_type: "VISA",
        },
      );

      // Should return the exact same transaction ID and no error!
      expect(rpcErr2).toBeNull();
      expect(txnId2).toBe(txnId1);

      const { data: wallet2 } = await adminClient
        .from("wallets")
        .select("available_balance")
        .eq("user_id", testUserId)
        .single();
      expect(wallet2.available_balance).toBe(500); // Balance should NOT double
    });

    it("should handle concurrent duplicate settlements without double-crediting the wallet", async () => {
      const tranId = "TXN_CONCUR_" + Date.now();

      // Fire two RPCs concurrently
      const req1 = adminClient.rpc("credit_wallet_after_payment", {
        p_user_id: testUserId,
        p_institution_id: testInstitutionId,
        p_amount: 300,
        p_tran_id: tranId,
        p_val_id: "VAL_1_" + Date.now(),
        p_card_type: "VISA",
      });
      const req2 = adminClient.rpc("credit_wallet_after_payment", {
        p_user_id: testUserId,
        p_institution_id: testInstitutionId,
        p_amount: 300,
        p_tran_id: tranId,
        p_val_id: "VAL_2_" + Date.now(),
        p_card_type: "VISA",
      });

      await Promise.all([req1, req2]);

      const { data: wallet } = await adminClient
        .from("wallets")
        .select("available_balance")
        .eq("user_id", testUserId)
        .single();

      // Prior balance was 500. This concurrent topup of 300 should exactly equal 800.
      expect(wallet.available_balance).toBe(800);
    });

    it("should reject invalid/negative amounts", async () => {
      const tranId = "TXN_NEG_" + Date.now();
      const { error: rpcErr } = await adminClient.rpc("credit_wallet_after_payment", {
        p_user_id: testUserId,
        p_institution_id: testInstitutionId,
        p_amount: -100,
        p_tran_id: tranId,
        p_val_id: "VAL_" + Date.now(),
        p_card_type: "VISA",
      });
      expect(rpcErr).not.toBeNull();
      expect(rpcErr!.message).toContain("Amount must be greater than zero.");
    });
  });

  describe("Fee Payment RPC Settlement", () => {
    it("should reject a fee belonging to another user or institution", async () => {
      const tranId = "TXN_FEE_WRONG_USER_" + Date.now();
      const { error: rpcErr } = await adminClient.rpc("pay_fee_from_gateway", {
        p_user_id: testUserId2, // WRONG USER
        p_fee_id: testFeeId,
        p_institution_id: testInstitutionId,
        p_amount: 1500,
        p_tran_id: tranId,
        p_val_id: "VAL_WRONG_" + Date.now(),
        p_card_type: "VISA",
      });
      expect(rpcErr).not.toBeNull();
      // The exact error message depends on the RPC exception for row not found / lock fail
      // but we assert it fails to settle.

      // Verify fee is unchanged
      const { data: fee } = await adminClient
        .from("fees")
        .select("status")
        .eq("id", testFeeId)
        .single();
      expect(fee.status).toBe("due");
    });

    it("should reject amount mismatches for fees", async () => {
      const { error: rpcErr } = await adminClient.rpc("pay_fee_from_gateway", {
        p_user_id: testUserId,
        p_fee_id: testFeeId,
        p_institution_id: testInstitutionId,
        p_amount: 1000, // fee is 1500
        p_tran_id: "TXN_FEE_FAIL_" + Date.now(),
        p_val_id: "VAL_FEE_FAIL_" + Date.now(),
        p_card_type: "VISA",
      });
      expect(rpcErr).not.toBeNull();
      expect(rpcErr!.message).toContain("Payment amount does not match fee amount");
    });

    it("should pay a fee, update its status, and return existing txnId for duplicates", async () => {
      const tranId = "TXN_FEE_" + Date.now();

      // Trigger RPC
      const { data: txnId1, error: rpcErr } = await adminClient.rpc("pay_fee_from_gateway", {
        p_user_id: testUserId,
        p_fee_id: testFeeId,
        p_institution_id: testInstitutionId,
        p_amount: 1500,
        p_tran_id: tranId,
        p_val_id: "VAL_FEE_" + Date.now(),
        p_card_type: "BKASH",
      });

      expect(rpcErr).toBeNull();
      expect(txnId1).toBeDefined();

      // Verify fee status
      const { data: fee } = await adminClient
        .from("fees")
        .select("status")
        .eq("id", testFeeId)
        .single();
      expect(fee.status).toBe("paid");

      // Verify receipt generated
      const { data: txn } = await adminClient
        .from("transactions")
        .select("*")
        .eq("id", txnId1)
        .single();
      expect(txn.receipt_number).toBeDefined();

      // Attempt duplicate fee payment (idempotency check)
      const { data: txnId2, error: rpcErr2 } = await adminClient.rpc("pay_fee_from_gateway", {
        p_user_id: testUserId,
        p_fee_id: testFeeId,
        p_institution_id: testInstitutionId,
        p_amount: 1500,
        p_tran_id: tranId,
        p_val_id: "VAL_FEE_" + Date.now(),
        p_card_type: "BKASH",
      });

      expect(rpcErr2).toBeNull();
      expect(txnId2).toBe(txnId1);
    });

    it("should reject paying an already paid fee with a different transaction ID", async () => {
      const { error: rpcErr } = await adminClient.rpc("pay_fee_from_gateway", {
        p_user_id: testUserId,
        p_fee_id: testFeeId,
        p_institution_id: testInstitutionId,
        p_amount: 1500,
        p_tran_id: "TXN_FEE_NEW_" + Date.now(),
        p_val_id: "VAL_FEE_NEW_" + Date.now(),
        p_card_type: "VISA",
      });
      expect(rpcErr).not.toBeNull();
      expect(rpcErr!.message).toContain("Fee is already paid.");
    });
  });
});
