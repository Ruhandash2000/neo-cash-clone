export interface PayableFeeLike {
  amount: number;
  status: string;
  partial_allowed?: boolean | undefined;
  partialAllowed?: boolean | undefined;
  approved_partial_amt?: number | null | undefined;
  approvedPartialAmount?: number | null | undefined;
}

export interface FeePaymentResolution {
  fullAmount: number;
  approvedPartialAmount: number | null;
  isPartialAllowed: boolean;
  payAmount: number;
  remainingAfterPay: number;
  walletBalance: number;
  canPayFromWallet: boolean;
}

export function resolveFeePaymentOptions(
  fee: PayableFeeLike,
  payMode: "full" | "partial",
  walletBalance: number,
): FeePaymentResolution {
  const fullAmount = Math.max(0, Number(fee.amount) || 0);
  const rawPartial = fee.approved_partial_amt ?? fee.approvedPartialAmount ?? null;
  const approvedCandidate = rawPartial !== null ? Number(rawPartial) : NaN;
  const partialFlag =
    Boolean(fee.partial_allowed) ||
    Boolean(fee.partialAllowed) ||
    fee.status === "partial_approved";

  const isPartialAllowed =
    partialFlag &&
    Number.isFinite(approvedCandidate) &&
    approvedCandidate > 0 &&
    approvedCandidate < fullAmount;

  const approvedPartialAmount = isPartialAllowed ? approvedCandidate : null;
  const effectiveMode = payMode === "partial" && isPartialAllowed ? "partial" : "full";
  const payAmount =
    effectiveMode === "partial" && approvedPartialAmount !== null
      ? approvedPartialAmount
      : fullAmount;

  const safeWallet = Math.max(0, Number.isFinite(Number(walletBalance)) ? Number(walletBalance) : 0);
  const remainingAfterPay = Math.max(0, fullAmount - payAmount);
  const canPayFromWallet = payAmount > 0 && safeWallet >= payAmount;

  return {
    fullAmount,
    approvedPartialAmount,
    isPartialAllowed,
    payAmount,
    remainingAfterPay,
    walletBalance: safeWallet,
    canPayFromWallet,
  };
}
