/**

 * Student Panel Component — Refined Institutional Financial Portal

 * 

 * Strict Visual Hierarchy & Autumn Vibes Palette System:

 * - App Canvas Background: var(--theme-color-50) (Warm Ivory)

 * - Level 1 Surface: #FFFFFF (Clean White)

 * - Level 2 Subtle Surface: var(--theme-color-50) (Warm Beige)

 * - Primary Text: #241A14 (Dark Warm Charcoal - Headings, Numbers, Titles)

 * - Secondary Text: #66564A (Descriptions, Labels, Supporting Metadata)

 * - Muted Text: #8C7A6A (Timestamps, Helper Notes)

 * - Primary Action / Brand: var(--theme-color-900) (Burnt Orange)

 * - Secondary Accent: var(--theme-color-500) (Warm Orange)

 * - Special Attention / Highlight: #F7B733 (Golden Yellow)

 * - Dark Featured Section: #241A14 (AI Financial Assistant)

 */

import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { subscribeToDonations } from "@/lib/db";
import {
  AnimatedLeaderboard,
  sortLeaderboardEntries,
  type LeaderboardEntry,
} from "./animated-leaderboard";

import { AIBus } from "@/components/ai/floating-ai";

import { useNeoStore, Fee, Transaction, PartialApplication } from "@/lib/neo-cash-store";

import { DocumentUploadVerifier } from "@/components/verification/document-upload-verifier";
import { type IdentityDocumentInfo } from "@/components/verification/student-identity-document-card";
import { createPartialDraft, getMyStudentIdentityDocument } from "@/lib/partial-payment.functions";
import { uploadDocument } from "@/lib/signature-verification.functions";

import { generatePaymentReceipt } from "@/lib/receipt-generator";

import {
  useSubmitPartialApplication,
  useMyPartialApplications,
  useMyWallet,
  useMyFees,
  useMyTransactions,
  useDonate,
  useMyDonations,
  useTopDonors,
} from "@/hooks/use-neo-data";

import { FeePaymentModal } from "@/components/payment/fee-payment-modal";
import { WalletTopUpModal } from "@/components/payment/wallet-topup-modal";

import { StatusBadge } from "@/components/design-system/status-badge";

import { formatTaka, StatusType } from "@/components/design-system/tokens";

import {
  Wallet,
  CreditCard,
  DollarSign,
  ArrowUpRight,
  ArrowDownLeft,
  ShieldCheck,
  FileText,
  Sparkles,
  AlertCircle,
  HeartHandshake,
  Award,
  TrendingUp,
  Download,
  CheckCircle2,
  Clock,
  Send,
  MessageSquare,
  PlusCircle,
  Eye,
  X,
  Search,
  Filter,
  Calendar,
  Info,
  AlertTriangle,
  ChevronRight,
  LifeBuoy,
  UserCheck,
  CornerDownRight,
  Loader2,
  Receipt,
} from "lucide-react";

function formatCompactDate(raw?: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function getTimeGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}

function mapFeeStatus(status: string): StatusType {
  if (status === "pending_partial") return "pending";

  if (status === "partial_approved") return "approved";

  if (
    status === "paid" ||
    status === "due" ||
    status === "overdue" ||
    status === "pending" ||
    status === "approved" ||
    status === "rejected" ||
    status === "under_review" ||
    status === "action_required" ||
    status === "verified" ||
    status === "failed"
  ) {
    return status as StatusType;
  }

  return "due";
}

export function StudentPanel({
  activeTab,

  setActiveTab,

  onOpenReceipt,
}: {
  activeTab: string;

  setActiveTab: (tab: string) => void;

  onOpenReceipt: (txn: Transaction) => void;
}) {
  const [store, actions] = useNeoStore();
  const queryClient = useQueryClient();

  const { mutate: submitPartial, isPending: isSubmittingPartial } = useSubmitPartialApplication();
  const { data: dbApplications = [] } = useMyPartialApplications();
  const partialApplications = dbApplications as unknown as PartialApplication[]; // map for ui components

  const { data: walletData, isLoading: isLoadingWallet } = useMyWallet();
  const { data: myFees = [], isLoading: isLoadingFees } = useMyFees();
  const { data: myTransactions = [], isLoading: isLoadingTransactions } = useMyTransactions();
  const { mutate: donateToWelfare, isPending: isDonating } = useDonate();
  const { data: myDonations = [] } = useMyDonations();
  const institutionIdForLeaderboard = store.currentSessionUser?.institutionId ?? "";
  const { data: dbTopDonors = [] } = useTopDonors(institutionIdForLeaderboard, "institution");

  const realBalances = {
    availableBalance: walletData?.available_balance ?? store.balances.availableBalance ?? 0,
    walletBalance: walletData?.wallet_balance ?? store.balances.walletBalance ?? 0,
    totalDue: myFees
      .filter((f: Fee) => f.status === "due" || f.status === "overdue")
      .reduce((sum: number, f: Fee) => sum + Number(f.amount), 0),
    paidThisMonth: myTransactions
      .filter((t: Record<string, unknown>) => {
        const d = (t["date"] || t["occurred_at"] || t["created_at"]) as string | undefined;
        if (!d) return false;
        const status = String(t["status"] ?? "").toLowerCase();
        if (status && status !== "completed" && status !== "paid") return false;
        const txDate = new Date(d);
        const now = new Date();
        return (
          txDate.getMonth() === now.getMonth() && txDate.getFullYear() === now.getFullYear()
        );
      })
      .reduce(
        (sum: number, t: Record<string, unknown>) =>
          sum + (Number(t["amount"]) > 0 ? Number(t["amount"]) : 0),
        0,
      ),
    pendingAmount: partialApplications
      .filter(
        (a) =>
          a.status === "submitted" || a.status === "pending_admin" || a.status === "forwarded_head",
      )
      .reduce((sum, a) => sum + Number(a.requestedAmount || 0), 0),
  };

  const [showTopUpModal, setShowTopUpModal] = useState(false);

  const isDemoUser = store.currentSessionUser?.isDemoUser;

  const displayFees = isDemoUser ? store.fees : (myFees as unknown as Fee[]);
  const displayTxns = isDemoUser
    ? store.transactions
    : (myTransactions as unknown as Transaction[]);
  const displayBalances = isDemoUser ? store.balances : realBalances;
  const displayDonationPoints = isDemoUser
    ? store.donations.points
    : myDonations.reduce(
        (sum: number, d: Record<string, unknown>) => sum + Number(d["points_awarded"] ?? 0),
        0,
      );
  const displayTotalDonated = isDemoUser
    ? store.donations.totalDonated
    : myDonations.reduce(
        (sum: number, d: Record<string, unknown>) => sum + Number(d["amount"] ?? 0),
        0,
      );

  useEffect(() => {
    if (isDemoUser || !institutionIdForLeaderboard) return;
    const channel = subscribeToDonations(institutionIdForLeaderboard, () => {
      void queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
      void queryClient.invalidateQueries({ queryKey: ["donations"] });
    });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isDemoUser, institutionIdForLeaderboard, queryClient]);

  const currentUserId = store.currentSessionUser?.id ?? "current-user";
  const currentUserLabel = `${store.currentSessionUser?.fullName || store.studentProfile.name} (You)`;

  const leaderboardEntries: LeaderboardEntry[] = (() => {
    const byId = new Map<string, LeaderboardEntry>();

    if (!isDemoUser && Array.isArray(dbTopDonors)) {
      for (const row of dbTopDonors as Array<Record<string, unknown>>) {
        const uid = String(row["user_id"] ?? "");
        if (!uid) continue;
        const isMe = uid === currentUserId;
        const rowPoints = Number(row["total_points"] ?? 0);
        const rowAmount = Number(row["total_donated"] ?? 0);
        byId.set(uid, {
          id: uid,
          name: isMe ? currentUserLabel : String(row["full_name"] ?? "Student"),
          points: isMe ? Math.max(rowPoints, displayDonationPoints) : rowPoints,
          amount: isMe ? Math.max(rowAmount, displayTotalDonated) : rowAmount,
          isCurrentUser: isMe,
        });
      }
    }

    if (!byId.has(currentUserId)) {
      byId.set(currentUserId, {
        id: currentUserId,
        name: currentUserLabel,
        points: displayDonationPoints,
        amount: displayTotalDonated,
        isCurrentUser: true,
      });
    }

    if (isDemoUser || byId.size < 2) {
      const peers: LeaderboardEntry[] = [
        { id: "peer-tanvir", name: "Tanvir Rahman", points: 25, amount: 2500 },
        { id: "peer-anika", name: "Anika Tabassum", points: 12, amount: 1200 },
        { id: "peer-sajid", name: "Sajid Khan", points: 4, amount: 400 },
        { id: "peer-aria", name: "Aria Rahman", points: 2, amount: 200 },
      ];
      for (const peer of peers) {
        if (!byId.has(peer.id)) byId.set(peer.id, peer);
      }
    }

    return Array.from(byId.values());
  })();

  const currentUserRank =
    sortLeaderboardEntries(leaderboardEntries).find((e) => e.isCurrentUser)?.rank ??
    store.donations.rankClass;

  // Full Payment Modal State

  const [selectedPayFee, setSelectedPayFee] = useState<Fee | null>(null);

  const [payMethod, setPayMethod] = useState("bKash Mobile Banking");

  const [isProcessingPay, setIsProcessingPay] = useState(false);

  const [paySuccessTxn, setPaySuccessTxn] = useState<Transaction | null>(null);

  // Partial Payment Application Modal State

  const [selectedPartialFee, setSelectedPartialFee] = useState<Fee | null>(null);

  const [partialRequestedAmount, setPartialRequestedAmount] = useState<number>(3000);

  const [partialReason, setPartialReason] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [guardianPhone, setGuardianPhone] = useState("");
  const [guardianRelation, setGuardianRelation] = useState<"mother" | "father">("mother");
  const [guardianApprovalMode, setGuardianApprovalMode] = useState<
    "guardian_signature" | "admin_exception"
  >("guardian_signature");
  const [guardianExceptionReason, setGuardianExceptionReason] = useState("");
  const [settlementDays, setSettlementDays] = useState(14);
  const [studentIdentityDocument, setStudentIdentityDocument] =
    useState<IdentityDocumentInfo | null>(null);
  const [loadingIdentityDoc, setLoadingIdentityDoc] = useState(false);
  const [otherGuardianDocId, setOtherGuardianDocId] = useState("");
  const [otherGuardianDocName, setOtherGuardianDocName] = useState("");
  const [uploadingOtherDoc, setUploadingOtherDoc] = useState(false);
  const [partialDraftId, setPartialDraftId] = useState("");
  const [partialSubmitMsg, setPartialSubmitMsg] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  type PartialFieldErrorKey =
    | "amount"
    | "guardianName"
    | "guardianPhone"
    | "reason"
    | "exceptionReason";
  const [partialFieldErrors, setPartialFieldErrors] = useState<
    Partial<Record<PartialFieldErrorKey, string>>
  >({});
  const clearPartialFieldError = (field: PartialFieldErrorKey) => {
    setPartialFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };
  const partialModalScrollRef = useRef<HTMLDivElement | null>(null);
  const partialAmountInputRef = useRef<HTMLInputElement | null>(null);
  const guardianNameInputRef = useRef<HTMLInputElement | null>(null);
  const guardianPhoneInputRef = useRef<HTMLInputElement | null>(null);
  const partialReasonInputRef = useRef<HTMLTextAreaElement | null>(null);
  const guardianExceptionReasonRef = useRef<HTMLTextAreaElement | null>(null);

  // ── Document Verification State ──────────────────────────────────────────────
  /** Result returned by DocumentUploadVerifier after real AI signature check. */
  type SignatureVerificationResult =
    import("@/lib/signature-verification.functions").SignatureVerificationResult;
  const [docVerificationResult, setDocVerificationResult] =
    useState<SignatureVerificationResult | null>(null);

  // Donation Form State

  const [donationAmount, setDonationAmount] = useState<number>(200);

  const [donationFeedback, setDonationFeedback] = useState<string | null>(null);
  const [donationError, setDonationError] = useState<string | null>(null);

  // Top Up Wallet Modal State

  const [topUpAmount, setTopUpAmount] = useState<number>(1000);

  // Fees & Dues Filtering & Detail Modal State

  const [feeFilter, setFeeFilter] = useState<
    "all" | "due" | "paid" | "overdue" | "pending_partial" | "partial_approved"
  >("all");

  const [feeCategoryFilter, setFeeCategoryFilter] = useState<string>("all");

  const [feeSearchQuery, setFeeSearchQuery] = useState<string>("");

  const [selectedDetailFee, setSelectedDetailFee] = useState<Fee | null>(null);

  // Transactions Filtering, Search & Detail Modal State

  const [txnFilter, setTxnFilter] = useState<
    "all" | "paid" | "wallet" | "pending" | "failed" | "refunded" | "donation"
  >("all");

  const [txnSearchQuery, setTxnSearchQuery] = useState<string>("");

  const [selectedDetailTxn, setSelectedDetailTxn] = useState<Transaction | null>(null);

  // Escalation Support Modal State

  const [showEscalateModal, setShowEscalateModal] = useState(false);

  const [escalateSubject, setEscalateSubject] = useState("Tuition Hardship & Installment Request");

  const [escalateMessage, setEscalateMessage] = useState("");

  const [showMobileChatModal, setShowMobileChatModal] = useState(false);

  // AI Chat Assistant State (Phase 8 Financial Process Copilot)

  const [chatMessages, setChatMessages] = useState<
    Array<{
      id: string;

      sender: "user" | "ai" | "admin";

      senderName?: string;

      text: string;

      time: string;

      actions?: Array<{
        label: string;

        actionType: "apply_partial" | "pay_fee" | "view_receipts" | "escalate_admin";

        feeId?: string;
      }>;

      isEscalationNotice?: boolean;

      ticketId?: string;
    }>
  >([
    {
      id: "msg-welcome",

      sender: "ai",

      senderName: "Neo AI Financial Assistant",

      text: "Hello Ruhan! I am your specialized Neo Cash Financial Process Assistant. How can I assist you with your tuition fees, payment deadlines, partial payments, or digital receipts today?",

      time: "10:00 AM",

      actions: [
        { label: "When is my tuition due? 🗓️", actionType: "pay_fee" },

        { label: "I can't pay my full tuition 📋", actionType: "apply_partial" },

        { label: "What documents do I need? 📄", actionType: "apply_partial" },

        { label: "Talk to Admin 👤", actionType: "escalate_admin" },
      ],
    },
  ]);

  const [chatInput, setChatInput] = useState("");

  const handlePaySubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedPayFee) return;

    setIsProcessingPay(true);

    setTimeout(() => {
      const res = actions.payFee(
        selectedPayFee.id,
        payMethod,
        selectedPayFee.approvedPartialAmount || selectedPayFee.amount,
      );

      setIsProcessingPay(false);

      if (res.ok && res.transaction) {
        setPaySuccessTxn(res.transaction);
      } else {
        alert(res.error || "Payment failed.");

        setSelectedPayFee(null);
      }
    }, 1200);
  };

  const ensurePartialDraftForUpload = async (): Promise<string | null> => {
    if (!selectedPartialFee) return null;
    if (partialDraftId) return partialDraftId;
    if (!studentIdentityDocument) {
      setPartialSubmitMsg({
        ok: false,
        text: "Add your NID in Account & Profile first.",
      });
      return null;
    }
    const reasonText =
      partialReason.trim().length >= 10
        ? partialReason.trim()
        : "Partial payment hardship request (documents attached).";
    const draft = await createPartialDraft({
      data: {
        feeId: selectedPartialFee.id,
        requestedAmount: Number(partialRequestedAmount) > 0 ? Number(partialRequestedAmount) : 1000,
        reason: reasonText,
        hardshipStatement: reasonText,
        guardianName: guardianName.trim(),
        guardianPhone: guardianPhone.trim(),
      },
    });
    setPartialDraftId(draft.application_id);
    return draft.application_id;
  };

  const focusPartialField = (
    field: "amount" | "guardianName" | "guardianPhone" | "reason" | "exceptionReason",
  ) => {
    const refMap = {
      amount: partialAmountInputRef,
      guardianName: guardianNameInputRef,
      guardianPhone: guardianPhoneInputRef,
      reason: partialReasonInputRef,
      exceptionReason: guardianExceptionReasonRef,
    };
    const el = refMap[field].current;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
    }, 180);
  };

  const handleDocVerified = (
    result: import("@/lib/signature-verification.functions").SignatureVerificationResult | null,
  ) => {
    setDocVerificationResult(result);
    if (result?.aiRewrittenApplication && result.aiRewrittenApplication.trim().length >= 10) {
      setPartialReason((prev) =>
        prev.trim().length >= 10 ? prev : result.aiRewrittenApplication!.trim(),
      );
      clearPartialFieldError("reason");
    }
  };

  const handlePartialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPartialFee) return;

    setPartialSubmitMsg(null);
    const fieldErrors: Partial<
      Record<"amount" | "guardianName" | "guardianPhone" | "reason" | "exceptionReason", string>
    > = {};
    let firstInvalidField:
      | "amount"
      | "guardianName"
      | "guardianPhone"
      | "reason"
      | "exceptionReason"
      | null = null;
    const setFieldError = (
      field: "amount" | "guardianName" | "guardianPhone" | "reason" | "exceptionReason",
      message: string,
    ) => {
      fieldErrors[field] = message;
      if (!firstInvalidField) firstInvalidField = field;
    };

    if (!studentIdentityDocument) {
      const msg = "Upload your NID or birth registration in your profile first.";
      setPartialSubmitMsg({ ok: false, text: msg });
      toast.error(msg);
      partialModalScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const requestedAmountNum = Number(partialRequestedAmount);
    if (
      !Number.isFinite(requestedAmountNum) ||
      requestedAmountNum <= 0 ||
      requestedAmountNum >= selectedPartialFee.amount
    ) {
      setFieldError(
        "amount",
        `Enter an amount between ৳1 and ${formatTaka(Math.max(1, selectedPartialFee.amount - 1), false)}.`,
      );
    }

    if (guardianApprovalMode === "guardian_signature") {
      if (
        !docVerificationResult?.ok ||
        !docVerificationResult.guardianRelationMatched ||
        !docVerificationResult.guardianNameMatched ||
        !docVerificationResult.applicationFormValid ||
        (docVerificationResult.similarityScore ?? 0) < 50 ||
        !docVerificationResult.guardianIdDocId ||
        !docVerificationResult.applicationDocId
      ) {
        const msg =
          "The parent names, complete application, and signature must pass verification. Correct the documents or choose Admin review if a signature is unavailable.";
        setPartialSubmitMsg({ ok: false, text: msg });
        toast.error(msg);
        return;
      }
      if (!guardianName.trim()) {
        setFieldError("guardianName", "Enter the guardian's full name.");
      }
      if (guardianPhone.trim().length < 6) {
        setFieldError("guardianPhone", "Enter a valid guardian phone number.");
      }
    } else {
      if (!guardianName.trim()) {
        setFieldError("guardianName", "Enter the other guardian's full name.");
      }
      if (guardianPhone.trim().length < 6) {
        setFieldError("guardianPhone", "Enter a valid guardian phone number.");
      }
      if (guardianExceptionReason.trim().length < 10) {
        setFieldError(
          "exceptionReason",
          "Explain why the parent signature is unavailable (at least 10 characters).",
        );
      }
    }

    const aiSummary =
      guardianApprovalMode === "guardian_signature"
        ? (docVerificationResult?.aiRewrittenApplication?.trim() ?? "")
        : "";
    const resolvedBaseReason =
      partialReason.trim().length >= 10
        ? partialReason.trim()
        : aiSummary.length >= 10
          ? aiSummary
          : partialReason.trim();
    if (resolvedBaseReason.length < 10) {
      setFieldError(
        "reason",
        "Please explain why you need partial payment (at least 10 characters).",
      );
    }

    if (Object.keys(fieldErrors).length > 0) {
      setPartialFieldErrors(fieldErrors);
      const summaryMsg = firstInvalidField ? fieldErrors[firstInvalidField]! : "Check required fields above.";
      setPartialSubmitMsg({ ok: false, text: summaryMsg });
      toast.error(summaryMsg);
      if (firstInvalidField) focusPartialField(firstInvalidField);
      return;
    }

    setPartialFieldErrors({});
    if (partialReason.trim().length < 10 && resolvedBaseReason.length >= 10) {
      setPartialReason(resolvedBaseReason);
    }

    let appId = partialDraftId;
    const finalReason =
      guardianApprovalMode === "admin_exception"
        ? `${resolvedBaseReason}\n\nGuardian signature unavailable: ${guardianExceptionReason.trim()}`
        : resolvedBaseReason;
    if (!appId) {
      try {
        const draft = await createPartialDraft({
          data: {
            feeId: selectedPartialFee.id,
            requestedAmount: requestedAmountNum,
            reason: finalReason,
            hardshipStatement: finalReason,
            guardianName: guardianName.trim(),
            guardianPhone: guardianPhone.trim(),
          },
        });
        appId = draft.application_id;
        setPartialDraftId(appId);
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Could not start the application.";
        setPartialSubmitMsg({ ok: false, text: msg });
        toast.error(msg);
        return;
      }
    }

    submitPartial(
      {
        appId,
        requestedAmount: requestedAmountNum,
        reason: finalReason,
        guardianName: guardianName.trim(),
        guardianPhone: guardianPhone.trim(),
        approvalMode: guardianApprovalMode,
        settlementDays,
        studentIdentityDocId: studentIdentityDocument.id,
        ...(guardianApprovalMode === "guardian_signature" &&
        docVerificationResult?.guardianIdDocId &&
        docVerificationResult.applicationDocId
          ? {
              guardianRelation,
              guardianIdDocId: docVerificationResult.guardianIdDocId,
              applicationFormDocId: docVerificationResult.applicationDocId,
            }
          : guardianApprovalMode === "admin_exception" && otherGuardianDocId
            ? {
                applicationFormDocId: otherGuardianDocId,
              }
            : {}),
      },
      {
        onSuccess: (result) => {
          const msg = result.auto_approved
            ? `Approved automatically after a ${docVerificationResult?.similarityScore?.toFixed(0)}% signature match and verified parent names and application. Pay the remaining balance by ${result.deadline}.`
            : "Application sent to your institution Admin for review.";
          setPartialSubmitMsg({ ok: true, text: msg });
          setPartialFieldErrors({});
          setPartialReason("");
          setGuardianExceptionReason("");
          setOtherGuardianDocId("");
          setOtherGuardianDocName("");
          setDocVerificationResult(null);
          setPartialDraftId("");
          window.setTimeout(() => {
            setSelectedPartialFee(null);
            setPartialSubmitMsg(null);
          }, 4000);
        },
        onError: (error) => {
          setPartialSubmitMsg({ ok: false, text: error.message });
        },
      },
    );
  };

  const handleDonationSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDonationError(null);
    setDonationFeedback(null);

    const amount = Number(donationAmount);
    if (!Number.isFinite(amount) || amount < 10) {
      setDonationError("Minimum donation amount is ৳10.");
      return;
    }

    if (isDemoUser) {
      const res = actions.makeDonation(amount, "Available Balance");
      if (res.ok) {
        setDonationFeedback(
          `Thank you! Donated ${formatTaka(amount)}. Earned ${res.points} Donation Points! 🎉`,
        );
        setTimeout(() => setDonationFeedback(null), 5000);
      } else {
        setDonationError(res.error ?? "Donation failed.");
      }
      return;
    }

    if (amount > displayBalances.availableBalance) {
      setDonationError("Insufficient available balance. Please top up your wallet first.");
      return;
    }

    donateToWelfare(
      { amount },
      {
        onSuccess: (res) => {
          setDonationFeedback(
            `Thank you! ${formatTaka(amount)} deducted from your available balance. Earned +${res.points_awarded} Impact Points!`,
          );
          setTimeout(() => setDonationFeedback(null), 5000);
        },
        onError: (err) => {
          setDonationError(err.message || "Could not complete donation.");
        },
      },
    );
  };

  const generateAiResponse = (userQuery: string) => {
    const q = userQuery.toLowerCase();

    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    // Live dynamic data from store

    const unpaidFees = displayFees.filter((f) => f.status !== "paid");

    const primaryFee = unpaidFees[0] || displayFees[0];

    const latestTxn = displayTxns[0];

    const activeApp = partialApplications.find(
      (a) => a.studentId === store.studentProfile.studentId,
    );

    let replyText = "";

    let actions: Array<{
      label: string;
      actionType: "apply_partial" | "pay_fee" | "view_receipts" | "escalate_admin";
      feeId?: string;
    }> = [];

    if (
      q.includes("can't pay") ||
      q.includes("cant pay") ||
      q.includes("cannot pay") ||
      q.includes("full tuition") ||
      q.includes("hardship") ||
      q.includes("partial")
    ) {
      replyText =
        "You may apply for Partial Payment. Our institutional financial assistance policy allows eligible students to split tuition fees into manageable installments following guardian ID and signature verification.";

      actions = [
        {
          label: "Apply for Partial Payment 📋",
          actionType: "apply_partial",
          feeId: primaryFee ? primaryFee.id : "fee-1",
        },

        { label: "View Required Documents 📄", actionType: "apply_partial" },

        { label: "Talk to Admin 👤", actionType: "escalate_admin" },
      ];
    } else if (
      q.includes("when") ||
      q.includes("due") ||
      q.includes("deadline") ||
      q.includes("tuition due")
    ) {
      if (primaryFee) {
        replyText = `Your ${primaryFee.title} of ${formatTaka(primaryFee.amount, false)} is due on ${primaryFee.dueDate}. You currently have ${unpaidFees.length} unpaid fee(s) totaling ${formatTaka(
          unpaidFees.reduce((s, f) => s + f.amount, 0),
          false,
        )}.`;
      } else {
        replyText =
          "All your current institutional semester fees have been paid in full! No outstanding due dates logged.";
      }

      actions = [
        {
          label: "Pay Fee Now 💳",
          actionType: "pay_fee",
          feeId: primaryFee ? primaryFee.id : "fee-1",
        },

        {
          label: "Apply for Partial Payment 📋",
          actionType: "apply_partial",
          feeId: primaryFee ? primaryFee.id : "fee-1",
        },
      ];
    } else if (
      q.includes("document") ||
      q.includes("require") ||
      q.includes("need") ||
      q.includes("nid") ||
      q.includes("signature")
    ) {
      replyText =
        "For a Partial Payment application, you need:\n1. Digital application statement explaining reason\n2. Guardian National ID (NID/Passport photo)\n3. Guardian & student digital signature for AI vector match validation.";

      actions = [{ label: "Open Partial Application Form 📋", actionType: "apply_partial" }];
    } else if (
      q.includes("receipt") ||
      q.includes("paid") ||
      q.includes("proof") ||
      q.includes("transaction")
    ) {
      replyText = `Your digital receipt #${latestTxn?.receiptNumber || "REC-982104"} for ${latestTxn?.title || "Tuition Fee"} is cryptographically signed and stored in the institutional ledger.`;

      actions = [{ label: "View Digital Receipts 🧾", actionType: "view_receipts" }];
    } else if (q.includes("notice") || q.includes("policy") || q.includes("rule")) {
      replyText =
        "Notice from Financial Controller: Late fee penalties take effect 5 days after deadline. Hardship partial applications must be submitted prior to the due date for automatic hold on late fees.";

      actions = [{ label: "Apply for Partial Payment 📋", actionType: "apply_partial" }];
    } else if (
      q.includes("admin") ||
      q.includes("talk") ||
      q.includes("human") ||
      q.includes("escalat") ||
      q.includes("help")
    ) {
      replyText =
        "I can escalate your request directly to Dhaka City College Financial Controllers. An admin will review your student dossier and reply to your thread.";

      actions = [{ label: "Submit Support Escalation 👤", actionType: "escalate_admin" }];
    } else {
      replyText = `I understand you are inquiring about institutional processes. You currently have ${formatTaka(displayBalances.totalDue, false)} total outstanding fees and ${formatTaka(displayBalances.availableBalance, false)} in your wallet. How can I help you proceed?`;

      actions = [
        { label: "Apply for Partial Payment 📋", actionType: "apply_partial" },

        { label: "Talk to Admin 👤", actionType: "escalate_admin" },
      ];
    }

    setChatMessages((prev) => [
      ...prev,

      {
        id: "msg-" + Date.now(),

        sender: "ai",

        senderName: "Neo AI Financial Assistant",

        text: replyText,

        time,

        actions,
      },
    ]);
  };

  const handleSendChatMessage = (e?: React.FormEvent, customMsg?: string) => {
    if (e) e.preventDefault();

    const query = customMsg || chatInput.trim();

    if (!query) return;

    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    setChatMessages((prev) => [
      ...prev,

      { id: "user-" + Date.now(), sender: "user", text: query, time },
    ]);

    if (!customMsg) setChatInput("");

    setTimeout(() => {
      generateAiResponse(query);
    }, 600);
  };

  const handleChatActionClick = (action: { actionType: string; feeId?: string }) => {
    if (action.actionType === "apply_partial") {
      const targetFee = displayFees.find((f) => f.id === action.feeId) || displayFees[0];

      if (targetFee) setSelectedPartialFee(targetFee);
    } else if (action.actionType === "pay_fee") {
      const targetFee = displayFees.find((f) => f.id === action.feeId) || displayFees[0];

      if (targetFee) setSelectedPayFee(targetFee);
    } else if (action.actionType === "view_receipts") {
      setActiveTab("transactions");

      setActiveTab("transactions");
    } else if (action.actionType === "escalate_admin") {
      setShowEscalateModal(true);
    }
  };

  const handleEscalationSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!escalateMessage.trim()) return alert("Please describe your query for Admin.");

    const ticket = actions.createEscalation(escalateSubject, escalateMessage.trim());

    setShowEscalateModal(false);

    setEscalateMessage("");

    // Post escalation notice in AI chat

    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    setChatMessages((prev) => [
      ...prev,

      {
        id: "esc-notif-" + Date.now(),

        sender: "ai",

        senderName: "Neo AI Assistant (Escalated)",

        text: `Escalation Ticket #${ticket.id} has been opened and transmitted to Dhaka City College Financial Controllers! Subject: "${escalateSubject}". Admin replies will appear directly in this thread and in your Notifications.`,

        time,

        isEscalationNotice: true,

        ticketId: ticket.id,
      },
    ]);
  };

  // ── Wire AI chat action buttons to dashboard state ──────────────────────

  useEffect(() => {
    const unsub = AIBus.subscribe((action) => {
      if (action.type === "apply_partial") {
        const fee =
          displayFees.find((f) => f.id === action.feeId) ||
          displayFees.find((f) => f.status !== "paid") ||
          displayFees[0];

        if (fee) setSelectedPartialFee(fee);
      } else if (action.type === "pay_fee") {
        const fee =
          displayFees.find((f) => f.id === action.feeId) ||
          displayFees.find((f) => f.status !== "paid") ||
          displayFees[0];

        if (fee) setSelectedPayFee(fee);
      } else if (action.type === "escalate_admin") {
        setShowEscalateModal(true);
      } else if (action.type === "topup_wallet") {
        setShowTopUpModal(true);
      } else if (action.type === "view_fees") {
        setActiveTab("fees");
      } else if (action.type === "view_receipts") {
        setActiveTab("transactions");
      }
    });

    return () => {
      unsub();
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayFees]);

  useEffect(() => {
    if (!selectedPartialFee || !store.currentSessionUser?.id || isDemoUser) return;
    let active = true;
    setLoadingIdentityDoc(true);
    void getMyStudentIdentityDocument()
      .then((doc) => {
        if (!active) return;
        setStudentIdentityDocument(doc);
        if (doc) {
          if (doc.fatherName) {
            setGuardianRelation("father");
            setGuardianName(doc.fatherName);
          } else if (doc.motherName) {
            setGuardianRelation("mother");
            setGuardianName(doc.motherName);
          }
        }
      })
      .catch(() => {
        if (active) setStudentIdentityDocument(null);
      })
      .finally(() => {
        if (active) setLoadingIdentityDoc(false);
      });
    return () => {
      active = false;
    };
  }, [selectedPartialFee, store.currentSessionUser?.id, isDemoUser]);

  const handleOtherGuardianDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file || !selectedPartialFee) return;
    if (!["image/jpeg", "image/png", "application/pdf"].includes(file.type)) {
      setPartialSubmitMsg({ ok: false, text: "Upload a PDF, JPG, or PNG supporting document." });
      return;
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      setPartialSubmitMsg({ ok: false, text: "The supporting document must be under 5 MB." });
      return;
    }
    setUploadingOtherDoc(true);
    setPartialSubmitMsg(null);
    try {
      let appId = partialDraftId;
      if (!appId) {
        const draft = await createPartialDraft({
          data: {
            feeId: selectedPartialFee.id,
            requestedAmount: Number(partialRequestedAmount),
            reason:
              partialReason.trim().length >= 10
                ? partialReason.trim()
                : "Other guardian partial payment supporting document upload.",
            hardshipStatement:
              partialReason.trim().length >= 10
                ? partialReason.trim()
                : "Other guardian partial payment supporting document upload.",
            guardianName: guardianName.trim(),
            guardianPhone: guardianPhone.trim(),
          },
        });
        appId = draft.application_id;
        setPartialDraftId(appId);
      }
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });
      const res = await uploadDocument({
        data: {
          base64Data: base64,
          mimeType: file.type,
          fileName: file.name,
          fileSizeBytes: file.size,
          docType: "application_form",
          partialAppId: appId,
        },
      });
      if (!res.ok || !res.docId) throw new Error(res.error || "Upload failed.");
      setOtherGuardianDocId(res.docId);
      setOtherGuardianDocName(file.name);
    } catch (err) {
      setPartialSubmitMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Could not upload supporting document.",
      });
    } finally {
      setUploadingOtherDoc(false);
    }
  };

  const verificationScore = docVerificationResult?.similarityScore ?? 0;
  const verificationIdentityChecksPassed =
    docVerificationResult?.ok === true &&
    docVerificationResult.guardianRelationMatched &&
    docVerificationResult.guardianNameMatched &&
    docVerificationResult.applicationFormValid;
  const verificationAutoApprovalReady = verificationIdentityChecksPassed && verificationScore >= 80;
  const verificationReviewReady = verificationIdentityChecksPassed && verificationScore >= 50;
  const verificationStatusColor = verificationAutoApprovalReady
    ? "#047857"
    : verificationReviewReady
      ? "#92400E"
      : "#B91C1C";
  const verificationStatusBorder = verificationAutoApprovalReady
    ? "rgba(4,120,87,.3)"
    : verificationReviewReady
      ? "rgba(180,83,9,.3)"
      : "rgba(185,28,28,.25)";
  const verificationStatusBackground = verificationAutoApprovalReady
    ? "rgba(4,120,87,.07)"
    : verificationReviewReady
      ? "rgba(245,158,11,.08)"
      : "rgba(185,28,28,.06)";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* 1. OVERVIEW TAB */}

      {activeTab === "overview" &&
        (() => {
          const fullName = store.currentSessionUser?.fullName || store.studentProfile?.name || "Student";
          const firstName = fullName.split(" ")[0] || "Student";
          const institutionName =
            store.currentSessionUser?.institutionName || store.studentProfile.institution || "Institution";
          const studentCode =
            store.currentSessionUser?.studentId || store.studentProfile.studentId || "—";
          const nextUnpaidFee = displayFees.find(
            (f) => f.status === "due" || f.status === "overdue",
          );
          const nextDueLabel = nextUnpaidFee
            ? formatCompactDate(
                nextUnpaidFee.dueDate ||
                  (nextUnpaidFee as unknown as Record<string, unknown>)["due_date"],
              )
            : "";
          const hasDue = displayBalances.totalDue > 0;
          const pendingVal = isDemoUser
            ? displayBalances.pendingAmount || 2000
            : displayBalances.pendingAmount;
          const hasPending = pendingVal > 0;
          const paidThisMonthVal = isDemoUser
            ? displayBalances.paidThisMonth || 12000
            : displayBalances.paidThisMonth;

          const cardBase: React.CSSProperties = {
            background: "var(--ms-surface, #FFFFFF)",
            border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
            borderRadius: "14px",
            padding: "18px 20px",
            boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            minHeight: "126px",
          };

          return (
            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              {/* LEVEL 1: EXECUTIVE WELCOME HEADER */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "14px",
                }}
              >
                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "10px",
                      marginBottom: "4px",
                    }}
                  >
                    <h1
                      style={{
                        margin: 0,
                        fontSize: "1.75rem",
                        fontWeight: 800,
                        color: "var(--ms-text-main, #241A14)",
                        letterSpacing: "-0.025em",
                        lineHeight: 1.2,
                      }}
                    >
                      {getTimeGreeting()}, {firstName}
                    </h1>
                    <StatusBadge status="verified" customLabel="Verified Student" />
                  </div>

                  <p
                    style={{
                      margin: 0,
                      fontSize: "0.88rem",
                      color: "var(--ms-text-muted, #66564A)",
                    }}
                  >
                    {institutionName}
                    {store.studentProfile.classSection ? (
                      <>
                        {" "}
                        <span style={{ opacity: 0.45 }}>•</span> {store.studentProfile.classSection}
                      </>
                    ) : null}{" "}
                    <span style={{ opacity: 0.45 }}>•</span>{" "}
                    <span style={{ fontVariantNumeric: "tabular-nums" }}>ID: {studentCode}</span>
                  </p>
                </div>

                <button
                  type="button"
                  className="ms-btn-primary"
                  onClick={() => setShowTopUpModal(true)}
                  style={{
                    background: "var(--theme-color-900)",
                    color: "#FFFFFF",
                    padding: "10px 18px",
                    borderRadius: "10px",
                    fontSize: "0.86rem",
                    fontWeight: 700,
                    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.12)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  <PlusCircle size={16} /> Top Up Wallet
                </button>
              </div>

              {/* LEVEL 2: BALANCED 4-CARD KPI GRID */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(215px, 1fr))",
                  gap: "14px",
                }}
              >
                {/* Card 1: Available Balance */}
                <div
                  style={{
                    ...cardBase,
                    borderTop: "3px solid var(--theme-color-900)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        color: "var(--ms-text-muted, #66564A)",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                      }}
                    >
                      Available Balance
                    </span>
                    <span
                      style={{
                        fontSize: "0.68rem",
                        background: "rgba(211, 84, 0, 0.08)",
                        color: "var(--theme-color-900)",
                        padding: "2px 8px",
                        borderRadius: "999px",
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                      }}
                    >
                      Active Wallet
                    </span>
                  </div>

                  <div style={{ margin: "10px 0 6px" }}>
                    <span
                      style={{
                        fontSize: "1.85rem",
                        fontWeight: 800,
                        color: "var(--ms-text-main, #241A14)",
                        letterSpacing: "-0.025em",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatTaka(displayBalances.availableBalance, false)}
                    </span>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "5px",
                      fontSize: "0.76rem",
                      color: "#047857",
                      fontWeight: 600,
                    }}
                  >
                    <CheckCircle2 size={13} />
                    <span>Ready for fees &amp; donations</span>
                  </div>
                </div>

                {/* Card 2: Total Due */}
                <div style={cardBase}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        color: "var(--ms-text-muted, #66564A)",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                      }}
                    >
                      Total Due
                    </span>
                    {hasDue ? (
                      <StatusBadge status="due" customLabel="Due Soon" />
                    ) : (
                      <span
                        style={{
                          fontSize: "0.68rem",
                          background: "rgba(4, 120, 87, 0.1)",
                          color: "#047857",
                          padding: "2px 8px",
                          borderRadius: "999px",
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                        }}
                      >
                        All Clear
                      </span>
                    )}
                  </div>

                  <div style={{ margin: "10px 0 6px" }}>
                    <span
                      style={{
                        fontSize: "1.85rem",
                        fontWeight: 800,
                        color: hasDue ? "#BE123C" : "var(--ms-text-main, #241A14)",
                        letterSpacing: "-0.025em",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatTaka(displayBalances.totalDue, false)}
                    </span>
                  </div>

                  <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                    {hasDue
                      ? nextDueLabel
                        ? `Next due: ${nextDueLabel}`
                        : "Payment required"
                      : "No pending dues"}
                  </div>
                </div>

                {/* Card 3: Paid This Month */}
                <div style={cardBase}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        color: "var(--ms-text-muted, #66564A)",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                      }}
                    >
                      Paid This Month
                    </span>
                    <span
                      style={{
                        fontSize: "0.68rem",
                        background: "rgba(4, 120, 87, 0.1)",
                        color: "#047857",
                        padding: "2px 8px",
                        borderRadius: "999px",
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                      }}
                    >
                      Settled
                    </span>
                  </div>

                  <div style={{ margin: "10px 0 6px" }}>
                    <span
                      style={{
                        fontSize: "1.85rem",
                        fontWeight: 800,
                        color: "#047857",
                        letterSpacing: "-0.025em",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatTaka(paidThisMonthVal, false)}
                    </span>
                  </div>

                  <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                    Verified by digital receipts
                  </div>
                </div>

                {/* Card 4: Pending */}
                <div style={cardBase}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        color: "var(--ms-text-muted, #66564A)",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                      }}
                    >
                      Pending
                    </span>
                    {hasPending ? (
                      <StatusBadge status="pending" customLabel="In Review" />
                    ) : (
                      <span
                        style={{
                          fontSize: "0.68rem",
                          background: "rgba(102, 86, 74, 0.1)",
                          color: "var(--ms-text-muted, #66564A)",
                          padding: "2px 8px",
                          borderRadius: "999px",
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                        }}
                      >
                        None
                      </span>
                    )}
                  </div>

                  <div style={{ margin: "10px 0 6px" }}>
                    <span
                      style={{
                        fontSize: "1.85rem",
                        fontWeight: 800,
                        color: hasPending
                          ? "var(--theme-color-900)"
                          : "var(--ms-text-main, #241A14)",
                        letterSpacing: "-0.025em",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatTaka(pendingVal, false)}
                    </span>
                  </div>

                  <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                    {hasPending ? "Partial application in review" : "No pending partial plans"}
                  </div>
                </div>
              </div>

              {/* QUICK ACTIONS STRIP */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                  gap: "10px",
                }}
              >
                {[
                  {
                    label: "Pay Fees",
                    sub: "View & settle dues",
                    icon: <CreditCard size={17} style={{ color: "var(--theme-color-900)" }} />,
                    onClick: () => setActiveTab("fees"),
                  },
                  {
                    label: "Top Up Wallet",
                    sub: "Add balance instantly",
                    icon: <Wallet size={17} style={{ color: "var(--theme-color-900)" }} />,
                    onClick: () => setShowTopUpModal(true),
                  },
                  {
                    label: "Donate",
                    sub: "Support student welfare",
                    icon: <HeartHandshake size={17} style={{ color: "var(--theme-color-900)" }} />,
                    onClick: () => setActiveTab("donation"),
                  },
                  {
                    label: "Transactions",
                    sub: "Receipts & history",
                    icon: <FileText size={17} style={{ color: "var(--theme-color-900)" }} />,
                    onClick: () => setActiveTab("transactions"),
                  },
                ].map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.onClick}
                    style={{
                      background: "var(--ms-surface, #FFFFFF)",
                      border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                      borderRadius: "12px",
                      padding: "12px 14px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      cursor: "pointer",
                      textAlign: "left",
                      boxShadow: "0 1px 2px rgba(0, 0, 0, 0.03)",
                      transition: "border-color 0.15s ease, transform 0.15s ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      <div
                        style={{
                          width: "34px",
                          height: "34px",
                          borderRadius: "9px",
                          background: "var(--theme-color-50, #FDF9F3)",
                          border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
                          display: "grid",
                          placeItems: "center",
                          flexShrink: 0,
                        }}
                      >
                        {action.icon}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: "0.85rem",
                            fontWeight: 700,
                            color: "var(--ms-text-main, #241A14)",
                            lineHeight: 1.2,
                          }}
                        >
                          {action.label}
                        </div>
                        <div
                          style={{
                            fontSize: "0.72rem",
                            color: "var(--ms-text-muted, #8C7A6A)",
                            marginTop: "2px",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {action.sub}
                        </div>
                      </div>
                    </div>
                    <ChevronRight
                      size={15}
                      style={{ color: "var(--ms-text-muted, #8C7A6A)", flexShrink: 0, opacity: 0.65 }}
                    />
                  </button>
                ))}
              </div>

              {/* INSTITUTIONAL NOTICES BANNER (compact when empty) */}
              {store.notifications.length === 0 ? (
                <div
                  style={{
                    background: "var(--ms-surface, #FFFFFF)",
                    border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                    borderRadius: "12px",
                    padding: "12px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "10px",
                    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.03)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                    <ShieldCheck
                      size={16}
                      style={{ color: "var(--theme-color-900)", flexShrink: 0 }}
                    />
                    <span
                      style={{
                        fontSize: "0.85rem",
                        fontWeight: 700,
                        color: "var(--ms-text-main, #241A14)",
                      }}
                    >
                      Institutional Notices &amp; Alerts
                    </span>
                    <span style={{ fontSize: "0.78rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                      No active notices · Verified by {institutionName}
                    </span>
                  </div>
                  <span
                    style={{
                      fontSize: "0.7rem",
                      fontWeight: 700,
                      color: "var(--ms-text-muted, #66564A)",
                      background: "var(--theme-color-50, #FDF9F3)",
                      border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                      padding: "2px 9px",
                      borderRadius: "999px",
                      whiteSpace: "nowrap",
                    }}
                  >
                    0 Active
                  </span>
                </div>
              ) : (
                <div
                  style={{
                    background: "var(--ms-surface, #FFFFFF)",
                    border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                    borderRadius: "14px",
                    padding: "14px 18px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <h3
                      style={{
                        margin: 0,
                        fontSize: "0.95rem",
                        fontWeight: 700,
                        color: "var(--ms-text-main, #241A14)",
                      }}
                    >
                      Institutional Notices &amp; Alerts
                    </h3>
                    <span style={{ fontSize: "0.72rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                      {store.notifications.length} Active
                    </span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {store.notifications.slice(0, 3).map((notif) => (
                      <div
                        key={notif.id}
                        style={{
                          padding: "10px 12px",
                          background: "var(--theme-color-50, #FDF9F3)",
                          borderRadius: "10px",
                          border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginBottom: "2px",
                            gap: "8px",
                          }}
                        >
                          <strong
                            style={{
                              fontSize: "0.84rem",
                              color: "var(--ms-text-main, #241A14)",
                            }}
                          >
                            {notif.title}
                          </strong>
                          <span
                            style={{
                              fontSize: "0.72rem",
                              color: "var(--ms-text-muted, #8C7A6A)",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {notif.date}
                          </span>
                        </div>
                        <p
                          style={{
                            margin: 0,
                            fontSize: "0.79rem",
                            color: "var(--ms-text-muted, #66564A)",
                          }}
                        >
                          {notif.message}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div
                    style={{
                      fontSize: "0.74rem",
                      color: "var(--ms-text-muted, #8C7A6A)",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    <ShieldCheck size={13} style={{ color: "var(--theme-color-900)" }} />
                    <span>
                      Official notices verified by{" "}
                      <strong style={{ color: "var(--ms-text-main, #241A14)" }}>
                        {institutionName}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {/* LEVEL 3: GROUPED FINTECH LEDGER CARDS */}
              <div className="ms-grid-2" style={{ gap: "16px", alignItems: "start" }}>
                {/* UPCOMING FEES & DUES */}
                <div
                  style={{
                    background: "var(--ms-surface, #FFFFFF)",
                    border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                    borderRadius: "16px",
                    overflow: "hidden",
                    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
                  }}
                >
                  <div
                    style={{
                      padding: "14px 18px",
                      borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.18))",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <h2
                      style={{
                        margin: 0,
                        fontSize: "0.98rem",
                        fontWeight: 700,
                        color: "var(--ms-text-main, #241A14)",
                      }}
                    >
                      Upcoming Fees &amp; Dues
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab("fees")}
                      style={{
                        background: "none",
                        border: "none",
                        color: "var(--theme-color-900)",
                        fontWeight: 700,
                        fontSize: "0.8rem",
                        cursor: "pointer",
                        padding: 0,
                      }}
                    >
                      View All →
                    </button>
                  </div>

                  {displayFees.length === 0 ? (
                    <div
                      style={{
                        padding: "26px 18px",
                        textAlign: "center",
                        fontSize: "0.84rem",
                        color: "var(--ms-text-muted, #8C7A6A)",
                      }}
                    >
                      No fee obligations assigned right now.
                    </div>
                  ) : (
                    <div>
                      {displayFees.slice(0, 4).map((fee, idx) => (
                        <div
                          key={fee.id}
                          style={{
                            padding: "13px 18px",
                            borderTop:
                              idx > 0
                                ? "1px solid var(--ms-border, rgba(196, 154, 108, 0.15))"
                                : "none",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "12px",
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <h4
                              style={{
                                margin: 0,
                                fontSize: "0.9rem",
                                fontWeight: 700,
                                color: "var(--ms-text-main, #241A14)",
                                textTransform: "capitalize",
                              }}
                            >
                              {fee.title}
                            </h4>
                            <span
                              style={{
                                fontSize: "0.75rem",
                                color: "var(--ms-text-muted, #66564A)",
                                marginTop: "2px",
                                display: "block",
                              }}
                            >
                              {(() => {
                                const feeRow = fee as unknown as Record<string, unknown>;
                                const dueDate = formatCompactDate(fee.dueDate || feeRow["due_date"]);
                                const paidDate = formatCompactDate(feeRow["paid_date"]);
                                if (fee.status === "paid") {
                                  return paidDate
                                    ? `Paid on ${paidDate}`
                                    : dueDate
                                      ? `Due: ${dueDate}`
                                      : "Settled";
                                }
                                return dueDate ? `Due: ${dueDate}` : "No due date";
                              })()}
                            </span>
                          </div>
                          <div style={{ textAlign: "right", flexShrink: 0 }}>
                            <p
                              style={{
                                margin: "0 0 4px",
                                fontSize: "0.95rem",
                                fontWeight: 800,
                                color: "var(--ms-text-main, #241A14)",
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {formatTaka(fee.approvedPartialAmount || fee.amount, false)}
                            </p>
                            <StatusBadge status={mapFeeStatus(fee.status)} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* RECENT ACTIVITY */}
                <div
                  style={{
                    background: "var(--ms-surface, #FFFFFF)",
                    border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                    borderRadius: "16px",
                    overflow: "hidden",
                    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
                  }}
                >
                  <div
                    style={{
                      padding: "14px 18px",
                      borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.18))",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <h2
                      style={{
                        margin: 0,
                        fontSize: "0.98rem",
                        fontWeight: 700,
                        color: "var(--ms-text-main, #241A14)",
                      }}
                    >
                      Recent Activity
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab("transactions")}
                      style={{
                        background: "none",
                        border: "none",
                        color: "var(--theme-color-900)",
                        fontWeight: 700,
                        fontSize: "0.8rem",
                        cursor: "pointer",
                        padding: 0,
                      }}
                    >
                      History →
                    </button>
                  </div>

                  {displayTxns.length === 0 ? (
                    <div
                      style={{
                        padding: "26px 18px",
                        textAlign: "center",
                        fontSize: "0.84rem",
                        color: "var(--ms-text-muted, #8C7A6A)",
                      }}
                    >
                      No recent transactions yet.
                    </div>
                  ) : (
                    <div>
                      {displayTxns.slice(0, 4).map((txn, idx) => (
                        <div
                          key={txn.id}
                          style={{
                            padding: "13px 18px",
                            borderTop:
                              idx > 0
                                ? "1px solid var(--ms-border, rgba(196, 154, 108, 0.15))"
                                : "none",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "12px",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "11px", minWidth: 0 }}>
                            <div
                              style={{
                                width: "34px",
                                height: "34px",
                                borderRadius: "9px",
                                background:
                                  txn.type === "donation"
                                    ? "rgba(247, 183, 51, 0.14)"
                                    : "rgba(211, 84, 0, 0.08)",
                                display: "grid",
                                placeItems: "center",
                                color: "var(--theme-color-900)",
                                flexShrink: 0,
                              }}
                            >
                              {txn.type === "donation" ? (
                                <HeartHandshake size={16} />
                              ) : (
                                <FileText size={16} />
                              )}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <h4
                                style={{
                                  margin: 0,
                                  fontSize: "0.88rem",
                                  fontWeight: 700,
                                  color: "var(--ms-text-main, #241A14)",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {txn.title}
                              </h4>
                              <span
                                style={{
                                  fontSize: "0.74rem",
                                  color: "var(--ms-text-muted, #66564A)",
                                  display: "block",
                                  marginTop: "2px",
                                }}
                              >
                                {(() => {
                                  const txnRow = txn as unknown as Record<string, unknown>;
                                  const dateText = formatCompactDate(
                                    txn.date || txnRow["occurred_at"] || txnRow["created_at"],
                                  );
                                  const methodText = String(
                                    txn.method ||
                                      txnRow["payment_method"] ||
                                      (txn.type === "donation" ? "Available Balance" : ""),
                                  ).trim();
                                  return [dateText, methodText].filter(Boolean).join(" • ");
                                })()}
                              </span>
                            </div>
                          </div>

                          <div style={{ textAlign: "right", flexShrink: 0 }}>
                            <p
                              style={{
                                margin: "0 0 4px",
                                fontSize: "0.94rem",
                                fontWeight: 800,
                                color: "var(--ms-text-main, #241A14)",
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {formatTaka(txn.amount, false)}
                            </p>
                            <button
                              type="button"
                              onClick={() => onOpenReceipt(txn)}
                              style={{
                                background: "var(--theme-color-50, #FDF9F3)",
                                border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
                                color: "var(--theme-color-900)",
                                fontSize: "0.7rem",
                                fontWeight: 700,
                                cursor: "pointer",
                                padding: "2px 8px",
                                borderRadius: "6px",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                              }}
                            >
                              <FileText size={11} /> Receipt
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

      {/* 2. FEES & DUES TAB */}

      {activeTab === "fees" &&
        (() => {
          // Dynamic metrics calculations

          const totalOutstanding = displayFees

            .filter((f) => f.status !== "paid")

            .reduce((acc, f) => acc + (f.approvedPartialAmount || f.amount), 0);

          const paidThisTerm = displayFees

            .filter((f) => f.status === "paid")

            .reduce((acc, f) => acc + f.originalAmount, 0);

          const upcomingFeesList = displayFees.filter(
            (f) => f.status === "due" || f.status === "partial_approved",
          );

          const upcomingCount = upcomingFeesList.length;

          const upcomingAmount = upcomingFeesList.reduce(
            (acc, f) => acc + (f.approvedPartialAmount || f.amount),

            0,
          );

          const overdueFeesList = displayFees.filter((f) => f.status === "overdue");

          const overdueCount = overdueFeesList.length;

          const overdueAmount = overdueFeesList.reduce((acc, f) => acc + f.amount, 0);

          const filterCounts = {
            all: displayFees.length,

            due: displayFees.filter((f) => f.status === "due").length,

            paid: displayFees.filter((f) => f.status === "paid").length,

            overdue: displayFees.filter((f) => f.status === "overdue").length,

            pending_partial: displayFees.filter((f) => f.status === "pending_partial").length,

            partial_approved: displayFees.filter((f) => f.status === "partial_approved").length,
          };

          const filteredFeesList = displayFees.filter((fee) => {
            if (feeFilter !== "all" && fee.status !== feeFilter) return false;

            if (feeCategoryFilter !== "all" && fee.category !== feeCategoryFilter) return false;

            if (feeSearchQuery.trim()) {
              const q = feeSearchQuery.toLowerCase();

              const matchTitle = fee.title.toLowerCase().includes(q);

              const matchCategory = fee.category.toLowerCase().includes(q);

              const matchDesc = fee.description.toLowerCase().includes(q);

              if (!matchTitle && !matchCategory && !matchDesc) return false;
            }

            return true;
          });

          const paidFeesHistory = displayFees.filter((f) => f.status === "paid");

          return (
            <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
              {/* PAGE TITLE & SUBTITLE */}

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  flexWrap: "wrap",
                  gap: "16px",
                }}
              >
                <div>
                  <h1
                    style={{
                      margin: 0,
                      fontSize: "1.65rem",
                      fontWeight: 800,
                      color: "#241A14",
                      letterSpacing: "-0.01em",
                    }}
                  >
                    Institutional Fees & Dues
                  </h1>

                  <p style={{ margin: "4px 0 0", fontSize: "0.92rem", color: "#66564A" }}>
                    Track what you owe, payment deadlines, past receipts, and approved partial
                    payment installment plans.
                  </p>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    background: "var(--theme-color-50)",
                    border: "1px solid rgba(196, 154, 108, 0.3)",
                    padding: "8px 14px",
                    borderRadius: "10px",
                    fontSize: "0.82rem",
                    color: "#66564A",
                  }}
                >
                  <ShieldCheck size={16} style={{ color: "var(--theme-color-900)" }} />

                  <span>
                    Fee Amounts Assigned by <strong>{store.studentProfile.institution}</strong>
                  </span>
                </div>
              </div>

              {/* SUMMARY CARDS (4 METRICS) */}

              <div className="ms-grid-4">
                {/* Card 1: Total Outstanding */}

                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid rgba(196, 154, 108, 0.3)",
                    borderRadius: "14px",
                    padding: "18px 20px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    boxShadow: "0 2px 8px rgba(36, 26, 20, 0.02)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.82rem",
                        fontWeight: 700,
                        color: "#66564A",
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                      }}
                    >
                      Total Outstanding
                    </span>

                    <div
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "8px",
                        background: "rgba(225, 29, 72, 0.1)",
                        display: "grid",
                        placeItems: "center",
                        color: "#BE123C",
                      }}
                    >
                      <AlertTriangle size={17} />
                    </div>
                  </div>

                  <div
                    style={{
                      fontSize: "1.6rem",
                      fontWeight: 800,
                      color: totalOutstanding > 0 ? "#BE123C" : "#047857",
                      fontFeatureSettings: "'tnum'",
                    }}
                  >
                    {formatTaka(totalOutstanding, false)}
                  </div>

                  <div style={{ fontSize: "0.78rem", color: "#8C7A6A" }}>
                    Remaining dues payable across all assigned items
                  </div>
                </div>

                {/* Card 2: Paid This Term */}

                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid rgba(196, 154, 108, 0.3)",
                    borderRadius: "14px",
                    padding: "18px 20px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    boxShadow: "0 2px 8px rgba(36, 26, 20, 0.02)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.82rem",
                        fontWeight: 700,
                        color: "#66564A",
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                      }}
                    >
                      Paid This Term
                    </span>

                    <div
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "8px",
                        background: "rgba(16, 185, 129, 0.12)",
                        display: "grid",
                        placeItems: "center",
                        color: "#047857",
                      }}
                    >
                      <CheckCircle2 size={17} />
                    </div>
                  </div>

                  <div
                    style={{
                      fontSize: "1.6rem",
                      fontWeight: 800,
                      color: "#047857",
                      fontFeatureSettings: "'tnum'",
                    }}
                  >
                    {formatTaka(paidThisTerm, false)}
                  </div>

                  <div style={{ fontSize: "0.78rem", color: "#8C7A6A" }}>
                    Total cleared institutional payments
                  </div>
                </div>

                {/* Card 3: Upcoming Fees */}

                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid rgba(196, 154, 108, 0.3)",
                    borderRadius: "14px",
                    padding: "18px 20px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    boxShadow: "0 2px 8px rgba(36, 26, 20, 0.02)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.82rem",
                        fontWeight: 700,
                        color: "#66564A",
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                      }}
                    >
                      Upcoming Fees
                    </span>

                    <div
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "8px",
                        background: "rgba(37, 99, 235, 0.1)",
                        display: "grid",
                        placeItems: "center",
                        color: "#2563EB",
                      }}
                    >
                      <Calendar size={17} />
                    </div>
                  </div>

                  <div
                    style={{
                      fontSize: "1.6rem",
                      fontWeight: 800,
                      color: "#241A14",
                      fontFeatureSettings: "'tnum'",
                    }}
                  >
                    {upcomingCount}{" "}
                    <span style={{ fontSize: "0.95rem", fontWeight: 600, color: "#66564A" }}>
                      ({formatTaka(upcomingAmount, false)})
                    </span>
                  </div>

                  <div style={{ fontSize: "0.78rem", color: "#8C7A6A" }}>Due in upcoming days</div>
                </div>

                {/* Card 4: Overdue Fees */}

                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid rgba(196, 154, 108, 0.3)",
                    borderRadius: "14px",
                    padding: "18px 20px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    boxShadow: "0 2px 8px rgba(36, 26, 20, 0.02)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.82rem",
                        fontWeight: 700,
                        color: "#66564A",
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                      }}
                    >
                      Overdue Dues
                    </span>

                    <div
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "8px",
                        background: "rgba(225, 29, 72, 0.15)",
                        display: "grid",
                        placeItems: "center",
                        color: "#BE123C",
                      }}
                    >
                      <AlertCircle size={17} />
                    </div>
                  </div>

                  <div
                    style={{
                      fontSize: "1.6rem",
                      fontWeight: 800,
                      color: overdueCount > 0 ? "#BE123C" : "#047857",
                      fontFeatureSettings: "'tnum'",
                    }}
                  >
                    {overdueCount}{" "}
                    <span style={{ fontSize: "0.95rem", fontWeight: 600, color: "#66564A" }}>
                      ({formatTaka(overdueAmount, false)})
                    </span>
                  </div>

                  <div
                    style={{
                      fontSize: "0.78rem",
                      color: overdueCount > 0 ? "#BE123C" : "#8C7A6A",
                      fontWeight: overdueCount > 0 ? 700 : 400,
                    }}
                  >
                    {overdueCount > 0 ? "Requires immediate resolution" : "No overdue items"}
                  </div>
                </div>
              </div>

              {/* FILTER & CONTROL TOOLBAR */}

              <div
                style={{
                  background: "#FFFFFF",
                  border: "1px solid rgba(196, 154, 108, 0.3)",
                  borderRadius: "14px",
                  padding: "16px 20px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "14px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "12px",
                  }}
                >
                  {/* Filter Pills */}

                  <div
                    style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}
                  >
                    {[
                      { id: "all", label: "All", count: filterCounts.all },

                      { id: "due", label: "Due", count: filterCounts.due },

                      { id: "paid", label: "Paid", count: filterCounts.paid },

                      { id: "overdue", label: "Overdue", count: filterCounts.overdue },

                      {
                        id: "pending_partial",
                        label: "Under Review",
                        count: filterCounts.pending_partial,
                      },

                      {
                        id: "partial_approved",
                        label: "Partial Approved",
                        count: filterCounts.partial_approved,
                      },
                    ].map((tab) => {
                      const isActive = feeFilter === tab.id;

                      return (
                        <button
                          key={tab.id}

                          type="button"

                          onClick={() =>
                            setFeeFilter(
                              tab.id as
                                | "all"
                                | "due"
                                | "paid"
                                | "overdue"
                                | "partial_approved"
                                | "pending_partial",
                            )
                          }

                          style={{
                            background: isActive
                              ? "var(--theme-color-900)"
                              : "var(--theme-color-50)",

                            color: isActive ? "#FFFFFF" : "#241A14",

                            border: isActive
                              ? "1px solid var(--theme-color-900)"
                              : "1px solid rgba(196, 154, 108, 0.3)",

                            padding: "6px 14px",

                            borderRadius: "999px",

                            fontSize: "0.82rem",

                            fontWeight: 700,

                            cursor: "pointer",

                            display: "inline-flex",

                            alignItems: "center",

                            gap: "6px",

                            transition: "all 0.15s ease",
                          }}
                        >
                          {tab.label}

                          <span
                            style={{
                              background: isActive
                                ? "rgba(255, 255, 255, 0.25)"
                                : "rgba(36, 26, 20, 0.08)",

                              padding: "2px 6px",

                              borderRadius: "999px",

                              fontSize: "0.74rem",
                            }}
                          >
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Search & Category Dropdown */}

                  <div
                    style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}
                  >
                    <div style={{ position: "relative", minWidth: "180px" }}>
                      <select
                        value={feeCategoryFilter}

                        onChange={(e) => setFeeCategoryFilter(e.target.value)}

                        style={{
                          width: "100%",

                          padding: "8px 12px",

                          background: "var(--theme-color-50)",

                          border: "1px solid rgba(196, 154, 108, 0.35)",

                          borderRadius: "10px",

                          color: "#241A14",

                          fontSize: "0.84rem",

                          fontWeight: 600,

                          outline: "none",

                          cursor: "pointer",
                        }}
                      >
                        <option value="all">All Categories</option>

                        <option value="Tuition">Tuition</option>

                        <option value="Lab & Tech">Lab & Tech</option>

                        <option value="Library">Library</option>

                        <option value="Exam">Exam</option>

                        <option value="Hostel">Hostel</option>

                        <option value="Transport">Transport</option>
                      </select>
                    </div>

                    <div style={{ position: "relative", minWidth: "220px" }}>
                      <Search
                        size={15}
                        style={{
                          position: "absolute",
                          left: "12px",
                          top: "50%",
                          transform: "translateY(-50%)",
                          color: "#8C7A6A",
                        }}
                      />

                      <input
                        type="text"

                        placeholder="Search fee title..."

                        value={feeSearchQuery}

                        onChange={(e) => setFeeSearchQuery(e.target.value)}

                        style={{
                          width: "100%",

                          padding: "8px 12px 8px 34px",

                          background: "var(--theme-color-50)",

                          border: "1px solid rgba(196, 154, 108, 0.35)",

                          borderRadius: "10px",

                          color: "#241A14",

                          fontSize: "0.84rem",

                          outline: "none",
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* FEE CARDS LISTING */}

              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                {filteredFeesList.length === 0 ? (
                  <div
                    style={{
                      background: "#FFFFFF",
                      border: "1px solid rgba(196, 154, 108, 0.3)",
                      borderRadius: "14px",
                      padding: "40px",
                      textAlign: "center",
                      color: "#66564A",
                    }}
                  >
                    <FileText size={38} style={{ color: "#8C7A6A", marginBottom: "10px" }} />

                    <h4 style={{ margin: "0 0 4px", color: "#241A14", fontSize: "1.1rem" }}>
                      No matching fee items found
                    </h4>

                    <p style={{ margin: 0, fontSize: "0.85rem" }}>
                      Try clearing search filters or selecting another fee tab.
                    </p>
                  </div>
                ) : (
                  filteredFeesList.map((fee) => {
                    const isPaid = fee.status === "paid";

                    const isPartialApproved = fee.status === "partial_approved";

                    const isPendingPartial = fee.status === "pending_partial";

                    const isOverdue = fee.status === "overdue";

                    return (
                      <div
                        key={fee.id}

                        style={{
                          background: "#FFFFFF",

                          border: isPartialApproved
                            ? "1.5.px solid #047857"
                            : isOverdue
                              ? "1.5px solid rgba(225, 29, 72, 0.4)"
                              : "1px solid rgba(196, 154, 108, 0.3)",

                          borderRadius: "14px",

                          padding: "20px",

                          display: "flex",

                          justifyContent: "space-between",

                          alignItems: "center",

                          flexWrap: "wrap",

                          gap: "18px",

                          boxShadow: "0 3px 10px rgba(36, 26, 20, 0.02)",

                          position: "relative",
                        }}
                      >
                        {/* Left Side Info */}

                        <div style={{ flex: "1 1 340px" }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "10px",
                              marginBottom: "6px",
                              flexWrap: "wrap",
                            }}
                          >
                            <h3
                              style={{
                                margin: 0,
                                fontSize: "1.1rem",
                                fontWeight: 700,
                                color: "#241A14",
                              }}
                            >
                              {fee.title}
                            </h3>

                            <StatusBadge status={mapFeeStatus(fee.status)} />

                            <span
                              style={{
                                background: "var(--theme-color-50)",

                                border: "1px solid rgba(196, 154, 108, 0.25)",

                                color: "#66564A",

                                padding: "2px 8px",

                                borderRadius: "6px",

                                fontSize: "0.75rem",

                                fontWeight: 600,
                              }}
                            >
                              {fee.category}
                            </span>
                          </div>

                          <p style={{ margin: "0 0 10px", fontSize: "0.88rem", color: "#66564A" }}>
                            {fee.description}
                          </p>

                          <div
                            style={{
                              display: "flex",
                              gap: "18px",
                              fontSize: "0.82rem",
                              color: "#8C7A6A",
                              flexWrap: "wrap",
                            }}
                          >
                            <span>
                              Issued:{" "}
                              <strong style={{ color: "#241A14" }}>
                                {fee.issuedDate || "2026-08-15"}
                              </strong>
                            </span>

                            <span>
                              Deadline:{" "}
                              <strong style={{ color: isOverdue ? "#BE123C" : "#241A14" }}>
                                {fee.dueDate}
                              </strong>
                            </span>
                          </div>

                          {/* Approved Partial Banner */}

                          {isPartialApproved && (
                            <div
                              style={{
                                marginTop: "12px",

                                background: "rgba(16, 185, 129, 0.1)",

                                border: "1px solid rgba(16, 185, 129, 0.3)",

                                borderRadius: "10px",

                                padding: "8px 12px",

                                fontSize: "0.82rem",

                                color: "#047857",

                                display: "flex",

                                alignItems: "center",

                                gap: "8px",
                              }}
                            >
                              <CheckCircle2 size={16} />

                              <span>
                                <strong>Partial Payment Approved:</strong> Pay approved installment
                                of{" "}
                                <strong>{formatTaka(fee.approvedPartialAmount || 0, false)}</strong>{" "}
                                (Remaining:{" "}
                                {formatTaka(
                                  (fee.originalAmount || 0) - (fee.approvedPartialAmount || 0),
                                  false,
                                )}
                                )
                              </span>
                            </div>
                          )}

                          {/* Under Review Banner */}

                          {isPendingPartial && (
                            <div
                              style={{
                                marginTop: "12px",

                                background: "rgba(247, 183, 51, 0.12)",

                                border: "1px solid rgba(247, 183, 51, 0.4)",

                                borderRadius: "10px",

                                padding: "8px 12px",

                                fontSize: "0.82rem",

                                color: "#9A6600",

                                display: "flex",

                                alignItems: "center",

                                gap: "8px",
                              }}
                            >
                              <Clock size={16} />

                              <span>
                                <strong>Under Admin Review:</strong> Your application for partial
                                payment is currently being processed.
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Right Side Amounts & Actions */}

                        <div
                          style={{
                            textAlign: "right",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-end",
                            gap: "12px",
                          }}
                        >
                          <div>
                            {isPartialApproved ? (
                              <div>
                                <span
                                  style={{
                                    textDecoration: "line-through",
                                    color: "#8C7A6A",
                                    fontSize: "0.85rem",
                                    marginRight: "8px",
                                  }}
                                >
                                  {formatTaka(fee.originalAmount ?? fee.amount, false)}
                                </span>

                                <span
                                  style={{
                                    fontSize: "1.4rem",
                                    fontWeight: 800,
                                    color: "#047857",
                                    fontFeatureSettings: "'tnum'",
                                  }}
                                >
                                  {formatTaka(fee.approvedPartialAmount || fee.amount, false)}
                                </span>
                              </div>
                            ) : isPaid ? (
                              <div>
                                <span
                                  style={{
                                    fontSize: "1.35rem",
                                    fontWeight: 800,
                                    color: "#047857",
                                    fontFeatureSettings: "'tnum'",
                                  }}
                                >
                                  {formatTaka(fee.originalAmount ?? fee.amount, false)}
                                </span>

                                <div
                                  style={{ fontSize: "0.78rem", color: "#047857", fontWeight: 700 }}
                                >
                                  Paid on {fee.paidDate || "Sep 12, 2026"}
                                </div>
                              </div>
                            ) : (
                              <span
                                style={{
                                  fontSize: "1.4rem",
                                  fontWeight: 800,
                                  color: isOverdue ? "#BE123C" : "#241A14",
                                  fontFeatureSettings: "'tnum'",
                                }}
                              >
                                {formatTaka(fee.amount ?? fee.originalAmount, false)}
                              </span>
                            )}
                          </div>

                          {/* Action Buttons */}

                          <div
                            style={{
                              display: "flex",
                              gap: "8px",
                              flexWrap: "wrap",
                              justifyContent: "flex-end",
                            }}
                          >
                            {/* View Details Button */}

                            <button
                              type="button"

                              onClick={() => setSelectedDetailFee(fee)}

                              style={{
                                background: "var(--theme-color-50)",

                                color: "#241A14",

                                border: "1px solid rgba(196, 154, 108, 0.4)",

                                padding: "8px 14px",

                                borderRadius: "10px",

                                fontSize: "0.82rem",

                                fontWeight: 600,

                                cursor: "pointer",

                                display: "inline-flex",

                                alignItems: "center",

                                gap: "5px",
                              }}
                            >
                              <Info size={14} /> Detail Info
                            </button>

                            {isPaid ? (
                              <button
                                type="button"

                                onClick={() => {
                                  const matchingTxn = displayTxns.find(
                                    (t) => t.feeId === fee.id || t.title === fee.title,
                                  ) || {
                                    id: "TXN-" + Math.floor(10000 + Math.random() * 90000),

                                    title: fee.title,

                                    date: fee.paidDate || "2026-09-12 02:15 PM",

                                    amount: fee.originalAmount,

                                    type: "fee" as const,

                                    status: "Success" as const,

                                    method: "bKash Mobile Banking",

                                    referenceId: "BK-904821",

                                    receiptNumber: "REC-982104",
                                  };

                                  onOpenReceipt(matchingTxn);
                                }}

                                style={{
                                  background: "rgba(16, 185, 129, 0.12)",

                                  color: "#047857",

                                  border: "1px solid rgba(16, 185, 129, 0.3)",

                                  padding: "8px 14px",

                                  borderRadius: "10px",

                                  fontSize: "0.82rem",

                                  fontWeight: 700,

                                  cursor: "pointer",

                                  display: "inline-flex",

                                  alignItems: "center",

                                  gap: "6px",
                                }}
                              >
                                View Receipt 🧾
                              </button>
                            ) : (
                              <>
                                {!isPendingPartial && !isPartialApproved && (
                                  <button
                                    type="button"

                                    onClick={() => setSelectedPartialFee(fee)}

                                    style={{
                                      background: "var(--theme-color-50)",

                                      color: "var(--theme-color-900)",

                                      border: "1px solid rgba(211, 84, 0, 0.4)",

                                      padding: "8px 14px",

                                      borderRadius: "10px",

                                      fontSize: "0.82rem",

                                      fontWeight: 700,

                                      cursor: "pointer",
                                    }}
                                  >
                                    Apply Partial Payment
                                  </button>
                                )}

                                <button
                                  type="button"

                                  className="ms-btn-primary"

                                  onClick={() => setSelectedPayFee(fee)}

                                  style={{
                                    background: "var(--theme-color-900)",

                                    color: "#FFFFFF",

                                    padding: "8px 16px",

                                    borderRadius: "10px",

                                    fontSize: "0.85rem",

                                    fontWeight: 700,

                                    cursor: "pointer",
                                  }}
                                >
                                  Pay {isPartialApproved ? "Approved Amount" : "Full Amount"}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* SUBMITTED PARTIAL PAYMENT APPLICATIONS TRACK RECORD */}

              {partialApplications.length > 0 && (
                <div
                  className="mobile-paid-fees"
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid rgba(196, 154, 108, 0.3)",
                    borderRadius: "14px",
                    padding: "20px",
                  }}
                >
                  <h3
                    style={{
                      margin: "0 0 14px",
                      fontSize: "1.1rem",
                      fontWeight: 700,
                      color: "#241A14",
                    }}
                  >
                    Submitted Partial Payment Applications Log
                  </h3>

                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    {partialApplications.map((app) => (
                      <div
                        key={app.id}
                        style={{
                          padding: "14px",
                          background: "var(--theme-color-50)",
                          borderRadius: "10px",
                          border: "1px solid rgba(196, 154, 108, 0.2)",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "8px",
                          }}
                        >
                          <div>
                            <span
                              style={{ fontWeight: 700, color: "#241A14", fontSize: "0.92rem" }}
                            >
                              Application {app.id} — {app.feeTitle}
                            </span>

                            <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "#66564A" }}>
                              Requested: {formatTaka(app.requestedAmount, false)} (Original:{" "}
                              {formatTaka(app.originalAmount ?? app.requestedAmount, false)}) • Submitted {app.submittedAt}
                            </p>
                          </div>

                          <StatusBadge
                            status={
                              app.status.startsWith("approved")
                                ? "approved"
                                : app.status.startsWith("rejected")
                                  ? "rejected"
                                  : "under_review"
                            }
                          />
                        </div>

                        <div
                          style={{
                            marginTop: "8px",
                            fontSize: "0.78rem",
                            color: "#66564A",
                            display: "flex",
                            gap: "14px",
                            flexWrap: "wrap",
                          }}
                        >
                          <span>Reason: "{app.reason}"</span>

                          <span>
                            Guardian:{" "}
                            <strong>
                              {app.guardianName} ({app.guardianPhone})
                            </strong>
                          </span>

                          <span>
                            AI Signature Match:{" "}
                            <strong style={{ color: "#047857" }}>
                              {app.aiMatchScore}% Similarity
                            </strong>
                          </span>
                        </div>
                        {app.status === "approved_head" && app.newDeadline && (
                          <div
                            style={{
                              marginTop: 10,
                              padding: "9px 11px",
                              borderRadius: 8,
                              background: "rgba(4,120,87,.07)",
                              color: "#047857",
                              fontSize: ".8rem",
                              fontWeight: 700,
                            }}
                          >
                            {app.approvalSource === "ai_guardian_signature"
                              ? "Automatically approved after guardian verification."
                              : app.approvalSource === "admin_exception"
                                ? "Approved directly by your institution Admin."
                                : "Approved by your institution."}{" "}
                            Full payment due by {app.newDeadline} ({app.settlementDays ?? 14} days).
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* PAST PAID FEES SECTION */}

              {paidFeesHistory.length > 0 && (
                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid rgba(196, 154, 108, 0.3)",
                    borderRadius: "14px",
                    padding: "20px",
                  }}
                >
                  <h3
                    style={{
                      margin: "0 0 14px",
                      fontSize: "1.1rem",
                      fontWeight: 700,
                      color: "#241A14",
                    }}
                  >
                    Past Paid Fees Archive
                  </h3>

                  <div style={{ overflowX: "auto" }}>
                    <table
                      style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.86rem" }}
                    >
                      <thead>
                        <tr
                          style={{
                            background: "var(--theme-color-50)",
                            textAlign: "left",
                            color: "#66564A",
                            borderBottom: "1px solid rgba(196, 154, 108, 0.3)",
                          }}
                        >
                          <th style={{ padding: "10px 14px", fontWeight: 700 }}>Fee Title</th>

                          <th style={{ padding: "10px 14px", fontWeight: 700 }}>Category</th>

                          <th style={{ padding: "10px 14px", fontWeight: 700 }}>Payment Date</th>

                          <th style={{ padding: "10px 14px", fontWeight: 700 }}>Amount Paid</th>

                          <th style={{ padding: "10px 14px", fontWeight: 700 }}>Action</th>
                        </tr>
                      </thead>

                      <tbody>
                        {paidFeesHistory.map((pf) => (
                          <tr
                            key={pf.id}
                            style={{ borderBottom: "1px solid rgba(196, 154, 108, 0.2)" }}
                          >
                            <td style={{ padding: "12px 14px", fontWeight: 700, color: "#241A14" }}>
                              {pf.title}
                            </td>

                            <td style={{ padding: "12px 14px", color: "#66564A" }}>
                              {pf.category}
                            </td>

                            <td style={{ padding: "12px 14px", color: "#66564A" }}>
                              {pf.paidDate || "2026-09-12"}
                            </td>

                            <td style={{ padding: "12px 14px", fontWeight: 800, color: "#047857" }}>
                              {formatTaka(pf.originalAmount, false)}
                            </td>

                            <td style={{ padding: "12px 14px" }}>
                              <button
                                type="button"

                                onClick={() => {
                                  const matchingTxn = displayTxns.find(
                                    (t) => t.feeId === pf.id || t.title === pf.title,
                                  ) || {
                                    id: "TXN-" + Math.floor(10000 + Math.random() * 90000),

                                    title: pf.title,

                                    date: pf.paidDate || "2026-09-12 02:15 PM",

                                    amount: pf.originalAmount,

                                    type: "fee" as const,

                                    status: "Success" as const,

                                    method: "bKash Mobile Banking",

                                    referenceId: "BK-904821",

                                    receiptNumber: "REC-982104",
                                  };

                                  onOpenReceipt(matchingTxn);
                                }}

                                style={{
                                  background: "none",
                                  border: "none",
                                  color: "var(--theme-color-900)",
                                  fontWeight: 700,
                                  fontSize: "0.82rem",
                                  cursor: "pointer",
                                  padding: 0,
                                }}
                              >
                                Download Receipt 🧾
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

      {activeTab === "donation" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          {/* HEADER */}

          <div
            className="mobile-impact-header"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              flexWrap: "wrap",
              gap: "16px",
            }}
          >
            <div>
              <div
                style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "4px" }}
              >
                <h1 style={{ margin: 0, fontSize: "1.6rem", fontWeight: 800, color: "#241A14" }}>
                  Student Welfare & Social Impact Fund
                </h1>

                <span
                  style={{
                    fontSize: "0.74rem",
                    background: "rgba(16, 185, 129, 0.12)",
                    color: "#047857",
                    border: "1px solid rgba(16, 185, 129, 0.3)",
                    padding: "3px 10px",
                    borderRadius: "999px",
                    fontWeight: 700,
                  }}
                >
                  ● Peer-to-Peer Tuition Assistance
                </span>
              </div>

              <p style={{ margin: 0, fontSize: "0.9rem", color: "#66564A" }}>
                Demonstration welfare fund supporting underprivileged peer tuition. Formula:{" "}
                <strong>৳100 Donated = 1 Impact Point</strong>.
              </p>
            </div>

            <div
              className="mobile-impact-points"
              style={{
                background: "var(--theme-color-50)",
                border: "1px solid rgba(196, 154, 108, 0.4)",
                padding: "10px 18px",
                borderRadius: "14px",
                textAlign: "right",
              }}
            >
              <span
                style={{
                  fontSize: "0.74rem",
                  color: "#8C7A6A",
                  fontWeight: 700,
                  textTransform: "uppercase",
                }}
              >
                My Impact Points
              </span>

              <div
                style={{
                  fontSize: "1.5rem",
                  fontWeight: 800,
                  color: "var(--theme-color-900)",
                  margin: "2px 0 0",
                }}
              >
                {displayDonationPoints} Pts
              </div>
            </div>
          </div>

          {/* 5-TIER MULTI-LEVEL RANKING DOSSIER */}

          <div
            style={{
              background: "#FFFFFF",
              border: "1px solid rgba(196, 154, 108, 0.3)",
              borderRadius: "16px",
              padding: "20px",
            }}
          >
            <div
              style={{
                fontSize: "0.78rem",
                fontWeight: 800,
                color: "#241A14",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                marginBottom: "14px",
                display: "flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <Award size={16} style={{ color: "var(--theme-color-900)" }} /> Institutional Impact
              Standing (5 Tiers)
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: "12px",
              }}
            >
              <div
                style={{
                  background: "var(--theme-color-50)",
                  border: "1px solid rgba(196, 154, 108, 0.25)",
                  borderRadius: "12px",
                  padding: "14px",
                }}
              >
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    color: "#8C7A6A",
                    textTransform: "uppercase",
                  }}
                >
                  Class Rank
                </span>

                <h3
                  style={{
                    fontSize: "1.6rem",
                    fontWeight: 800,
                    color: "#241A14",
                    margin: "4px 0 2px",
                  }}
                >
                  #{isDemoUser ? store.donations.rankClass : currentUserRank}
                </h3>

                <span
                  style={{ fontSize: "0.76rem", color: "var(--theme-color-900)", fontWeight: 700 }}
                >
                  CSE 1st Year
                </span>
              </div>

              <div
                style={{
                  background: "var(--theme-color-50)",
                  border: "1px solid rgba(196, 154, 108, 0.25)",
                  borderRadius: "12px",
                  padding: "14px",
                }}
              >
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    color: "#8C7A6A",
                    textTransform: "uppercase",
                  }}
                >
                  Section Rank
                </span>

                <h3
                  style={{
                    fontSize: "1.6rem",
                    fontWeight: 800,
                    color: "#241A14",
                    margin: "4px 0 2px",
                  }}
                >
                  #2
                </h3>

                <span style={{ fontSize: "0.76rem", color: "#66564A", fontWeight: 700 }}>
                  Section A Cohort
                </span>
              </div>

              <div
                style={{
                  background: "var(--theme-color-50)",
                  border: "1px solid rgba(196, 154, 108, 0.25)",
                  borderRadius: "12px",
                  padding: "14px",
                }}
              >
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    color: "#8C7A6A",
                    textTransform: "uppercase",
                  }}
                >
                  Department Rank
                </span>

                <h3
                  style={{
                    fontSize: "1.6rem",
                    fontWeight: 800,
                    color: "#241A14",
                    margin: "4px 0 2px",
                  }}
                >
                  #{store.donations.rankDept}
                </h3>

                <span style={{ fontSize: "0.76rem", color: "#66564A", fontWeight: 700 }}>
                  CSE Dept Overall
                </span>
              </div>

              <div
                style={{
                  background: "var(--theme-color-50)",
                  border: "1px solid rgba(196, 154, 108, 0.25)",
                  borderRadius: "12px",
                  padding: "14px",
                }}
              >
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    color: "#8C7A6A",
                    textTransform: "uppercase",
                  }}
                >
                  Institution Rank
                </span>

                <h3
                  style={{
                    fontSize: "1.6rem",
                    fontWeight: 800,
                    color: "#241A14",
                    margin: "4px 0 2px",
                  }}
                >
                  #{store.donations.rankInstitution}
                </h3>

                <span style={{ fontSize: "0.76rem", color: "#66564A", fontWeight: 700 }}>
                  Dhaka City College
                </span>
              </div>

              <div
                style={{
                  background: "var(--theme-color-50)",
                  border: "1.5px solid rgba(211, 84, 0, 0.3)",
                  borderRadius: "12px",
                  padding: "14px",
                }}
              >
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    color: "var(--theme-color-900)",
                    textTransform: "uppercase",
                  }}
                >
                  Nationwide Rank
                </span>

                <h3
                  style={{
                    fontSize: "1.6rem",
                    fontWeight: 800,
                    color: "#241A14",
                    margin: "4px 0 2px",
                  }}
                >
                  #{store.donations.rankNational}
                </h3>

                <span style={{ fontSize: "0.76rem", color: "#047857", fontWeight: 700 }}>
                  Bangladesh Overall
                </span>
              </div>
            </div>
          </div>

          <div
            className="mobile-contribution-flow"
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px" }}
          >
            {/* DONATION FORM & PRESET AMOUNTS */}

            <div
              style={{
                background: "#FFFFFF",
                border: "1px solid rgba(196, 154, 108, 0.3)",
                borderRadius: "16px",
                padding: "20px",
              }}
            >
              <h3
                style={{ margin: "0 0 4px", fontSize: "1.1rem", fontWeight: 700, color: "#241A14" }}
              >
                Make a Welfare Contribution
              </h3>

              <p style={{ margin: "0 0 16px", fontSize: "0.84rem", color: "#66564A" }}>
                Select a preset contribution amount or enter a custom amount.
              </p>

              {donationFeedback && (
                <div
                  style={{
                    background: "rgba(16, 185, 129, 0.12)",
                    border: "1px solid rgba(16, 185, 129, 0.3)",
                    padding: "10px 14px",
                    borderRadius: "10px",
                    color: "#047857",
                    fontSize: "0.85rem",
                    marginBottom: "14px",
                    fontWeight: 600,
                  }}
                >
                  {donationFeedback}
                </div>
              )}

              <form
                onSubmit={handleDonationSubmit}
                style={{ display: "flex", flexDirection: "column", gap: "16px" }}
              >
                {/* PRESET AMOUNT CHIPS */}

                <div>
                  <label
                    style={{
                      fontSize: "0.82rem",
                      fontWeight: 700,
                      color: "#241A14",
                      display: "block",
                      marginBottom: "8px",
                    }}
                  >
                    Select Preset Amount:
                  </label>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    {[100, 200, 500, 1000].map((preset) => (
                      <button
                        key={preset}

                        type="button"

                        onClick={() => setDonationAmount(preset)}

                        style={{
                          background:
                            donationAmount === preset
                              ? "var(--theme-color-900)"
                              : "var(--theme-color-50)",

                          color: donationAmount === preset ? "#FFFFFF" : "#241A14",

                          border:
                            donationAmount === preset
                              ? "1px solid var(--theme-color-900)"
                              : "1px solid rgba(196, 154, 108, 0.35)",

                          padding: "8px 16px",

                          borderRadius: "10px",

                          fontSize: "0.9rem",

                          fontWeight: 700,

                          cursor: "pointer",

                          transition: "all 0.15s ease",
                        }}
                      >
                        ৳{preset}
                      </button>
                    ))}

                    <button
                      type="button"

                      onClick={() => setDonationAmount(1500)}

                      style={{
                        background:
                          donationAmount > 1000
                            ? "var(--theme-color-900)"
                            : "var(--theme-color-50)",

                        color: donationAmount > 1000 ? "#FFFFFF" : "#241A14",

                        border:
                          donationAmount > 1000
                            ? "1px solid var(--theme-color-900)"
                            : "1px solid rgba(196, 154, 108, 0.35)",

                        padding: "8px 16px",

                        borderRadius: "10px",

                        fontSize: "0.9rem",

                        fontWeight: 700,

                        cursor: "pointer",
                      }}
                    >
                      Custom Amount
                    </button>
                  </div>
                </div>

                {/* AMOUNT INPUT FIELD */}

                <div>
                  <label
                    style={{
                      fontSize: "0.82rem",
                      fontWeight: 700,
                      color: "#241A14",
                      display: "block",
                      marginBottom: "6px",
                    }}
                  >
                    Contribution Amount (৳)
                  </label>

                  <input
                    type="number"

                    min="100"

                    step="50"

                    value={donationAmount}

                    onChange={(e) => setDonationAmount(Number(e.target.value))}

                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      background: "var(--theme-color-50)",
                      border: "1px solid rgba(196, 154, 108, 0.4)",
                      borderRadius: "10px",
                      color: "#241A14",
                      outline: "none",
                      fontSize: "1.1rem",
                      fontWeight: 800,
                    }}
                  />

                  <div
                    style={{
                      fontSize: "0.78rem",
                      color: "#66564A",
                      marginTop: "4px",
                      display: "flex",
                      justifyContent: "space-between",
                    }}
                  >
                    <span>
                      Calculated Award:{" "}
                      <strong style={{ color: "var(--theme-color-900)" }}>
                        {Math.floor(donationAmount / 100)} Impact Points
                      </strong>
                    </span>

                    <span>Ratio: ৳100 = 1 Point</span>
                  </div>
                </div>

                {/* PAYMENT SOURCE (DIRECT WALLET DEDUCTION) */}

                <div
                  style={{
                    background: "var(--theme-color-50)",
                    border:
                      !isDemoUser && donationAmount > displayBalances.availableBalance
                        ? "1px solid rgba(185, 28, 28, 0.35)"
                        : "1px solid rgba(196, 154, 108, 0.4)",
                    borderRadius: "10px",
                    padding: "12px 14px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "12px",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#241A14" }}>
                        Payment Source: Available Balance (Primary Wallet)
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#66564A", marginTop: "2px" }}>
                        Current balance:{" "}
                        <strong style={{ color: "#241A14" }}>
                          {formatTaka(displayBalances.availableBalance, false)}
                        </strong>
                        {Number.isFinite(donationAmount) &&
                          donationAmount >= 10 &&
                          displayBalances.availableBalance >= donationAmount && (
                            <>
                              {" · "}After donation:{" "}
                              <strong style={{ color: "#047857" }}>
                                {formatTaka(
                                  displayBalances.availableBalance - donationAmount,
                                  false,
                                )}
                              </strong>
                            </>
                          )}
                      </div>
                    </div>

                    {!isDemoUser && donationAmount > displayBalances.availableBalance && (
                      <button
                        type="button"
                        onClick={() => setShowTopUpModal(true)}
                        style={{
                          padding: "7px 12px",
                          borderRadius: "8px",
                          border: "none",
                          background: "var(--theme-color-900)",
                          color: "#FFFFFF",
                          fontSize: "0.78rem",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        Top Up Wallet
                      </button>
                    )}
                  </div>

                  {!isDemoUser && donationAmount > displayBalances.availableBalance && (
                    <div
                      style={{
                        marginTop: "8px",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: "#B91C1C",
                      }}
                    >
                      Insufficient available balance. Top up your wallet to donate{" "}
                      {formatTaka(donationAmount, false)}.
                    </div>
                  )}
                </div>

                {donationError && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: "rgba(185, 28, 28, 0.08)",
                      border: "1px solid rgba(185, 28, 28, 0.25)",
                      color: "#B91C1C",
                      fontSize: "0.82rem",
                      fontWeight: 600,
                    }}
                  >
                    {donationError}
                  </div>
                )}

                <button
                  type="submit"
                  className="ms-btn-primary"
                  disabled={
                    isDonating ||
                    !Number.isFinite(donationAmount) ||
                    donationAmount < 10 ||
                    (!isDemoUser && donationAmount > displayBalances.availableBalance)
                  }
                  style={{
                    background: "var(--theme-color-900)",
                    color: "#FFFFFF",
                    padding: "12px",
                    borderRadius: "10px",
                    fontSize: "0.92rem",
                    fontWeight: 700,
                    marginTop: "4px",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "8px",
                    opacity:
                      isDonating ||
                      !Number.isFinite(donationAmount) ||
                      donationAmount < 10 ||
                      (!isDemoUser && donationAmount > displayBalances.availableBalance)
                        ? 0.55
                        : 1,
                    cursor:
                      isDonating ||
                      !Number.isFinite(donationAmount) ||
                      donationAmount < 10 ||
                      (!isDemoUser && donationAmount > displayBalances.availableBalance)
                        ? "not-allowed"
                        : "pointer",
                  }}
                >
                  {isDonating ? (
                    <>
                      <Loader2 size={18} className="animate-spin" /> Processing...
                    </>
                  ) : (
                    <>
                      <HeartHandshake size={18} /> Confirm Contribution of{" "}
                      {formatTaka(donationAmount, false)}
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* TOP CONTRIBUTORS LEADERBOARD (REAL-TIME FLIP ANIMATED) */}
            <AnimatedLeaderboard
              entries={leaderboardEntries}
              title="Department Top Contributors"
              badgeText={
                store.currentSessionUser?.institutionName || "Dhaka City College CSE"
              }
            />
          </div>
        </div>
      )}

      {/* 4. TRANSACTIONS & RECEIPTS TAB */}

      {activeTab === "transactions" &&
        (() => {
          type NormalizedTxn = {
            raw: Transaction;
            id: string;
            refDisplay: string;
            receiptNumber: string | null;
            title: string;
            dateLabel: string;
            timeLabel: string;
            dateSearchText: string;
            category: "fee" | "wallet" | "donation" | "refund";
            methodLabel: string;
            amount: number;
            status: "completed" | "pending" | "failed" | "refunded";
          };

          const formatMethodLabel = (rawMethod: string): string => {
            const m = rawMethod.trim().toLowerCase();
            if (!m) return "Neo Wallet";
            if (m.includes("moneybag")) return "Moneybag";
            if (m.includes("ssl")) return "SSLCommerz";
            if (m.includes("bkash")) return "bKash";
            if (m.includes("nagad")) return "Nagad";
            if (m.includes("rocket")) return "Rocket";
            if (m.includes("wallet")) return "Neo Wallet";
            if (m.includes("card") || m.includes("visa") || m.includes("master")) return "Card";
            return rawMethod.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
          };

          const normalizedTxns: NormalizedTxn[] = displayTxns.map((t) => {
            const rec = t as unknown as Record<string, unknown>;
            const rawId = String(rec["id"] ?? "");
            const receiptNum =
              (typeof rec["receiptNumber"] === "string" && rec["receiptNumber"].trim()) ||
              (typeof rec["receipt_number"] === "string" && rec["receipt_number"].trim()) ||
              null;
            const rawTitle = String(rec["title"] ?? "Institutional Transaction").trim();
            const rawStatus = String(rec["status"] ?? "completed").trim().toLowerCase();
            const status: NormalizedTxn["status"] =
              rawStatus === "refunded"
                ? "refunded"
                : rawStatus === "pending" || rawStatus === "processing"
                  ? "pending"
                  : rawStatus === "failed" || rawStatus === "cancelled" || rawStatus === "declined"
                    ? "failed"
                    : "completed";

            const rawType = String(rec["type"] ?? "").trim().toLowerCase();
            const rawKind = String(rec["kind"] ?? "").trim().toLowerCase();
            const titleLower = rawTitle.toLowerCase();
            const category: NormalizedTxn["category"] =
              status === "refunded" || rawType === "refund" || rawKind === "refund"
                ? "refund"
                : rawType === "wallet" ||
                    rawType === "topup" ||
                    rawType === "top_up" ||
                    rawType === "credit" ||
                    rawKind === "topup" ||
                    rawKind === "wallet_topup" ||
                    titleLower.includes("top-up") ||
                    titleLower.includes("top up") ||
                    titleLower.includes("topup")
                  ? "wallet"
                  : rawType === "donation" ||
                      rawKind === "donation" ||
                      titleLower.includes("donation") ||
                      titleLower.includes("welfare")
                    ? "donation"
                    : "fee";

            const rawDateValue =
              (typeof rec["date"] === "string" && rec["date"].trim()) ||
              (typeof rec["occurred_at"] === "string" && rec["occurred_at"].trim()) ||
              (typeof rec["created_at"] === "string" && rec["created_at"].trim()) ||
              "";
            let dateLabel = "—";
            let timeLabel = "";
            if (rawDateValue) {
              const parsed = new Date(rawDateValue);
              if (!Number.isNaN(parsed.getTime())) {
                dateLabel = parsed.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                });
                timeLabel = parsed.toLocaleTimeString("en-US", {
                  hour: "numeric",
                  minute: "2-digit",
                });
              } else {
                dateLabel = rawDateValue;
              }
            }

            const rawMethod =
              (typeof rec["method"] === "string" && rec["method"].trim()) ||
              (typeof rec["payment_method"] === "string" && rec["payment_method"].trim()) ||
              (typeof rec["gateway"] === "string" && rec["gateway"].trim()) ||
              (category === "wallet" ? "Moneybag" : "Neo Wallet");

            const isUuid =
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);
            const refDisplay =
              receiptNum ||
              (isUuid ? `TXN-${rawId.slice(0, 8).toUpperCase()}` : rawId || "TXN-RECORD");

            return {
              raw: t,
              id: rawId,
              refDisplay,
              receiptNumber: receiptNum,
              title: rawTitle,
              dateLabel,
              timeLabel,
              dateSearchText: `${dateLabel} ${timeLabel} ${rawDateValue}`.toLowerCase(),
              category,
              methodLabel: formatMethodLabel(rawMethod),
              amount: Number(rec["amount"] ?? 0),
              status,
            };
          });

          const filteredTxns = normalizedTxns.filter((t) => {
            if (txnFilter === "paid" && !(t.status === "completed" && t.category === "fee")) {
              return false;
            }
            if (txnFilter === "wallet" && t.category !== "wallet") return false;
            if (txnFilter === "pending" && t.status !== "pending") return false;
            if (txnFilter === "failed" && t.status !== "failed") return false;
            if (txnFilter === "refunded" && !(t.status === "refunded" || t.category === "refund")) {
              return false;
            }
            if (txnFilter === "donation" && t.category !== "donation") return false;

            if (txnSearchQuery.trim()) {
              const q = txnSearchQuery.toLowerCase().trim();
              const hay = [
                t.id,
                t.refDisplay,
                t.receiptNumber ?? "",
                t.title,
                t.dateSearchText,
                t.methodLabel,
                t.category,
                t.status,
                String(t.amount),
                formatTaka(t.amount, false),
              ]
                .join(" ")
                .toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          const totalTxns = normalizedTxns.length;
          const totalSettled = normalizedTxns
            .filter((t) => t.status === "completed")
            .reduce((sum, t) => sum + t.amount, 0);
          const totalRefunded = normalizedTxns
            .filter((t) => t.status === "refunded" || t.category === "refund")
            .reduce((sum, t) => sum + t.amount, 0);
          const totalPending = normalizedTxns.filter((t) => t.status === "pending").length;

          const categoryMeta: Record<
            NormalizedTxn["category"],
            { label: string; bg: string; color: string; border: string }
          > = {
            fee: {
              label: "Fee Payment",
              bg: "rgba(211, 84, 0, 0.1)",
              color: "#B45309",
              border: "rgba(211, 84, 0, 0.25)",
            },
            wallet: {
              label: "Wallet Top-Up",
              bg: "rgba(16, 185, 129, 0.1)",
              color: "#047857",
              border: "rgba(16, 185, 129, 0.28)",
            },
            donation: {
              label: "Donation",
              bg: "rgba(124, 58, 237, 0.1)",
              color: "#6D28D9",
              border: "rgba(124, 58, 237, 0.25)",
            },
            refund: {
              label: "Refund",
              bg: "rgba(37, 99, 235, 0.1)",
              color: "#1D4ED8",
              border: "rgba(37, 99, 235, 0.25)",
            },
          };

          const kpiCardStyle: React.CSSProperties = {
            background: "var(--ms-surface, #FFFFFF)",
            border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
            borderRadius: "16px",
            padding: "18px 20px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: "10px",
            boxShadow: "0 1px 2px rgba(24, 18, 14, 0.04)",
          };

          return (
            <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
              <style>{`
                .neo-txn-row { transition: background 120ms ease; }
                .neo-txn-row:hover { background: rgba(211, 84, 0, 0.03); }
              `}</style>

              {/* EXECUTIVE PAGE HEADER */}
              <div
                style={{
                  background: "var(--ms-surface, #FFFFFF)",
                  border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
                  borderRadius: "16px",
                  padding: "20px 22px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "16px",
                  boxShadow: "0 1px 2px rgba(24, 18, 14, 0.04)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "14px", minWidth: 0 }}>
                  <div
                    style={{
                      width: 46,
                      height: 46,
                      flexShrink: 0,
                      borderRadius: 13,
                      display: "grid",
                      placeItems: "center",
                      background: "var(--theme-transparent, rgba(211, 84, 0, 0.1))",
                      color: "var(--theme-color-900, #D35400)",
                      border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
                    }}
                  >
                    <Receipt size={22} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h1
                      style={{
                        margin: 0,
                        fontSize: "1.35rem",
                        fontWeight: 800,
                        color: "var(--ms-text-main, #241A14)",
                        letterSpacing: "-0.02em",
                        lineHeight: 1.2,
                      }}
                    >
                      Transaction History &amp; Digital Receipts
                    </h1>
                    <p
                      style={{
                        margin: "4px 0 0",
                        fontSize: "0.84rem",
                        color: "var(--ms-text-muted, #66564A)",
                        lineHeight: 1.4,
                      }}
                    >
                      Real-time ledger of fee payments, wallet top-ups, welfare donations, and
                      verified official PDF receipts.
                    </p>
                  </div>
                </div>

                <span
                  style={{
                    fontSize: "0.78rem",
                    background: "rgba(16, 185, 129, 0.09)",
                    border: "1px solid rgba(16, 185, 129, 0.28)",
                    padding: "7px 14px",
                    borderRadius: "999px",
                    fontWeight: 700,
                    color: "#047857",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    whiteSpace: "nowrap",
                  }}
                >
                  <ShieldCheck size={15} /> Verified Audit Ledger
                </span>
              </div>

              {/* METRIC SUMMARY CARDS */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: "14px",
                }}
              >
                <div style={kpiCardStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        color: "var(--ms-text-muted, #66564A)",
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                      }}
                    >
                      Total Logged
                    </span>
                    <span
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 9,
                        display: "grid",
                        placeItems: "center",
                        background: "rgba(37, 99, 235, 0.1)",
                        color: "#1D4ED8",
                      }}
                    >
                      <FileText size={16} />
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: "1.65rem",
                      fontWeight: 800,
                      color: "var(--ms-text-main, #241A14)",
                      fontVariantNumeric: "tabular-nums",
                      lineHeight: 1.1,
                    }}
                  >
                    {totalTxns} Record{totalTxns !== 1 ? "s" : ""}
                  </div>
                  <span style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)" }}>
                    Across fees, top-ups &amp; donations
                  </span>
                </div>

                <div style={kpiCardStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        color: "var(--ms-text-muted, #66564A)",
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                      }}
                    >
                      Total Settled
                    </span>
                    <span
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 9,
                        display: "grid",
                        placeItems: "center",
                        background: "rgba(16, 185, 129, 0.12)",
                        color: "#047857",
                      }}
                    >
                      <CheckCircle2 size={16} />
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: "1.65rem",
                      fontWeight: 800,
                      color: "#047857",
                      fontVariantNumeric: "tabular-nums",
                      lineHeight: 1.1,
                    }}
                  >
                    {formatTaka(totalSettled, false)}
                  </div>
                  <span style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)" }}>
                    {normalizedTxns.filter((t) => t.status === "completed").length} completed
                    transaction(s)
                  </span>
                </div>

                <div style={kpiCardStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        color: "var(--ms-text-muted, #66564A)",
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                      }}
                    >
                      Total Refunded
                    </span>
                    <span
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 9,
                        display: "grid",
                        placeItems: "center",
                        background: "var(--theme-transparent, rgba(211, 84, 0, 0.1))",
                        color: "var(--theme-color-900, #D35400)",
                      }}
                    >
                      <Wallet size={16} />
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: "1.65rem",
                      fontWeight: 800,
                      color:
                        totalRefunded > 0
                          ? "var(--theme-color-900, #D35400)"
                          : "var(--ms-text-main, #241A14)",
                      fontVariantNumeric: "tabular-nums",
                      lineHeight: 1.1,
                    }}
                  >
                    {formatTaka(totalRefunded, false)}
                  </div>
                  <span style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)" }}>
                    {totalRefunded > 0 ? "Credited back to account" : "No refunds issued"}
                  </span>
                </div>

                <div style={kpiCardStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        color: "var(--ms-text-muted, #66564A)",
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                      }}
                    >
                      Pending
                    </span>
                    <span
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 9,
                        display: "grid",
                        placeItems: "center",
                        background:
                          totalPending > 0
                            ? "rgba(245, 158, 11, 0.14)"
                            : "rgba(16, 185, 129, 0.1)",
                        color: totalPending > 0 ? "#B45309" : "#047857",
                      }}
                    >
                      <Clock size={16} />
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: "1.65rem",
                      fontWeight: 800,
                      color: totalPending > 0 ? "#B45309" : "var(--ms-text-main, #241A14)",
                      fontVariantNumeric: "tabular-nums",
                      lineHeight: 1.1,
                    }}
                  >
                    {totalPending} Item{totalPending !== 1 ? "s" : ""}
                  </div>
                  <span style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)" }}>
                    {totalPending > 0 ? "Awaiting gateway settlement" : "All transactions settled"}
                  </span>
                </div>
              </div>

              {/* FILTER PILLS & MULTI-FIELD SEARCH BAR */}
              <div
                style={{
                  background: "var(--ms-surface, #FFFFFF)",
                  border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
                  borderRadius: "16px",
                  padding: "14px 18px",
                  boxShadow: "0 1px 2px rgba(24, 18, 14, 0.04)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "12px",
                  }}
                >
                  {/* FILTER PILLS */}
                  <div
                    style={{ display: "flex", gap: "7px", flexWrap: "wrap", alignItems: "center" }}
                  >
                    {(
                      [
                        { id: "all", label: "All", count: normalizedTxns.length },
                        {
                          id: "paid",
                          label: "Fee Payments",
                          count: normalizedTxns.filter(
                            (t) => t.status === "completed" && t.category === "fee",
                          ).length,
                        },
                        {
                          id: "wallet",
                          label: "Wallet Top-Ups",
                          count: normalizedTxns.filter((t) => t.category === "wallet").length,
                        },
                        {
                          id: "donation",
                          label: "Donations",
                          count: normalizedTxns.filter((t) => t.category === "donation").length,
                        },
                        {
                          id: "pending",
                          label: "Pending",
                          count: totalPending,
                        },
                        {
                          id: "refunded",
                          label: "Refunded",
                          count: normalizedTxns.filter(
                            (t) => t.status === "refunded" || t.category === "refund",
                          ).length,
                        },
                        {
                          id: "failed",
                          label: "Failed",
                          count: normalizedTxns.filter((t) => t.status === "failed").length,
                        },
                      ] as const
                    ).map((filterTab) => {
                      const isActive = txnFilter === filterTab.id;
                      const isMutedZero = !isActive && filterTab.count === 0;
                      return (
                        <button
                          key={filterTab.id}
                          type="button"
                          onClick={() => setTxnFilter(filterTab.id)}
                          style={{
                            background: isActive
                              ? "var(--theme-color-900, #D35400)"
                              : "var(--ms-bg-subtle, rgba(120, 113, 108, 0.06))",
                            color: isActive
                              ? "#FFFFFF"
                              : isMutedZero
                                ? "var(--ms-text-muted, #8C7A6A)"
                                : "var(--ms-text-main, #241A14)",
                            border: isActive
                              ? "1px solid var(--theme-color-900, #D35400)"
                              : "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                            padding: "6px 12px",
                            borderRadius: "999px",
                            fontSize: "0.78rem",
                            fontWeight: 700,
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            transition: "all 0.15s ease",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {filterTab.label}
                          <span
                            style={{
                              background: isActive
                                ? "rgba(255, 255, 255, 0.22)"
                                : "rgba(36, 26, 20, 0.07)",
                              padding: "1px 6px",
                              borderRadius: "999px",
                              fontSize: "0.71rem",
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {filterTab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* MULTI-FIELD SEARCH BAR */}
                  <div
                    style={{
                      position: "relative",
                      minWidth: "240px",
                      flex: "1 1 260px",
                      maxWidth: "360px",
                    }}
                  >
                    <Search
                      size={15}
                      style={{
                        position: "absolute",
                        left: "12px",
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--ms-text-muted, #8C7A6A)",
                      }}
                    />
                    <input
                      type="text"
                      placeholder="Search by ref, title, method, or amount..."
                      value={txnSearchQuery}
                      onChange={(e) => setTxnSearchQuery(e.target.value)}
                      style={{
                        width: "100%",
                        height: "38px",
                        boxSizing: "border-box",
                        padding: "0 32px 0 36px",
                        background: "var(--ms-surface, #FFFFFF)",
                        border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.38))",
                        borderRadius: "10px",
                        color: "var(--ms-text-main, #241A14)",
                        fontSize: "0.82rem",
                        outline: "none",
                      }}
                    />
                    {txnSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setTxnSearchQuery("")}
                        aria-label="Clear search"
                        style={{
                          position: "absolute",
                          right: "8px",
                          top: "50%",
                          transform: "translateY(-50%)",
                          background: "none",
                          border: "none",
                          color: "var(--ms-text-muted, #8C7A6A)",
                          cursor: "pointer",
                          display: "grid",
                          placeItems: "center",
                        }}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* TRANSACTIONS TABLE LISTING */}
              <div
                className="mobile-transactions-table"
                style={{
                  background: "var(--ms-surface, #FFFFFF)",
                  border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
                  borderRadius: "16px",
                  overflow: "hidden",
                  boxShadow: "0 1px 2px rgba(24, 18, 14, 0.04)",
                }}
              >
                {filteredTxns.length === 0 ? (
                  <div style={{ padding: "52px 20px", textAlign: "center", color: "var(--ms-text-muted, #66564A)" }}>
                    <FileText size={38} style={{ color: "#8C7A6A", marginBottom: "10px", opacity: 0.7 }} />
                    <h4 style={{ margin: "0 0 6px", color: "var(--ms-text-main, #241A14)", fontSize: "1.05rem" }}>
                      No matching transactions found
                    </h4>
                    <p style={{ margin: 0, fontSize: "0.84rem" }}>
                      Try clearing your search or switching to another filter tab.
                    </p>
                  </div>
                ) : (
                  <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
                    <table
                      style={{
                        width: "100%",
                        minWidth: "820px",
                        borderCollapse: "collapse",
                        fontSize: "0.85rem",
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            background: "var(--ms-bg-subtle, rgba(196, 154, 108, 0.08))",
                            textAlign: "left",
                            color: "var(--ms-text-muted, #66564A)",
                            borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.26))",
                            fontSize: "0.72rem",
                            textTransform: "uppercase",
                            letterSpacing: "0.05em",
                          }}
                        >
                          <th style={{ padding: "13px 16px", fontWeight: 800, whiteSpace: "nowrap" }}>
                            Reference
                          </th>
                          <th style={{ padding: "13px 16px", fontWeight: 800, whiteSpace: "nowrap" }}>
                            Date &amp; Time
                          </th>
                          <th style={{ padding: "13px 16px", fontWeight: 800, whiteSpace: "nowrap" }}>
                            Description
                          </th>
                          <th style={{ padding: "13px 16px", fontWeight: 800, whiteSpace: "nowrap" }}>
                            Type
                          </th>
                          <th style={{ padding: "13px 16px", fontWeight: 800, whiteSpace: "nowrap" }}>
                            Method
                          </th>
                          <th
                            style={{
                              padding: "13px 16px",
                              fontWeight: 800,
                              whiteSpace: "nowrap",
                              textAlign: "right",
                            }}
                          >
                            Amount
                          </th>
                          <th style={{ padding: "13px 16px", fontWeight: 800, whiteSpace: "nowrap" }}>
                            Status
                          </th>
                          <th
                            style={{
                              padding: "13px 16px",
                              fontWeight: 800,
                              whiteSpace: "nowrap",
                              textAlign: "right",
                            }}
                          >
                            Actions
                          </th>
                        </tr>
                      </thead>

                      <tbody>
                        {filteredTxns.map((item) => {
                          const cat = categoryMeta[item.category];
                          const isCredit = item.category === "wallet" || item.category === "refund";
                          const statusBadgeType =
                            item.status === "completed"
                              ? "paid"
                              : item.status === "pending"
                                ? "pending"
                                : item.status === "failed"
                                  ? "failed"
                                  : "approved";
                          const statusLabel =
                            item.status === "completed"
                              ? "Completed"
                              : item.status === "pending"
                                ? "Pending"
                                : item.status === "failed"
                                  ? "Failed"
                                  : "Refunded";

                          return (
                            <tr
                              key={item.id}
                              className="neo-txn-row"
                              style={{
                                borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.18))",
                              }}
                            >
                              {/* Reference */}
                              <td
                                style={{
                                  padding: "14px 16px",
                                  whiteSpace: "nowrap",
                                }}
                                title={item.id}
                              >
                                <span
                                  style={{
                                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                                    fontSize: "0.78rem",
                                    fontWeight: 700,
                                    color: "var(--theme-color-900, #D35400)",
                                    background: "var(--theme-transparent, rgba(211, 84, 0, 0.08))",
                                    padding: "4px 8px",
                                    borderRadius: "6px",
                                  }}
                                >
                                  {item.refDisplay}
                                </span>
                              </td>

                              {/* Date & Time */}
                              <td style={{ padding: "14px 16px", whiteSpace: "nowrap" }}>
                                <div
                                  style={{
                                    fontWeight: 600,
                                    color: "var(--ms-text-main, #241A14)",
                                    fontSize: "0.82rem",
                                  }}
                                >
                                  {item.dateLabel}
                                </div>
                                {item.timeLabel && (
                                  <div
                                    style={{
                                      fontSize: "0.73rem",
                                      color: "var(--ms-text-muted, #8C7A6A)",
                                      marginTop: "1px",
                                    }}
                                  >
                                    {item.timeLabel}
                                  </div>
                                )}
                              </td>

                              {/* Description */}
                              <td style={{ padding: "14px 16px" }}>
                                <div
                                  style={{
                                    fontWeight: 700,
                                    color: "var(--ms-text-main, #241A14)",
                                    lineHeight: 1.3,
                                  }}
                                >
                                  {item.title}
                                </div>
                              </td>

                              {/* Type Pill */}
                              <td style={{ padding: "14px 16px", whiteSpace: "nowrap" }}>
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    background: cat.bg,
                                    border: `1px solid ${cat.border}`,
                                    color: cat.color,
                                    padding: "3px 10px",
                                    borderRadius: "999px",
                                    fontSize: "0.74rem",
                                    fontWeight: 700,
                                  }}
                                >
                                  {cat.label}
                                </span>
                              </td>

                              {/* Payment Method */}
                              <td
                                style={{
                                  padding: "14px 16px",
                                  color: "var(--ms-text-muted, #66564A)",
                                  fontWeight: 600,
                                  fontSize: "0.82rem",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {item.methodLabel}
                              </td>

                              {/* Amount */}
                              <td
                                style={{
                                  padding: "14px 16px",
                                  fontWeight: 800,
                                  textAlign: "right",
                                  whiteSpace: "nowrap",
                                  color: isCredit
                                    ? "#047857"
                                    : "var(--ms-text-main, #241A14)",
                                  fontVariantNumeric: "tabular-nums",
                                }}
                              >
                                {isCredit ? "+" : ""}
                                {formatTaka(item.amount, false)}
                              </td>

                              {/* Status Badge */}
                              <td style={{ padding: "14px 16px", whiteSpace: "nowrap" }}>
                                <StatusBadge
                                  status={statusBadgeType}
                                  customLabel={statusLabel}
                                />
                              </td>

                              {/* Actions */}
                              <td
                                style={{
                                  padding: "14px 16px",
                                  textAlign: "right",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <div
                                  style={{
                                    display: "inline-flex",
                                    gap: "6px",
                                    alignItems: "center",
                                    justifyContent: "flex-end",
                                  }}
                                >
                                  <button
                                    type="button"
                                    onClick={() => setSelectedDetailTxn(item.raw)}
                                    style={{
                                      background: "transparent",
                                      color: "var(--ms-text-main, #241A14)",
                                      border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.38))",
                                      padding: "6px 11px",
                                      borderRadius: "8px",
                                      fontSize: "0.78rem",
                                      fontWeight: 700,
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "5px",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    <Info size={13} /> Detail
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => onOpenReceipt(item.raw)}
                                    style={{
                                      background: "rgba(16, 185, 129, 0.1)",
                                      color: "#047857",
                                      border: "1px solid rgba(16, 185, 129, 0.3)",
                                      padding: "6px 11px",
                                      borderRadius: "8px",
                                      fontSize: "0.78rem",
                                      fontWeight: 700,
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "5px",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    <FileText size={13} /> Receipt
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

      {/* PARTIAL PAYMENT APPLICATION MODAL — with AI Plan Analysis */}
      {selectedPartialFee && (
        <div
          className="ms-modal-overlay"
          style={{ zIndex: 500 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedPartialFee(null);
              setPartialSubmitMsg(null);
              setPartialFieldErrors({});
              setDocVerificationResult(null);
            }
          }}
        >
          <div
            ref={partialModalScrollRef}
            className="ms-modal"
            style={{ maxWidth: "640px", maxHeight: "90vh", overflowY: "auto" }}
          >
            {/* Header */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "16px",
                paddingBottom: "14px",
                borderBottom: "1px solid rgba(196,154,108,0.25)",
              }}
            >
              <div>
                <h3 style={{ margin: 0, color: "#241A14", fontSize: "1.15rem", fontWeight: 800 }}>
                  Apply for Partial Payment
                </h3>
                <p style={{ margin: "3px 0 0", fontSize: "0.78rem", color: "#8C7A6A" }}>
                  {selectedPartialFee.title} · Full amount:{" "}
                  <strong style={{ color: "var(--theme-color-900)" }}>
                    {formatTaka(selectedPartialFee.amount, false)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedPartialFee(null);
                  setPartialSubmitMsg(null);
                  setPartialFieldErrors({});
                  setDocVerificationResult(null);
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "#66564A",
                  cursor: "pointer",
                  minWidth: "44px",
                  minHeight: "44px",
                  display: "grid",
                  placeItems: "center",
                  borderRadius: "8px",
                }}
                aria-label="Close modal"
              >
                <X size={20} />
              </button>
            </div>

            {/* Success/Error message */}
            {partialSubmitMsg && (
              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: "10px",
                  marginBottom: "14px",
                  fontSize: "0.85rem",
                  background: partialSubmitMsg.ok ? "rgba(16,185,129,0.1)" : "rgba(185,28,28,0.08)",
                  border: `1px solid ${partialSubmitMsg.ok ? "rgba(16,185,129,0.3)" : "rgba(185,28,28,0.2)"}`,
                  color: partialSubmitMsg.ok ? "#047857" : "#B91C1C",
                  lineHeight: 1.5,
                }}
              >
                {partialSubmitMsg.text}
              </div>
            )}

            <form
              onSubmit={handlePartialSubmit}
              noValidate
              style={{ display: "flex", flexDirection: "column", gap: "14px" }}
            >
              {/* Phase 47: Profile-only NID check (no upload directly inside modal) */}
              {loadingIdentityDoc ? (
                <div
                  style={{
                    padding: "12px 14px",
                    borderRadius: 12,
                    border: "1px solid rgba(196,154,108,0.3)",
                    background: "var(--theme-color-50)",
                    fontSize: "0.82rem",
                    color: "#66564A",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Loader2 size={15} className="animate-spin" />
                  Checking your profile NID verification…
                </div>
              ) : !studentIdentityDocument ? (
                <div
                  role="alert"
                  style={{
                    padding: "16px",
                    borderRadius: 12,
                    border: "1.5px solid rgba(185, 28, 28, 0.35)",
                    background: "rgba(185, 28, 28, 0.06)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                  }}
                >
                  <div style={{ display: "flex", gap: 9, alignItems: "flex-start" }}>
                    <AlertCircle size={18} style={{ color: "#B91C1C", flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong style={{ display: "block", fontSize: "0.9rem", color: "#B91C1C" }}>
                        Add your NID in Profile first
                      </strong>
                      <p style={{ margin: "3px 0 0", fontSize: "0.79rem", color: "#66564A", lineHeight: 1.5 }}>
                        Please go to your <strong>Account &amp; Profile</strong> page and upload a
                        clear front &amp; back PDF or photo of your NID. Gemini AI will verify your
                        name and remember your father&apos;s and mother&apos;s names automatically.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPartialFee(null);
                      setPartialSubmitMsg(null);
                      setActiveTab("account");
                    }}
                    style={{
                      alignSelf: "flex-start",
                      background: "var(--theme-color-900, #D35400)",
                      color: "#FFFFFF",
                      border: "none",
                      borderRadius: 10,
                      padding: "9px 16px",
                      fontSize: "0.82rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    Go to Profile &amp; Add NID <ChevronRight size={15} />
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    padding: "11px 14px",
                    borderRadius: 12,
                    border: "1px solid rgba(4, 120, 87, 0.3)",
                    background: "rgba(4, 120, 87, 0.07)",
                    fontSize: "0.8rem",
                    color: "#047857",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
                    <CheckCircle2 size={15} />
                    Profile NID Verified
                    {studentIdentityDocument.nidVerifiedName
                      ? ` · ${studentIdentityDocument.nidVerifiedName}`
                      : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPartialFee(null);
                      setActiveTab("account");
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#047857",
                      textDecoration: "underline",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      padding: 0,
                    }}
                  >
                    Update in Profile
                  </button>
                </div>
              )}

              {/* Amount */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <div>
                  <label
                    style={{
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      color: "#241A14",
                      display: "block",
                      marginBottom: "5px",
                    }}
                  >
                    Requested Amount (৳)
                  </label>
                  <input
                    ref={partialAmountInputRef}
                    type="number"
                    min={100}
                    max={selectedPartialFee.amount - 100}
                    value={partialRequestedAmount}
                    onChange={(e) => {
                      setPartialRequestedAmount(Number(e.target.value));
                      if (partialFieldErrors.amount) {
                        clearPartialFieldError("amount");
                      }
                    }}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      background: partialFieldErrors.amount
                        ? "rgba(185,28,28,0.05)"
                        : "var(--theme-color-50)",
                      border: partialFieldErrors.amount
                        ? "1.5px solid #B91C1C"
                        : "1px solid rgba(196,154,108,0.4)",
                      borderRadius: "10px",
                      color: "#241A14",
                      outline: "none",
                      fontWeight: 700,
                      boxSizing: "border-box",
                    }}
                  />
                  {partialFieldErrors.amount && (
                    <p
                      role="alert"
                      style={{
                        margin: "4px 0 0",
                        fontSize: "0.73rem",
                        fontWeight: 700,
                        color: "#B91C1C",
                      }}
                    >
                      {partialFieldErrors.amount}
                    </p>
                  )}
                </div>
                <div>
                  <label
                    style={{
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      color: "#241A14",
                      display: "block",
                      marginBottom: "5px",
                    }}
                  >
                    Remaining (auto)
                  </label>
                  <div
                    style={{
                      padding: "9px 12px",
                      background: "rgba(211,84,0,0.06)",
                      border: "1px solid rgba(211,84,0,0.2)",
                      borderRadius: "10px",
                      color: "var(--theme-color-900)",
                      fontWeight: 700,
                    }}
                  >
                    {formatTaka(
                      Math.max(0, selectedPartialFee.amount - partialRequestedAmount),
                      false,
                    )}
                  </div>
                </div>
              </div>

              <fieldset
                style={{ border: "1px solid rgba(196,154,108,.4)", borderRadius: 12, padding: 12 }}
              >
                <legend style={{ padding: "0 6px", fontSize: ".82rem", fontWeight: 800 }}>
                  Select Guardian
                </legend>
                <div style={{ display: "grid", gap: 8, fontSize: ".82rem" }}>
                  <label
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      padding: "8px 10px",
                      borderRadius: 9,
                      border:
                        guardianApprovalMode === "guardian_signature" &&
                        guardianRelation === "father"
                          ? "1.5px solid var(--theme-color-900)"
                          : "1px solid rgba(196,154,108,.28)",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="radio"
                      name="guardian-approval-mode"
                      checked={
                        guardianApprovalMode === "guardian_signature" &&
                        guardianRelation === "father"
                      }
                      onChange={() => {
                        setGuardianApprovalMode("guardian_signature");
                        setGuardianRelation("father");
                        setGuardianName(studentIdentityDocument?.fatherName || "");
                        setDocVerificationResult(null);
                      }}
                    />
                    <span>
                      <strong>Father:</strong>{" "}
                      {studentIdentityDocument?.fatherName || "Add NID in Profile to auto-fill"}
                    </span>
                  </label>
                  <label
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      padding: "8px 10px",
                      borderRadius: 9,
                      border:
                        guardianApprovalMode === "guardian_signature" &&
                        guardianRelation === "mother"
                          ? "1.5px solid var(--theme-color-900)"
                          : "1px solid rgba(196,154,108,.28)",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="radio"
                      name="guardian-approval-mode"
                      checked={
                        guardianApprovalMode === "guardian_signature" &&
                        guardianRelation === "mother"
                      }
                      onChange={() => {
                        setGuardianApprovalMode("guardian_signature");
                        setGuardianRelation("mother");
                        setGuardianName(studentIdentityDocument?.motherName || "");
                        setDocVerificationResult(null);
                      }}
                    />
                    <span>
                      <strong>Mother:</strong>{" "}
                      {studentIdentityDocument?.motherName || "Add NID in Profile to auto-fill"}
                    </span>
                  </label>
                  <label
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      padding: "8px 10px",
                      borderRadius: 9,
                      border:
                        guardianApprovalMode === "admin_exception"
                          ? "1.5px solid var(--theme-color-900)"
                          : "1px solid rgba(196,154,108,.28)",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="radio"
                      name="guardian-approval-mode"
                      checked={guardianApprovalMode === "admin_exception"}
                      onChange={() => {
                        setGuardianApprovalMode("admin_exception");
                        setGuardianName("");
                        setDocVerificationResult(null);
                      }}
                    />
                    <span>
                      <strong>Other Guardian</strong> (if parents are unavailable — Admin manual
                      approval)
                    </span>
                  </label>
                </div>
              </fieldset>

              {guardianApprovalMode === "guardian_signature" ? (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <div>
                    <label
                      style={{
                        fontSize: ".8rem",
                        fontWeight: 700,
                        display: "block",
                        marginBottom: 5,
                      }}
                    >
                      Selected {guardianRelation === "father" ? "Father" : "Mother"} Name
                    </label>
                    <input
                      ref={guardianNameInputRef}
                      type="text"
                      value={guardianName}
                      onChange={(event) => {
                        setGuardianName(event.target.value);
                        setDocVerificationResult(null);
                        if (partialFieldErrors.guardianName) {
                          clearPartialFieldError("guardianName");
                        }
                      }}
                      readOnly={Boolean(
                        guardianRelation === "father"
                          ? studentIdentityDocument?.fatherName
                          : studentIdentityDocument?.motherName,
                      )}
                      maxLength={160}
                      placeholder="Auto-filled from your NID"
                      style={{
                        width: "100%",
                        padding: "9px 12px",
                        background: partialFieldErrors.guardianName
                          ? "rgba(185,28,28,0.05)"
                          : "var(--theme-color-50)",
                        border: partialFieldErrors.guardianName
                          ? "1.5px solid #B91C1C"
                          : "1px solid rgba(196,154,108,.4)",
                        borderRadius: 10,
                        color: "#241A14",
                        fontWeight: 700,
                        boxSizing: "border-box",
                      }}
                    />
                    {partialFieldErrors.guardianName && (
                      <p
                        role="alert"
                        style={{
                          margin: "4px 0 0",
                          fontSize: "0.73rem",
                          fontWeight: 700,
                          color: "#B91C1C",
                        }}
                      >
                        {partialFieldErrors.guardianName}
                      </p>
                    )}
                  </div>
                  <div>
                    <label
                      style={{
                        fontSize: ".8rem",
                        fontWeight: 700,
                        display: "block",
                        marginBottom: 5,
                      }}
                    >
                      Guardian Phone <span style={{ color: "var(--theme-color-900)" }}>*</span>
                    </label>
                    <input
                      ref={guardianPhoneInputRef}
                      type="tel"
                      value={guardianPhone}
                      onChange={(event) => {
                        setGuardianPhone(event.target.value);
                        if (partialFieldErrors.guardianPhone) {
                          clearPartialFieldError("guardianPhone");
                        }
                      }}
                      maxLength={40}
                      placeholder="+880 1X-XXXXXXXX"
                      style={{
                        width: "100%",
                        padding: "9px 12px",
                        background: partialFieldErrors.guardianPhone
                          ? "rgba(185,28,28,0.05)"
                          : "var(--theme-color-50)",
                        border: partialFieldErrors.guardianPhone
                          ? "1.5px solid #B91C1C"
                          : "1px solid rgba(196,154,108,.4)",
                        borderRadius: 10,
                        color: "#241A14",
                        boxSizing: "border-box",
                      }}
                    />
                    {partialFieldErrors.guardianPhone && (
                      <p
                        role="alert"
                        style={{
                          margin: "4px 0 0",
                          fontSize: "0.73rem",
                          fontWeight: 700,
                          color: "#B91C1C",
                        }}
                      >
                        {partialFieldErrors.guardianPhone}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                    <div>
                      <label
                        style={{
                          fontSize: ".8rem",
                          fontWeight: 700,
                          display: "block",
                          marginBottom: 5,
                        }}
                      >
                        Other Guardian Name <span style={{ color: "#B91C1C" }}>*</span>
                      </label>
                      <input
                        ref={guardianNameInputRef}
                        type="text"
                        value={guardianName}
                        onChange={(event) => {
                          setGuardianName(event.target.value);
                          if (partialFieldErrors.guardianName) {
                            clearPartialFieldError("guardianName");
                          }
                        }}
                        maxLength={160}
                        placeholder="Full name"
                        style={{
                          width: "100%",
                          padding: "9px 12px",
                          background: partialFieldErrors.guardianName
                            ? "rgba(185,28,28,0.05)"
                            : "var(--theme-color-50)",
                          border: partialFieldErrors.guardianName
                            ? "1.5px solid #B91C1C"
                            : "1px solid rgba(196,154,108,.4)",
                          borderRadius: 10,
                          color: "#241A14",
                          boxSizing: "border-box",
                        }}
                      />
                      {partialFieldErrors.guardianName && (
                        <p
                          role="alert"
                          style={{
                            margin: "4px 0 0",
                            fontSize: "0.73rem",
                            fontWeight: 700,
                            color: "#B91C1C",
                          }}
                        >
                          {partialFieldErrors.guardianName}
                        </p>
                      )}
                    </div>
                    <div>
                      <label
                        style={{
                          fontSize: ".8rem",
                          fontWeight: 700,
                          display: "block",
                          marginBottom: 5,
                        }}
                      >
                        Guardian Phone <span style={{ color: "#B91C1C" }}>*</span>
                      </label>
                      <input
                        ref={guardianPhoneInputRef}
                        type="tel"
                        value={guardianPhone}
                        onChange={(event) => {
                          setGuardianPhone(event.target.value);
                          if (partialFieldErrors.guardianPhone) {
                            clearPartialFieldError("guardianPhone");
                          }
                        }}
                        maxLength={40}
                        placeholder="+880 1X-XXXXXXXX"
                        style={{
                          width: "100%",
                          padding: "9px 12px",
                          background: partialFieldErrors.guardianPhone
                            ? "rgba(185,28,28,0.05)"
                            : "var(--theme-color-50)",
                          border: partialFieldErrors.guardianPhone
                            ? "1.5px solid #B91C1C"
                            : "1px solid rgba(196,154,108,.4)",
                          borderRadius: 10,
                          color: "#241A14",
                          boxSizing: "border-box",
                        }}
                      />
                      {partialFieldErrors.guardianPhone && (
                        <p
                          role="alert"
                          style={{
                            margin: "4px 0 0",
                            fontSize: "0.73rem",
                            fontWeight: 700,
                            color: "#B91C1C",
                          }}
                        >
                          {partialFieldErrors.guardianPhone}
                        </p>
                      )}
                    </div>
                  </div>
                  <div>
                    <label
                      style={{
                        fontSize: ".8rem",
                        fontWeight: 700,
                        display: "block",
                        marginBottom: 5,
                      }}
                    >
                      Why are parents unavailable? <span style={{ color: "#B91C1C" }}>*</span>
                    </label>
                    <textarea
                      ref={guardianExceptionReasonRef}
                      rows={2}
                      value={guardianExceptionReason}
                      onChange={(event) => {
                        setGuardianExceptionReason(event.target.value);
                        if (partialFieldErrors.exceptionReason) {
                          clearPartialFieldError("exceptionReason");
                        }
                      }}
                      maxLength={500}
                      placeholder="Explain why father/mother cannot sign. Admin will review your document."
                      style={{
                        width: "100%",
                        padding: "9px 12px",
                        background: partialFieldErrors.exceptionReason
                          ? "rgba(185,28,28,0.05)"
                          : "var(--theme-color-50)",
                        border: partialFieldErrors.exceptionReason
                          ? "1.5px solid #B91C1C"
                          : "1px solid rgba(196,154,108,.4)",
                        borderRadius: 10,
                        color: "#241A14",
                        resize: "vertical",
                        boxSizing: "border-box",
                      }}
                    />
                    {partialFieldErrors.exceptionReason && (
                      <p
                        role="alert"
                        style={{
                          margin: "4px 0 0",
                          fontSize: "0.73rem",
                          fontWeight: 700,
                          color: "#B91C1C",
                        }}
                      >
                        {partialFieldErrors.exceptionReason}
                      </p>
                    )}
                  </div>
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: otherGuardianDocId
                        ? "1.5px solid rgba(4,120,87,0.45)"
                        : "1.5px dashed rgba(196,154,108,0.55)",
                      background: otherGuardianDocId
                        ? "rgba(4,120,87,0.06)"
                        : "var(--theme-color-50)",
                      cursor: uploadingOtherDoc ? "wait" : "pointer",
                      fontSize: "0.8rem",
                    }}
                  >
                    <input
                      type="file"
                      accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
                      hidden
                      onChange={(e) => void handleOtherGuardianDocUpload(e)}
                    />
                    <span style={{ color: otherGuardianDocId ? "#047857" : "#241A14", fontWeight: 700 }}>
                      {uploadingOtherDoc
                        ? "Uploading supporting document…"
                        : otherGuardianDocName
                          ? `Attached: ${otherGuardianDocName}`
                          : "Upload Supporting Document (PDF / Image)"}
                    </span>
                    <span style={{ color: "#8C7A6A", fontSize: "0.72rem" }}>
                      Sent to Admin
                    </span>
                  </label>
                </div>
              )}

              {/* Reason */}
              <div>
                <label
                  style={{
                    fontSize: "0.8rem",
                    fontWeight: 700,
                    color: "#241A14",
                    display: "block",
                    marginBottom: "5px",
                  }}
                >
                  Reason for Request <span style={{ color: "var(--theme-color-900)" }}>*</span>
                </label>
                <textarea
                  ref={partialReasonInputRef}
                  rows={2}
                  value={partialReason}
                  onChange={(e) => {
                    setPartialReason(e.target.value);
                    if (partialFieldErrors.reason) {
                      clearPartialFieldError("reason");
                    }
                  }}
                  maxLength={1400}
                  placeholder="Describe your temporary financial situation clearly..."
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    background: partialFieldErrors.reason
                      ? "rgba(185,28,28,0.05)"
                      : "var(--theme-color-50)",
                    border: partialFieldErrors.reason
                      ? "1.5px solid #B91C1C"
                      : "1px solid rgba(196,154,108,0.4)",
                    borderRadius: "10px",
                    color: "#241A14",
                    outline: "none",
                    fontSize: "0.88rem",
                    resize: "vertical",
                    boxSizing: "border-box",
                  }}
                />
                {partialFieldErrors.reason && (
                  <p
                    role="alert"
                    style={{
                      margin: "4px 0 0",
                      fontSize: "0.73rem",
                      fontWeight: 700,
                      color: "#B91C1C",
                    }}
                  >
                    {partialFieldErrors.reason}
                  </p>
                )}
              </div>

              {(() => {
                const targetDue = new Date(Date.now() + settlementDays * 86_400_000).toLocaleDateString(
                  "en-US",
                  { month: "short", day: "numeric", year: "numeric" },
                );
                const clampDays = (val: number) => Math.max(14, Math.min(30, Math.round(val)));
                return (
                  <div
                    style={{
                      background: "var(--theme-color-50, #FDF9F3)",
                      border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                      borderRadius: "12px",
                      padding: "13px 14px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "11px",
                    }}
                  >
                    {/* Header Row */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "8px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "0.8rem",
                          fontWeight: 700,
                          color: "var(--ms-text-main, #241A14)",
                        }}
                      >
                        Full payment deadline after approval
                      </span>
                      <span
                        style={{
                          fontSize: "0.72rem",
                          fontWeight: 700,
                          color: "var(--theme-color-900, #D35400)",
                          background: "rgba(211, 84, 0, 0.1)",
                          border: "1px solid rgba(211, 84, 0, 0.22)",
                          padding: "3px 10px",
                          borderRadius: "999px",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {settlementDays} days · Due {targetDue}
                      </span>
                    </div>

                    {/* 4 Quick Preset Pills */}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(4, 1fr)",
                        gap: "8px",
                      }}
                    >
                      {[14, 21, 25, 30].map((preset) => {
                        const active = settlementDays === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setSettlementDays(preset)}
                            style={{
                              padding: "8px 6px",
                              borderRadius: "9px",
                              fontSize: "0.78rem",
                              fontWeight: 700,
                              cursor: "pointer",
                              border: active
                                ? "1.5px solid var(--theme-color-900, #D35400)"
                                : "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                              background: active
                                ? "var(--theme-color-900, #D35400)"
                                : "var(--ms-surface, #FFFFFF)",
                              color: active ? "#FFFFFF" : "var(--ms-text-main, #241A14)",
                              fontVariantNumeric: "tabular-nums",
                              transition: "all 0.15s ease",
                            }}
                          >
                            {preset}d
                          </button>
                        );
                      })}
                    </div>

                    {/* Precision Slider + Stepper Buttons */}
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <button
                        type="button"
                        aria-label="Decrease deadline days"
                        onClick={() => setSettlementDays(clampDays(settlementDays - 1))}
                        disabled={settlementDays <= 14}
                        style={{
                          width: "28px",
                          height: "28px",
                          borderRadius: "8px",
                          border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.4))",
                          background: "var(--ms-surface, #FFFFFF)",
                          color: "var(--ms-text-main, #241A14)",
                          fontWeight: 800,
                          fontSize: "0.95rem",
                          lineHeight: 1,
                          cursor: settlementDays <= 14 ? "not-allowed" : "pointer",
                          opacity: settlementDays <= 14 ? 0.45 : 1,
                          display: "grid",
                          placeItems: "center",
                          flexShrink: 0,
                        }}
                      >
                        −
                      </button>
                      <input
                        type="range"
                        aria-label="Full payment deadline in days"
                        min={14}
                        max={30}
                        step={1}
                        value={settlementDays}
                        onChange={(event) => setSettlementDays(clampDays(Number(event.target.value)))}
                        style={{
                          flex: 1,
                          accentColor: "var(--theme-color-900, #D35400)",
                          cursor: "pointer",
                        }}
                      />
                      <button
                        type="button"
                        aria-label="Increase deadline days"
                        onClick={() => setSettlementDays(clampDays(settlementDays + 1))}
                        disabled={settlementDays >= 30}
                        style={{
                          width: "28px",
                          height: "28px",
                          borderRadius: "8px",
                          border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.4))",
                          background: "var(--ms-surface, #FFFFFF)",
                          color: "var(--ms-text-main, #241A14)",
                          fontWeight: 800,
                          fontSize: "0.95rem",
                          lineHeight: 1,
                          cursor: settlementDays >= 30 ? "not-allowed" : "pointer",
                          opacity: settlementDays >= 30 ? 0.45 : 1,
                          display: "grid",
                          placeItems: "center",
                          flexShrink: 0,
                        }}
                      >
                        +
                      </button>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "0.7rem",
                        color: "var(--ms-text-muted, #8C7A6A)",
                      }}
                    >
                      <span>14 days min</span>
                      <span>Exact due date adjusts automatically</span>
                      <span>30 days max</span>
                    </div>
                  </div>
                );
              })()}

              {guardianApprovalMode === "guardian_signature" ? (
                studentIdentityDocument ? (
                  <DocumentUploadVerifier
                    key={`${guardianRelation}:${guardianName}`}
                    partialAppId={partialDraftId}
                    ensureDraft={ensurePartialDraftForUpload}
                    studentIdentityDocId={studentIdentityDocument.id}
                    guardianRelation={guardianRelation}
                    guardianName={guardianName}
                    onVerified={handleDocVerified}
                  />
                ) : null
              ) : (
                <div
                  style={{
                    padding: "12px 14px",
                    border: "1px solid rgba(217,119,6,.3)",
                    borderRadius: 10,
                    background: "rgba(245,158,11,.08)",
                    color: "#66564A",
                    fontSize: ".8rem",
                    lineHeight: 1.5,
                  }}
                >
                  No signature upload is needed for this option. Your written request and profile
                  identity document will be sent to your institution Admin for a direct decision.
                </div>
              )}

              {docVerificationResult?.ok && (
                <div
                  role="status"
                  style={{
                    padding: "10px 14px",
                    border: `1px solid ${verificationStatusBorder}`,
                    borderRadius: 10,
                    background: verificationStatusBackground,
                    color: verificationStatusColor,
                    fontSize: ".8rem",
                  }}
                >
                  {verificationAutoApprovalReady
                    ? `Parent and guardian name matched (${docVerificationResult.parentNameOnStudentId || guardianRelation}); the signed application passed; signature similarity ${verificationScore.toFixed(0)}%. Eligible for automatic approval (80%+).`
                    : verificationReviewReady
                      ? `Parent and guardian name matched (${docVerificationResult.parentNameOnStudentId || guardianRelation}); the signed application passed; signature similarity ${verificationScore.toFixed(0)}%. Admin review is required below 80%.`
                      : !docVerificationResult.guardianRelationMatched
                        ? "The guardian name did not match the selected parent on your identity document. Correct the documents or use the Admin review option."
                        : !docVerificationResult.guardianNameMatched
                          ? "The guardian name on the NID does not match the name entered above. Check the name and documents."
                          : !docVerificationResult.applicationFormValid
                            ? "The signed application could not be verified. Correct the student, fee, partial-payment, or signature details and try again."
                            : "The signature match is too low for this route. Correct the documents or choose Admin review."}
                </div>
              )}

              {/* Inline Submission Readiness & Feedback (always visible above Submit) */}
              {(() => {
                const aiSummaryReady =
                  guardianApprovalMode === "guardian_signature" &&
                  (docVerificationResult?.aiRewrittenApplication?.trim().length ?? 0) >= 10;
                const amountReady =
                  Number.isFinite(Number(partialRequestedAmount)) &&
                  Number(partialRequestedAmount) > 0 &&
                  Number(partialRequestedAmount) < selectedPartialFee.amount;
                const phoneReady = guardianPhone.trim().length >= 6;
                const nameReady = guardianName.trim().length > 0;
                const reasonReady = partialReason.trim().length >= 10 || aiSummaryReady;
                const exceptionReady =
                  guardianApprovalMode !== "admin_exception" ||
                  guardianExceptionReason.trim().length >= 10;
                const verPassed =
                  !!studentIdentityDocument &&
                  (guardianApprovalMode === "admin_exception" ||
                    (docVerificationResult?.ok === true &&
                      docVerificationResult.guardianRelationMatched === true &&
                      docVerificationResult.guardianNameMatched === true &&
                      docVerificationResult.applicationFormValid === true &&
                      (docVerificationResult.similarityScore ?? 0) >= 50));

                const checks: Array<{
                  key: string;
                  label: string;
                  ok: boolean;
                  jumpTo?: "amount" | "guardianName" | "guardianPhone" | "reason" | "exceptionReason";
                }> = [
                  { key: "nid", label: "Profile NID", ok: !!studentIdentityDocument },
                  { key: "amount", label: "Valid Amount", ok: amountReady, jumpTo: "amount" },
                  { key: "name", label: "Guardian Name", ok: nameReady, jumpTo: "guardianName" },
                  { key: "phone", label: "Guardian Phone", ok: phoneReady, jumpTo: "guardianPhone" },
                  { key: "reason", label: "Reason", ok: reasonReady, jumpTo: "reason" },
                  ...(guardianApprovalMode === "admin_exception"
                    ? [
                        {
                          key: "exc",
                          label: "Exception Note",
                          ok: exceptionReady,
                          jumpTo: "exceptionReason" as const,
                        },
                      ]
                    : [
                        {
                          key: "ai",
                          label: verPassed
                            ? `AI Match ${verificationScore.toFixed(0)}%`
                            : "AI Verification",
                          ok: verPassed,
                        },
                      ]),
                ];
                const allReady = checks.every((c) => c.ok);
                const missingChecks = checks.filter((c) => !c.ok);

                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "6px",
                        alignItems: "center",
                        padding: "9px 12px",
                        borderRadius: "10px",
                        border: allReady
                          ? "1px solid rgba(4,120,87,0.25)"
                          : "1px solid rgba(217,119,6,0.28)",
                        background: allReady ? "rgba(4,120,87,0.05)" : "rgba(245,158,11,0.07)",
                      }}
                    >
                      {checks.map((check) => {
                        const isClickable = !check.ok && Boolean(check.jumpTo);
                        return (
                          <button
                            key={check.key}
                            type="button"
                            disabled={!isClickable}
                            onClick={() => {
                              if (check.jumpTo) focusPartialField(check.jumpTo);
                            }}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              fontSize: "0.72rem",
                              fontWeight: 700,
                              padding: "3px 8px",
                              borderRadius: "999px",
                              border: check.ok
                                ? "1px solid rgba(4,120,87,0.25)"
                                : "1px solid rgba(185,28,28,0.3)",
                              background: check.ok
                                ? "rgba(4,120,87,0.1)"
                                : "rgba(185,28,28,0.08)",
                              color: check.ok ? "#047857" : "#B91C1C",
                              cursor: isClickable ? "pointer" : "default",
                            }}
                          >
                            {check.ok ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                            {check.label}
                          </button>
                        );
                      })}
                      {!allReady && missingChecks.length > 0 && (
                        <span
                          style={{
                            fontSize: "0.72rem",
                            color: "#92400E",
                            fontWeight: 600,
                            marginLeft: "auto",
                          }}
                        >
                          Tap missing badge to jump
                        </span>
                      )}
                    </div>

                    {partialSubmitMsg && (
                      <div
                        role={partialSubmitMsg.ok ? "status" : "alert"}
                        style={{
                          padding: "11px 14px",
                          borderRadius: "10px",
                          fontSize: "0.84rem",
                          fontWeight: 600,
                          background: partialSubmitMsg.ok
                            ? "rgba(16,185,129,0.1)"
                            : "rgba(185,28,28,0.09)",
                          border: `1px solid ${partialSubmitMsg.ok ? "rgba(16,185,129,0.32)" : "rgba(185,28,28,0.28)"}`,
                          color: partialSubmitMsg.ok ? "#047857" : "#B91C1C",
                          display: "flex",
                          alignItems: "flex-start",
                          gap: "8px",
                          lineHeight: 1.45,
                        }}
                      >
                        {partialSubmitMsg.ok ? (
                          <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                        ) : (
                          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                        )}
                        <span>{partialSubmitMsg.text}</span>
                      </div>
                    )}

                    {/* Footer actions */}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        gap: "10px",
                        paddingTop: "2px",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPartialFee(null);
                          setPartialSubmitMsg(null);
                          setPartialFieldErrors({});
                          setDocVerificationResult(null);
                          setPartialDraftId("");
                        }}
                        style={{
                          background: "var(--theme-color-50)",
                          color: "#241A14",
                          border: "1px solid rgba(196,154,108,0.3)",
                          padding: "10px 18px",
                          borderRadius: "10px",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={!verPassed || isSubmittingPartial}
                        style={{
                          background: !verPassed
                            ? "rgba(196,154,108,0.3)"
                            : "linear-gradient(135deg, var(--theme-color-900), var(--theme-color-500))",
                          color: !verPassed ? "#8C7A6A" : "#FFFFFF",
                          padding: "11px 22px",
                          borderRadius: "10px",
                          fontWeight: 700,
                          border: "none",
                          cursor: !verPassed || isSubmittingPartial ? "not-allowed" : "pointer",
                          transition: "all 0.2s",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "7px",
                          boxShadow: verPassed ? "0 4px 14px rgba(211, 84, 0, 0.25)" : "none",
                        }}
                      >
                        {isSubmittingPartial ? (
                          <>
                            <Loader2 size={15} className="animate-spin" />
                            Submitting…
                          </>
                        ) : !verPassed ? (
                          "Complete Required Verification First"
                        ) : guardianApprovalMode === "admin_exception" ? (
                          "Send Written Request to Admin"
                        ) : (docVerificationResult?.similarityScore ?? 0) >= 80 ? (
                          "Submit · Eligible for Auto Approval"
                        ) : (
                          "Submit for Admin Review"
                        )}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </form>
          </div>
        </div>
      )}

      {/* PAYMENT SUCCESS MODAL */}

      {paySuccessTxn && (
        <div
          className="ms-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPaySuccessTxn(null);
          }}
        >
          <div className="ms-modal" style={{ textAlign: "center" }}>
            <CheckCircle2 size={54} style={{ color: "#047857", margin: "0 auto 12px" }} />

            <h3
              style={{ margin: "0 0 6px", color: "#241A14", fontSize: "1.4rem", fontWeight: 800 }}
            >
              Payment Successful!
            </h3>

            <p style={{ margin: "0 0 16px", color: "#66564A", fontSize: "0.88rem" }}>
              Paid {formatTaka(paySuccessTxn.amount, false)} for {paySuccessTxn.title}.
            </p>

            <div
              style={{
                background: "var(--theme-color-50)",
                padding: "14px",
                borderRadius: "12px",
                border: "1px solid rgba(196, 154, 108, 0.3)",
                textAlign: "left",
                marginBottom: "20px",
                fontSize: "0.85rem",
              }}
            >
              <p style={{ margin: "0 0 4px", color: "#66564A" }}>
                Receipt #:{" "}
                <strong style={{ color: "#241A14" }}>{paySuccessTxn.receiptNumber}</strong>
              </p>

              <p style={{ margin: "0 0 4px", color: "#66564A" }}>
                Reference: <strong style={{ color: "#241A14" }}>{paySuccessTxn.referenceId}</strong>
              </p>

              <p style={{ margin: 0, color: "#66564A" }}>
                Method: <strong style={{ color: "#241A14" }}>{paySuccessTxn.method}</strong>
              </p>
            </div>

            <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
              <button
                type="button"
                className="ms-btn-secondary"

                onClick={() => {
                  generatePaymentReceipt({
                    receiptNumber: paySuccessTxn.receiptNumber ?? "N/A",

                    transactionId: paySuccessTxn.id ?? "N/A",

                    studentName: store.currentSessionUser?.fullName ?? "Student",

                    studentId: store.currentSessionUser?.id ?? "—",

                    institution: store.currentSessionUser?.institutionName ?? "—",

                    paymentFor: paySuccessTxn.title ?? "Payment",

                    amount: paySuccessTxn.amount ?? 0,

                    method: paySuccessTxn.method ?? "Online",

                    status: "completed",

                    paidAt: paySuccessTxn.date ?? new Date().toISOString(),

                    referenceId: paySuccessTxn.referenceId,
                  });
                }}

                style={{
                  background: "var(--theme-color-50)",
                  color: "#241A14",
                  border: "1px solid rgba(196, 154, 108, 0.3)",
                  padding: "10px 18px",
                  borderRadius: "10px",
                  fontWeight: 700,
                }}
              >
                ⬇️ Download PDF Receipt
              </button>

              <button
                type="button"
                className="ms-btn-primary"
                onClick={() => setPaySuccessTxn(null)}
                style={{
                  background: "var(--theme-color-900)",
                  color: "#FFFFFF",
                  padding: "10px 20px",
                  borderRadius: "10px",
                  fontWeight: 700,
                }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOP UP WALLET MODAL — Phase 3: SSLCommerz */}
      {showTopUpModal && (
        <WalletTopUpModal
          institutionId={store.currentSessionUser?.institutionId ?? store.selectedInstitution.name}
          currentBalance={displayBalances.walletBalance}
          onClose={() => setShowTopUpModal(false)}
        />
      )}

      {/* FEE PAYMENT MODAL — Phase 46: Direct Wallet & Online Gateway */}
      {selectedPayFee && (
        <FeePaymentModal
          fee={selectedPayFee}
          institutionId={store.currentSessionUser?.institutionId ?? store.selectedInstitution.name}
          availableBalance={displayBalances.availableBalance}
          onTopUpRequested={() => {
            setSelectedPayFee(null);
            setShowTopUpModal(true);
          }}
          onClose={() => setSelectedPayFee(null)}
        />
      )}

      {/* FEE DETAIL MODAL */}

      {selectedDetailFee && (
        <div
          className="ms-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedDetailFee(null);
          }}
        >
          <div className="ms-modal" style={{ maxWidth: "580px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                marginBottom: "16px",
                borderBottom: "1px solid rgba(196, 154, 108, 0.3)",
                paddingBottom: "14px",
              }}
            >
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    marginBottom: "4px",
                  }}
                >
                  <h3 style={{ margin: 0, color: "#241A14", fontSize: "1.25rem", fontWeight: 800 }}>
                    {selectedDetailFee.title}
                  </h3>

                  <StatusBadge status={mapFeeStatus(selectedDetailFee.status)} />
                </div>

                <span style={{ fontSize: "0.82rem", color: "#66564A" }}>
                  Category: <strong>{selectedDetailFee.category}</strong> • ID:{" "}
                  <code>{selectedDetailFee.id}</code>
                </span>
              </div>

              <button
                type="button"
                onClick={() => setSelectedDetailFee(null)}
                style={{
                  background: "none",
                  border: "none",
                  color: "#66564A",
                  cursor: "pointer",
                  minWidth: "44px",
                  minHeight: "44px",
                  display: "grid",
                  placeItems: "center",
                  borderRadius: "8px",
                }}
                aria-label="Close modal"
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <p style={{ margin: 0, fontSize: "0.9rem", color: "#66564A", lineHeight: 1.5 }}>
                {selectedDetailFee.description}
              </p>

              {/* Financial Breakdown Card */}

              <div
                style={{
                  background: "var(--theme-color-50)",
                  border: "1px solid rgba(196, 154, 108, 0.3)",
                  borderRadius: "12px",
                  padding: "16px",
                }}
              >
                <h4
                  style={{
                    margin: "0 0 10px",
                    fontSize: "0.92rem",
                    fontWeight: 700,
                    color: "#241A14",
                  }}
                >
                  Financial Specification
                </h4>

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    fontSize: "0.88rem",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "#66564A" }}>Assigned Original Fee (Admin):</span>

                    <strong style={{ color: "#241A14" }}>
                      {formatTaka(selectedDetailFee.originalAmount, false)}
                    </strong>
                  </div>

                  {selectedDetailFee.approvedPartialAmount && (
                    <div
                      style={{ display: "flex", justifyContent: "space-between", color: "#047857" }}
                    >
                      <span>Approved Installment 1 Amount:</span>

                      <strong>{formatTaka(selectedDetailFee.approvedPartialAmount, false)}</strong>
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      borderTop: "1px solid rgba(196, 154, 108, 0.3)",
                      paddingTop: "8px",
                      fontWeight: 800,
                    }}
                  >
                    <span style={{ color: "#241A14" }}>Current Payable Balance:</span>

                    <span
                      style={{
                        color:
                          selectedDetailFee.status === "paid"
                            ? "#047857"
                            : "var(--theme-color-900)",
                        fontSize: "1.1rem",
                      }}
                    >
                      {formatTaka(
                        selectedDetailFee.status === "paid"
                          ? 0
                          : selectedDetailFee.approvedPartialAmount || selectedDetailFee.amount,
                        false,
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {/* Timeline Dates */}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "12px",
                  fontSize: "0.85rem",
                }}
              >
                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid rgba(196, 154, 108, 0.25)",
                    padding: "12px",
                    borderRadius: "10px",
                  }}
                >
                  <span style={{ color: "#8C7A6A", fontSize: "0.78rem", display: "block" }}>
                    Issued Date
                  </span>

                  <strong style={{ color: "#241A14" }}>
                    {selectedDetailFee.issuedDate || "2026-08-15"}
                  </strong>
                </div>

                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid rgba(196, 154, 108, 0.25)",
                    padding: "12px",
                    borderRadius: "10px",
                  }}
                >
                  <span style={{ color: "#8C7A6A", fontSize: "0.78rem", display: "block" }}>
                    Deadline / Due Date
                  </span>

                  <strong
                    style={{
                      color: selectedDetailFee.status === "overdue" ? "#BE123C" : "#241A14",
                    }}
                  >
                    {selectedDetailFee.dueDate}
                  </strong>
                </div>
              </div>

              {/* Administrative Policy Note */}

              <div
                style={{
                  background: "rgba(211, 84, 0, 0.08)",
                  border: "1px solid rgba(211, 84, 0, 0.25)",
                  padding: "12px",
                  borderRadius: "10px",
                  fontSize: "0.82rem",
                  color: "#66564A",
                  display: "flex",
                  gap: "10px",
                  alignItems: "flex-start",
                }}
              >
                <Info
                  size={18}
                  style={{ color: "var(--theme-color-900)", flexShrink: 0, marginTop: "2px" }}
                />

                <div>
                  <strong>Administrative Policy:</strong> Fee amounts and payment deadlines are set
                  by institution financial controllers. Students pay the exact assigned amounts or
                  approved partial installments.
                </div>
              </div>

              {/* Actions Footer */}

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "10px",
                  marginTop: "8px",
                }}
              >
                <button
                  type="button"

                  className="ms-btn-secondary"

                  onClick={() => setSelectedDetailFee(null)}

                  style={{
                    background: "var(--theme-color-50)",
                    color: "#241A14",
                    border: "1px solid rgba(196, 154, 108, 0.3)",
                    padding: "10px 18px",
                    borderRadius: "10px",
                    fontWeight: 600,
                  }}
                >
                  Close
                </button>

                {selectedDetailFee.status === "paid" ? (
                  <button
                    type="button"

                    className="ms-btn-primary"

                    onClick={() => {
                      const matchingTxn = displayTxns.find(
                        (t) =>
                          t.feeId === selectedDetailFee.id || t.title === selectedDetailFee.title,
                      ) || {
                        id: "TXN-" + Math.floor(10000 + Math.random() * 90000),

                        title: selectedDetailFee.title,

                        date: selectedDetailFee.paidDate || "2026-09-12 02:15 PM",

                        amount: selectedDetailFee.originalAmount,

                        type: "fee" as const,

                        status: "Success" as const,

                        method: "bKash Mobile Banking",

                        referenceId: "BK-904821",

                        receiptNumber: "REC-982104",
                      };

                      onOpenReceipt(matchingTxn);

                      setSelectedDetailFee(null);
                    }}

                    style={{
                      background: "#047857",
                      color: "#FFFFFF",
                      padding: "10px 20px",
                      borderRadius: "10px",
                      fontWeight: 700,
                    }}
                  >
                    View Receipt 🧾
                  </button>
                ) : (
                  <button
                    type="button"

                    className="ms-btn-primary"

                    onClick={() => {
                      const target = selectedDetailFee;

                      setSelectedDetailFee(null);

                      setSelectedPayFee(target);
                    }}

                    style={{
                      background: "var(--theme-color-900)",
                      color: "#FFFFFF",
                      padding: "10px 20px",
                      borderRadius: "10px",
                      fontWeight: 700,
                    }}
                  >
                    Proceed to Pay{" "}
                    {formatTaka(
                      selectedDetailFee.approvedPartialAmount || selectedDetailFee.amount,
                      false,
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TRANSACTION DETAIL DOSSIER MODAL */}

      {selectedDetailTxn && (
        <div
          className="ms-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedDetailTxn(null);
          }}
        >
          <div className="ms-modal" style={{ maxWidth: "600px" }}>
            {/* Modal Header */}

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                marginBottom: "16px",
                borderBottom: "1px solid rgba(196, 154, 108, 0.3)",
                paddingBottom: "12px",
              }}
            >
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    marginBottom: "4px",
                  }}
                >
                  <h3 style={{ margin: 0, color: "#241A14", fontSize: "1.2rem", fontWeight: 800 }}>
                    Transaction #{selectedDetailTxn.id}
                  </h3>

                  <StatusBadge
                    status={
                      selectedDetailTxn.status === "Success"
                        ? "paid"
                        : selectedDetailTxn.status === "Pending"
                          ? "pending"
                          : selectedDetailTxn.status === "Failed"
                            ? "failed"
                            : "approved"
                    }

                    customLabel={selectedDetailTxn.status}
                  />
                </div>

                <p style={{ margin: 0, color: "#66564A", fontSize: "0.82rem" }}>
                  Logged: {selectedDetailTxn.date} • Reference ID:{" "}
                  <code>{selectedDetailTxn.referenceId}</code>
                </p>
              </div>

              <button
                type="button"

                onClick={() => setSelectedDetailTxn(null)}

                style={{
                  background: "none",
                  border: "none",
                  color: "#66564A",
                  cursor: "pointer",
                  minWidth: "44px",
                  minHeight: "44px",
                  display: "grid",
                  placeItems: "center",
                  borderRadius: "8px",
                }}

                aria-label="Close modal"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body Grid */}

            <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              {/* Highlight Amount Banner */}

              <div
                style={{
                  background: "var(--theme-color-50)",

                  border: "1.5px solid rgba(211, 84, 0, 0.3)",

                  borderRadius: "14px",

                  padding: "16px 20px",

                  display: "flex",

                  justifyContent: "space-between",

                  alignItems: "center",
                }}
              >
                <div>
                  <span
                    style={{
                      fontSize: "0.76rem",
                      fontWeight: 700,
                      color: "var(--theme-color-900)",
                      textTransform: "uppercase",
                    }}
                  >
                    TRANSACTION AMOUNT
                  </span>

                  <h2
                    style={{
                      margin: "2px 0 0",
                      color: "#241A14",
                      fontSize: "1.8rem",
                      fontWeight: 800,
                      fontFeatureSettings: "'tnum'",
                    }}
                  >
                    {formatTaka(selectedDetailTxn.amount, false)}
                  </h2>
                </div>

                <div style={{ textAlign: "right" }}>
                  <span style={{ fontSize: "0.74rem", color: "#8C7A6A", display: "block" }}>
                    Receipt Designation
                  </span>

                  <strong style={{ color: "#241A14", fontSize: "0.95rem" }}>
                    {selectedDetailTxn.receiptNumber || "REC-982104"}
                  </strong>
                </div>
              </div>

              {/* Student Identity Dossier */}

              <div
                style={{
                  background: "var(--theme-color-50)",
                  border: "1px solid rgba(196, 154, 108, 0.3)",
                  borderRadius: "12px",
                  padding: "16px",
                }}
              >
                <div
                  style={{
                    fontSize: "0.82rem",
                    fontWeight: 800,
                    color: "#241A14",
                    marginBottom: "10px",
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  Student & Institution Dossier
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                    fontSize: "0.85rem",
                  }}
                >
                  <div>
                    <span style={{ color: "#8C7A6A", fontSize: "0.75rem", display: "block" }}>
                      Student Name
                    </span>

                    <strong style={{ color: "#241A14" }}>{store.studentProfile.name}</strong>
                  </div>

                  <div>
                    <span style={{ color: "#8C7A6A", fontSize: "0.75rem", display: "block" }}>
                      Student ID
                    </span>

                    <strong style={{ color: "#241A14" }}>{store.studentProfile.studentId}</strong>
                  </div>

                  <div>
                    <span style={{ color: "#8C7A6A", fontSize: "0.75rem", display: "block" }}>
                      Institution
                    </span>

                    <strong style={{ color: "#241A14" }}>{store.studentProfile.institution}</strong>
                  </div>

                  <div>
                    <span style={{ color: "#8C7A6A", fontSize: "0.75rem", display: "block" }}>
                      Department / Section
                    </span>

                    <strong style={{ color: "#241A14" }}>
                      {store.studentProfile.classSection}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Payment Details Dossier */}

              <div
                style={{
                  background: "var(--theme-color-50)",
                  border: "1px solid rgba(196, 154, 108, 0.3)",
                  borderRadius: "12px",
                  padding: "16px",
                }}
              >
                <div
                  style={{
                    fontSize: "0.82rem",
                    fontWeight: 800,
                    color: "#241A14",
                    marginBottom: "10px",
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  Payment Method & Gateway Specification
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                    fontSize: "0.85rem",
                  }}
                >
                  <div>
                    <span style={{ color: "#8C7A6A", fontSize: "0.75rem", display: "block" }}>
                      Payment Source
                    </span>

                    <strong style={{ color: "#241A14" }}>{selectedDetailTxn.method}</strong>
                  </div>

                  <div>
                    <span style={{ color: "#8C7A6A", fontSize: "0.75rem", display: "block" }}>
                      Gateway Ref ID
                    </span>

                    <strong style={{ color: "var(--theme-color-900)", fontWeight: 700 }}>
                      {selectedDetailTxn.referenceId}
                    </strong>
                  </div>

                  <div>
                    <span style={{ color: "#8C7A6A", fontSize: "0.75rem", display: "block" }}>
                      Fee / Description
                    </span>

                    <strong style={{ color: "#241A14" }}>{selectedDetailTxn.title}</strong>
                  </div>

                  <div>
                    <span style={{ color: "#8C7A6A", fontSize: "0.75rem", display: "block" }}>
                      Fee Type
                    </span>

                    <strong style={{ color: "#241A14", textTransform: "capitalize" }}>
                      {selectedDetailTxn.type}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Security Seal Note */}

              <div
                style={{
                  fontSize: "0.78rem",
                  color: "#66564A",
                  background: "var(--theme-color-50)",
                  border: "1px solid rgba(196, 154, 108, 0.3)",
                  padding: "10px 14px",
                  borderRadius: "10px",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <ShieldCheck size={16} style={{ color: "#047857" }} />

                <span>
                  This transaction is cryptographically timestamped and verified by{" "}
                  <strong>Neo Cash AI Institutional Ledger</strong>.
                </span>
              </div>

              {/* Actions Footer */}

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "10px",
                  marginTop: "8px",
                }}
              >
                <button
                  type="button"

                  onClick={() => setSelectedDetailTxn(null)}

                  style={{
                    background: "var(--theme-color-50)",
                    color: "#241A14",
                    border: "1px solid rgba(196, 154, 108, 0.3)",
                    padding: "10px 18px",
                    borderRadius: "10px",
                    fontWeight: 600,
                  }}
                >
                  Close
                </button>

                <button
                  type="button"

                  className="ms-btn-primary"

                  onClick={() => {
                    const txn = selectedDetailTxn;

                    setSelectedDetailTxn(null);

                    onOpenReceipt(txn);
                  }}

                  style={{
                    background: "#047857",
                    color: "#FFFFFF",
                    padding: "10px 20px",
                    borderRadius: "10px",
                    fontWeight: 700,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <FileText size={16} /> View Official Receipt 🧾
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
