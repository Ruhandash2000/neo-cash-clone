/**
 * Neo Cash AI — Fee Payment Modal (Phase 46)
 *
 * Lets a student pay a specific fee (full or admin/AI-approved partial):
 *   1. Directly from Neo Wallet (Available Balance) — instant & free
 *   2. Via Online Gateway (Moneybag / SSLCommerz) — bKash, Nagad, Rocket, Cards
 */

import { useState, useEffect } from "react";
import {
  Receipt,
  X,
  ChevronRight,
  ShieldCheck,
  Loader2,
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Wallet,
  CreditCard,
  PlusCircle,
} from "lucide-react";
import { initiateMoneybagPayment } from "@/lib/moneybag.functions";
import { useNeoStore } from "@/lib/neo-cash-store";
import { useMyWallet, usePayFeeFromWallet } from "@/hooks/use-neo-data";
import { resolveFeePaymentOptions } from "@/lib/wallet-fee-payment";

interface Fee {
  id: string;
  title: string;
  amount: number;
  due_date?: string;
  dueDate?: string;
  partial_allowed?: boolean;
  partialAllowed?: boolean;
  approved_partial_amt?: number | null;
  approvedPartialAmount?: number | null;
  status: string;
  category?: string;
}

interface Props {
  fee: Fee;
  institutionId: string;
  availableBalance?: number;
  onTopUpRequested?: () => void;
  onClose: () => void;
}

interface WalletSuccessReceipt {
  receiptNumber: string;
  amountPaid: number;
  remainingBalance: number;
  remainingFee: number;
  isPartial: boolean;
}

export function FeePaymentModal({
  fee,
  institutionId,
  availableBalance,
  onTopUpRequested,
  onClose,
}: Props) {
  const [store, actions] = useNeoStore();
  const isDemoUser = store.currentSessionUser?.isDemoUser;
  const { data: walletRow } = useMyWallet();
  const { mutateAsync: payFromWalletAsync, isPending: isPayingWallet } = usePayFeeFromWallet();

  const resolvedWalletBalance =
    availableBalance !== undefined
      ? availableBalance
      : isDemoUser
        ? (store.balances.availableBalance ?? 0)
        : (walletRow?.available_balance ?? store.balances.availableBalance ?? 0);

  const initialOpts = resolveFeePaymentOptions(fee, "partial", resolvedWalletBalance);
  const [payMode, setPayMode] = useState<"full" | "partial">(
    initialOpts.isPartialAllowed ? "partial" : "full",
  );

  const opts = resolveFeePaymentOptions(fee, payMode, resolvedWalletBalance);
  const [payMethod, setPayMethod] = useState<"wallet" | "gateway">(
    opts.canPayFromWallet ? "wallet" : "gateway",
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [successReceipt, setSuccessReceipt] = useState<WalletSuccessReceipt | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const rawDueDate = fee.due_date || fee.dueDate;
  const isOverdue = rawDueDate ? new Date(rawDueDate) < new Date() : false;
  const daysLeft = rawDueDate
    ? Math.ceil((new Date(rawDueDate).getTime() - Date.now()) / 86_400_000)
    : null;

  const amountFmt = (n: number) => `৳${Number(n || 0).toLocaleString("en-BD")}`;
  const isBusy = busy || isPayingWallet;

  const handlePay = async () => {
    setBusy(true);
    setError("");

    if (payMethod === "wallet") {
      if (!opts.canPayFromWallet) {
        setBusy(false);
        setError("Insufficient available balance. Please top up your wallet or use Moneybag.");
        return;
      }

      if (isDemoUser) {
        const res = actions.payFee(fee.id, "Available Balance", opts.payAmount);
        setBusy(false);
        if (res.ok && res.transaction) {
          setSuccessReceipt({
            receiptNumber: res.transaction.receiptNumber,
            amountPaid: opts.payAmount,
            remainingBalance: Math.max(0, resolvedWalletBalance - opts.payAmount),
            remainingFee: opts.remainingAfterPay,
            isPartial: payMode === "partial" && opts.isPartialAllowed,
          });
        } else {
          setError(res.error || "Wallet payment failed.");
        }
        return;
      }

      try {
        const res = await payFromWalletAsync({ feeId: fee.id, amount: opts.payAmount });
        setBusy(false);
        setSuccessReceipt({
          receiptNumber: res.receipt_number,
          amountPaid: opts.payAmount,
          remainingBalance:
            res.new_available_balance ?? Math.max(0, resolvedWalletBalance - opts.payAmount),
          remainingFee: res.remaining_fee_amount ?? opts.remainingAfterPay,
          isPartial: Boolean(res.is_partial),
        });
      } catch (err) {
        setBusy(false);
        setError(err instanceof Error ? err.message : "Wallet payment failed. Please try again.");
      }
      return;
    }

    // Online gateway (Moneybag)
    try {
      const result = await initiateMoneybagPayment({
        data: {
          purpose: "fee_payment",
          amount: opts.payAmount,
          institutionId,
          feeId: fee.id,
          feeTitle: fee.title,
          returnOrigin: typeof window !== "undefined" ? window.location.origin : undefined,
        },
      });
      window.location.href = result.gatewayUrl;
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : "Gateway connection failed. Please try again.");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pay fee"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        background: "rgba(33, 23, 16, 0.72)",
        backdropFilter: "blur(6px)",
        display: "grid",
        placeItems: "center",
        padding: "16px",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: "var(--ms-surface, #FFFFFF)",
          color: "var(--ms-text-main, #241A14)",
          borderRadius: "20px",
          width: "100%",
          maxWidth: "468px",
          boxShadow: "0 24px 70px rgba(0, 0, 0, 0.28)",
          border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
          maxHeight: "90dvh",
          overflowY: "auto",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "20px 22px 16px",
            borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
            position: "sticky",
            top: 0,
            background: "var(--ms-surface, #FFFFFF)",
            zIndex: 1,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "12px",
                background: "rgba(211, 84, 0, 0.1)",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              <Receipt size={19} style={{ color: "var(--theme-color-900)" }} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: "1.02rem",
                  fontWeight: 800,
                  color: "var(--ms-text-main, #241A14)",
                }}
              >
                {successReceipt ? "Payment Complete" : "Pay Fee"}
              </h2>
              <p
                style={{
                  margin: 0,
                  fontSize: "0.78rem",
                  color: "var(--ms-text-muted, #8C7A6A)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  maxWidth: "280px",
                  textTransform: "capitalize",
                }}
              >
                {fee.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              color: "var(--ms-text-muted, #8C7A6A)",
              cursor: "pointer",
              width: "36px",
              height: "36px",
              display: "grid",
              placeItems: "center",
              borderRadius: "8px",
            }}
            aria-label="Close modal"
          >
            <X size={19} />
          </button>
        </div>

        {/* Success Confirmation View */}
        {successReceipt ? (
          <div style={{ padding: "26px 24px 24px", textAlign: "center" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                background: "rgba(4, 120, 87, 0.12)",
                color: "#047857",
                display: "grid",
                placeItems: "center",
                margin: "0 auto 14px",
              }}
            >
              <CheckCircle2 size={30} />
            </div>
            <h3
              style={{
                margin: "0 0 6px",
                fontSize: "1.18rem",
                fontWeight: 800,
                color: "var(--ms-text-main, #241A14)",
              }}
            >
              {successReceipt.isPartial ? "Partial Payment Successful" : "Fee Paid Successfully"}
            </h3>
            <p
              style={{
                margin: "0 0 18px",
                fontSize: "0.84rem",
                color: "var(--ms-text-muted, #66564A)",
              }}
            >
              Deducted directly from your Neo Wallet available balance.
            </p>

            <div
              style={{
                background: "var(--theme-color-50, #FDF9F3)",
                border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
                borderRadius: "14px",
                padding: "14px 16px",
                textAlign: "left",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                marginBottom: "20px",
                fontSize: "0.84rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                <span style={{ color: "var(--ms-text-muted, #66564A)" }}>Receipt Number</span>
                <strong style={{ color: "var(--theme-color-900)" }}>
                  {successReceipt.receiptNumber}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                <span style={{ color: "var(--ms-text-muted, #66564A)" }}>Amount Paid</span>
                <strong style={{ color: "#047857", fontVariantNumeric: "tabular-nums" }}>
                  {amountFmt(successReceipt.amountPaid)}
                </strong>
              </div>
              {successReceipt.isPartial && successReceipt.remainingFee > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                  <span style={{ color: "var(--ms-text-muted, #66564A)" }}>Remaining Fee</span>
                  <strong style={{ color: "#D97706", fontVariantNumeric: "tabular-nums" }}>
                    {amountFmt(successReceipt.remainingFee)}
                  </strong>
                </div>
              )}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "8px",
                  borderTop: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
                  paddingTop: "8px",
                }}
              >
                <span style={{ color: "var(--ms-text-muted, #66564A)" }}>
                  New Wallet Balance
                </span>
                <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                  {amountFmt(successReceipt.remainingBalance)}
                </strong>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              style={{
                width: "100%",
                padding: "12px",
                background: "var(--theme-color-900)",
                color: "#FFFFFF",
                border: "none",
                borderRadius: "12px",
                fontSize: "0.92rem",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              Done
            </button>
          </div>
        ) : (
          <div style={{ padding: "20px 22px 22px" }}>
            {/* Fee details card */}
            <div
              style={{
                background: "var(--theme-color-50, #FDF9F3)",
                border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                borderRadius: "14px",
                padding: "16px 18px",
                marginBottom: "18px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "8px",
                }}
              >
                <span
                  style={{
                    fontSize: "0.78rem",
                    color: "var(--ms-text-muted, #66564A)",
                    fontWeight: 600,
                    textTransform: "capitalize",
                  }}
                >
                  {fee.category ?? "Fee"}
                </span>
                <span
                  style={{
                    padding: "2px 9px",
                    borderRadius: "999px",
                    fontWeight: 700,
                    fontSize: "0.68rem",
                    background:
                      fee.status === "overdue"
                        ? "rgba(185, 28, 28, 0.1)"
                        : "rgba(234, 179, 8, 0.15)",
                    color: fee.status === "overdue" ? "#B91C1C" : "#92400E",
                    border: `1px solid ${
                      fee.status === "overdue"
                        ? "rgba(185, 28, 28, 0.25)"
                        : "rgba(234, 179, 8, 0.3)"
                    }`,
                  }}
                >
                  {fee.status.replace(/_/g, " ").toUpperCase()}
                </span>
              </div>

              <div
                style={{
                  fontSize: "1.9rem",
                  fontWeight: 800,
                  color: "var(--ms-text-main, #241A14)",
                  fontVariantNumeric: "tabular-nums",
                  marginBottom: rawDueDate ? "10px" : 0,
                }}
              >
                {amountFmt(opts.fullAmount)}
              </div>

              {rawDueDate && (
                <div
                  style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.78rem" }}
                >
                  <CalendarDays size={13} style={{ color: isOverdue ? "#B91C1C" : "#8C7A6A" }} />
                  <span
                    style={{
                      color: isOverdue ? "#B91C1C" : "var(--ms-text-muted, #66564A)",
                    }}
                  >
                    Due:{" "}
                    {new Date(rawDueDate).toLocaleDateString("en-BD", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                    {daysLeft !== null && !isOverdue && daysLeft <= 7 && (
                      <strong style={{ color: "#D97706", marginLeft: "6px" }}>
                        {daysLeft === 0 ? "Due today" : `${daysLeft}d left`}
                      </strong>
                    )}
                    {isOverdue && (
                      <strong style={{ marginLeft: "6px", color: "#B91C1C" }}>OVERDUE</strong>
                    )}
                  </span>
                </div>
              )}
            </div>

            {/* Partial vs Full Toggle */}
            {opts.isPartialAllowed && opts.approvedPartialAmount !== null && (
              <>
                <p
                  style={{
                    margin: "0 0 8px",
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    color: "var(--ms-text-muted, #66564A)",
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  Payment Option
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "10px",
                    marginBottom: "18px",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setPayMode("partial")}
                    style={{
                      padding: "12px",
                      borderRadius: "12px",
                      cursor: "pointer",
                      border:
                        payMode === "partial"
                          ? "2px solid var(--theme-color-900)"
                          : "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                      background:
                        payMode === "partial"
                          ? "rgba(211, 84, 0, 0.06)"
                          : "var(--theme-color-50, #FDF9F3)",
                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "5px",
                        marginBottom: "3px",
                      }}
                    >
                      <Clock size={13} style={{ color: "var(--theme-color-900)" }} />
                      <span
                        style={{
                          fontSize: "0.76rem",
                          fontWeight: 700,
                          color: "var(--theme-color-900)",
                        }}
                      >
                        Partial
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: "1.05rem",
                        fontWeight: 800,
                        color: "var(--ms-text-main, #241A14)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {amountFmt(opts.approvedPartialAmount)}
                    </div>
                    <div style={{ fontSize: "0.69rem", color: "var(--ms-text-muted, #66564A)" }}>
                      Approved installment
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPayMode("full")}
                    style={{
                      padding: "12px",
                      borderRadius: "12px",
                      cursor: "pointer",
                      border:
                        payMode === "full"
                          ? "2px solid var(--theme-color-900)"
                          : "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                      background:
                        payMode === "full"
                          ? "rgba(211, 84, 0, 0.06)"
                          : "var(--theme-color-50, #FDF9F3)",
                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "5px",
                        marginBottom: "3px",
                      }}
                    >
                      <CheckCircle2 size={13} style={{ color: "#047857" }} />
                      <span style={{ fontSize: "0.76rem", fontWeight: 700, color: "#047857" }}>
                        Full Payment
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: "1.05rem",
                        fontWeight: 800,
                        color: "var(--ms-text-main, #241A14)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {amountFmt(opts.fullAmount)}
                    </div>
                    <div style={{ fontSize: "0.69rem", color: "var(--ms-text-muted, #66564A)" }}>
                      Clear full balance
                    </div>
                  </button>
                </div>
              </>
            )}

            {/* Payment Method Selector: Wallet vs Online Gateway */}
            <p
              style={{
                margin: "0 0 8px",
                fontSize: "0.78rem",
                fontWeight: 700,
                color: "var(--ms-text-muted, #66564A)",
                textTransform: "uppercase",
                letterSpacing: "0.04em",
              }}
            >
              Payment Method
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "9px", marginBottom: "16px" }}>
              {/* Option 1: Direct Wallet Balance */}
              <button
                type="button"
                onClick={() => {
                  setPayMethod("wallet");
                  setError("");
                }}
                style={{
                  width: "100%",
                  padding: "12px 14px",
                  borderRadius: "12px",
                  cursor: "pointer",
                  border:
                    payMethod === "wallet"
                      ? "2px solid var(--theme-color-900)"
                      : "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                  background:
                    payMethod === "wallet"
                      ? "rgba(211, 84, 0, 0.06)"
                      : "var(--ms-surface, #FFFFFF)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  textAlign: "left",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  <div
                    style={{
                      width: "36px",
                      height: "36px",
                      borderRadius: "10px",
                      background: opts.canPayFromWallet
                        ? "rgba(4, 120, 87, 0.12)"
                        : "rgba(217, 119, 6, 0.12)",
                      color: opts.canPayFromWallet ? "#047857" : "#B45309",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    <Wallet size={17} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "0.86rem",
                        fontWeight: 700,
                        color: "var(--ms-text-main, #241A14)",
                      }}
                    >
                      Neo Wallet (Available Balance)
                    </div>
                    <div
                      style={{
                        fontSize: "0.74rem",
                        color: "var(--ms-text-muted, #66564A)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      Balance: {amountFmt(opts.walletBalance)}
                    </div>
                  </div>
                </div>
                <span
                  style={{
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: "999px",
                    whiteSpace: "nowrap",
                    background: opts.canPayFromWallet
                      ? "rgba(4, 120, 87, 0.12)"
                      : "rgba(217, 119, 6, 0.14)",
                    color: opts.canPayFromWallet ? "#047857" : "#B45309",
                  }}
                >
                  {opts.canPayFromWallet ? "Instant · Free" : "Low Balance"}
                </span>
              </button>

              {payMethod === "wallet" && !opts.canPayFromWallet && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    padding: "9px 12px",
                    borderRadius: "10px",
                    background: "rgba(217, 119, 6, 0.08)",
                    border: "1px solid rgba(217, 119, 6, 0.25)",
                    fontSize: "0.76rem",
                    color: "#B45309",
                  }}
                >
                  <span>
                    Need {amountFmt(opts.payAmount - opts.walletBalance)} more in your wallet.
                  </span>
                  {onTopUpRequested && (
                    <button
                      type="button"
                      onClick={onTopUpRequested}
                      style={{
                        background: "var(--theme-color-900)",
                        color: "#FFFFFF",
                        border: "none",
                        borderRadius: "8px",
                        padding: "5px 10px",
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <PlusCircle size={12} /> Top Up
                    </button>
                  )}
                </div>
              )}

              {/* Option 2: Online Gateway */}
              <button
                type="button"
                onClick={() => {
                  setPayMethod("gateway");
                  setError("");
                }}
                style={{
                  width: "100%",
                  padding: "12px 14px",
                  borderRadius: "12px",
                  cursor: "pointer",
                  border:
                    payMethod === "gateway"
                      ? "2px solid var(--theme-color-900)"
                      : "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                  background:
                    payMethod === "gateway"
                      ? "rgba(211, 84, 0, 0.06)"
                      : "var(--ms-surface, #FFFFFF)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  textAlign: "left",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  <div
                    style={{
                      width: "36px",
                      height: "36px",
                      borderRadius: "10px",
                      background: "rgba(211, 84, 0, 0.1)",
                      color: "var(--theme-color-900)",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    <CreditCard size={17} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "0.86rem",
                        fontWeight: 700,
                        color: "var(--ms-text-main, #241A14)",
                      }}
                    >
                      Online Gateway (Moneybag)
                    </div>
                    <div style={{ fontSize: "0.74rem", color: "var(--ms-text-muted, #66564A)" }}>
                      bKash, Nagad, Rocket &amp; Cards
                    </div>
                  </div>
                </div>
                <span
                  style={{
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: "999px",
                    background: "rgba(102, 86, 74, 0.1)",
                    color: "var(--ms-text-muted, #66564A)",
                    whiteSpace: "nowrap",
                  }}
                >
                  Redirect
                </span>
              </button>
            </div>

            {/* Payment summary */}
            <div
              style={{
                background: "rgba(211, 84, 0, 0.04)",
                border: "1px solid rgba(211, 84, 0, 0.18)",
                borderRadius: "12px",
                padding: "12px 16px",
                marginBottom: "16px",
                fontSize: "0.82rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "5px" }}>
                <span style={{ color: "var(--ms-text-muted, #66564A)" }}>You pay now</span>
                <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                  {amountFmt(opts.payAmount)}
                </strong>
              </div>
              {payMode === "partial" && opts.isPartialAllowed && (
                <div
                  style={{ display: "flex", justifyContent: "space-between", marginBottom: "5px" }}
                >
                  <span style={{ color: "var(--ms-text-muted, #66564A)" }}>Remaining fee</span>
                  <strong style={{ color: "#D97706", fontVariantNumeric: "tabular-nums" }}>
                    {amountFmt(opts.remainingAfterPay)}
                  </strong>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--ms-text-muted, #66564A)" }}>Processing fee</span>
                <strong style={{ color: "#047857" }}>Free</strong>
              </div>
            </div>

            {/* Error */}
            {error && (
              <div
                style={{
                  display: "flex",
                  gap: "8px",
                  alignItems: "flex-start",
                  background: "rgba(185, 28, 28, 0.06)",
                  border: "1px solid rgba(185, 28, 28, 0.25)",
                  borderRadius: "10px",
                  padding: "10px 12px",
                  marginBottom: "14px",
                }}
              >
                <AlertCircle size={15} style={{ color: "#B91C1C", flexShrink: 0, marginTop: "1px" }} />
                <p style={{ margin: 0, fontSize: "0.8rem", color: "#B91C1C" }}>{error}</p>
              </div>
            )}

            {/* Security note */}
            <div
              style={{
                display: "flex",
                gap: "7px",
                alignItems: "center",
                marginBottom: "16px",
                fontSize: "0.75rem",
                color: "var(--ms-text-muted, #8C7A6A)",
              }}
            >
              <ShieldCheck size={14} style={{ color: "#047857", flexShrink: 0 }} />
              <span>
                {payMethod === "wallet"
                  ? "Instant atomic settlement with verified digital receipt."
                  : "Secured by Moneybag encrypted checkout."}
              </span>
            </div>

            {/* Primary Pay CTA */}
            <button
              type="button"
              disabled={isBusy || (payMethod === "wallet" && !opts.canPayFromWallet)}
              onClick={() => void handlePay()}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                padding: "13px",
                background:
                  isBusy || (payMethod === "wallet" && !opts.canPayFromWallet)
                    ? "rgba(211, 84, 0, 0.45)"
                    : "var(--theme-color-900)",
                color: "#FFFFFF",
                border: "none",
                borderRadius: "12px",
                fontSize: "0.93rem",
                fontWeight: 800,
                cursor:
                  isBusy || (payMethod === "wallet" && !opts.canPayFromWallet)
                    ? "not-allowed"
                    : "pointer",
                transition: "background 0.2s",
              }}
            >
              {isBusy ? (
                <>
                  <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
                  {payMethod === "wallet" ? "Processing payment…" : "Connecting…"}
                </>
              ) : payMethod === "wallet" ? (
                <>
                  <Wallet size={16} /> Pay {amountFmt(opts.payAmount)} from Wallet
                </>
              ) : (
                <>
                  Pay {amountFmt(opts.payAmount)} via Moneybag <ChevronRight size={16} />
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
