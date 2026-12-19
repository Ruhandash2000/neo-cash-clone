import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveFeePaymentOptions } from "../src/lib/wallet-fee-payment";

describe("resolveFeePaymentOptions", () => {
  it("allows full payment from wallet when balance is sufficient", () => {
    const res = resolveFeePaymentOptions(
      { amount: 5000, status: "due" },
      "full",
      9299,
    );
    expect(res.isPartialAllowed).toBe(false);
    expect(res.payAmount).toBe(5000);
    expect(res.remainingAfterPay).toBe(0);
    expect(res.canPayFromWallet).toBe(true);
  });

  it("blocks wallet payment when balance is insufficient", () => {
    const res = resolveFeePaymentOptions(
      { amount: 15000, status: "due" },
      "full",
      9299,
    );
    expect(res.payAmount).toBe(15000);
    expect(res.canPayFromWallet).toBe(false);
  });

  it("supports approved partial installment using snake_case Supabase fields", () => {
    const res = resolveFeePaymentOptions(
      { amount: 12000, status: "partial_approved", partial_allowed: true, approved_partial_amt: 4000 },
      "partial",
      5000,
    );
    expect(res.isPartialAllowed).toBe(true);
    expect(res.approvedPartialAmount).toBe(4000);
    expect(res.payAmount).toBe(4000);
    expect(res.remainingAfterPay).toBe(8000);
    expect(res.canPayFromWallet).toBe(true);
  });

  it("supports full payment choice even when partial is approved (camelCase)", () => {
    const res = resolveFeePaymentOptions(
      { amount: 12000, status: "partial_approved", partialAllowed: true, approvedPartialAmount: 4000 },
      "full",
      15000,
    );
    expect(res.isPartialAllowed).toBe(true);
    expect(res.payAmount).toBe(12000);
    expect(res.remainingAfterPay).toBe(0);
    expect(res.canPayFromWallet).toBe(true);
  });
});

describe("Phase 46 pay_fee_from_wallet SQL migration", () => {
  const sql = readFileSync(
    resolve("supabase/migrations/20261219040000_phase46_pay_fee_from_wallet.sql"),
    "utf8",
  );

  it("uses available_balance with FOR UPDATE row locking and completed transaction status", () => {
    expect(sql).toContain("available_balance");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("'completed'");
    expect(sql).toContain("INSERT INTO public.receipts");
    expect(sql).toContain("p_amount <> v_fee.approved_partial_amt AND p_amount <> v_fee.amount");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.pay_fee_from_wallet(uuid, numeric) TO authenticated;");
  });
});
