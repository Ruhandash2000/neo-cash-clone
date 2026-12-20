/**
 * FloatingAI — Liquid-Split Dual Orb Hub (Neo AI + Neo Campus Messenger)
 *
 * Main Hub Orb displays the Neo logo (`purpleLogo`) with combined unread badge.
 * On press, it morphs into `×` and liquid-splits into two angled satellite orbs:
 *   • Upper orb (`chatboxicon.png`): opens Neo AI Financial Assistant
 *   • Side orb (`NeoHeadphonesIcon`): opens Neo Connect Campus Messenger
 *
 * Preserves 100% of existing Neo AI functionality (`AIBus`, `chatWithNeoAI`,
 * `buildReply`, action pills, quick prompts, Light/Dark theme support).
 */
import { useState, useRef, useEffect, useCallback, type ReactNode } from "react";
import {
  X,
  Send,
  RotateCcw,
  CreditCard,
  Wallet,
  FileText,
  UserCheck,
  ArrowUpRight,
  AlertCircle,
} from "lucide-react";
import { useNeoStore, Fee } from "@/lib/neo-cash-store";
import { formatTaka } from "@/components/design-system/tokens";
import { chatWithNeoAI } from "@/lib/ai-assistant.functions";
import { NeoCampusMessenger } from "@/components/chat/neo-campus-messenger";
import purpleLogo from "@/assets/neo-purple-logo.png";
import maroonLogo from "@/assets/neo-chat-logo.png";
import chatBoxIcon from "@/assets/chatboxicon.png";

// ─── Types ────────────────────────────────────────────────────────────────────
interface ActionBtn {
  label: string;
  actionType:
    | "apply_partial"
    | "pay_fee"
    | "view_receipts"
    | "topup_wallet"
    | "escalate_admin"
    | "view_fees";
  feeId?: string;
}
interface Msg {
  id: string;
  role: "user" | "ai";
  text: string;
  actions?: ActionBtn[] | undefined;
  isEscalationNotice?: boolean | undefined;
  ts: number;
}

// ─── External action bus ──────────────────────────────────────────────────────
type ExternalAction = {
  type:
    | "apply_partial"
    | "pay_fee"
    | "topup_wallet"
    | "escalate_admin"
    | "view_fees"
    | "view_receipts";
  feeId?: string;
};
type ActionListener = (action: ExternalAction) => void;
const _listeners = new Set<ActionListener>();
export const AIBus = {
  emit: (a: ExternalAction) => _listeners.forEach((l) => l(a)),
  subscribe: (l: ActionListener) => {
    _listeners.add(l);
    return () => _listeners.delete(l);
  },
};

// ─── Formatting Helpers ───────────────────────────────────────────────────────
function renderFormattedText(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} style={{ fontWeight: 700 }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function stripLeadingEmoji(label: string): string {
  return label.replace(/^[^\p{L}\p{N}]+/u, "").trim() || label;
}

function getActionIcon(actionType: ActionBtn["actionType"]): ReactNode {
  switch (actionType) {
    case "pay_fee":
    case "view_fees":
      return <CreditCard size={13} />;
    case "topup_wallet":
      return <Wallet size={13} />;
    case "view_receipts":
      return <FileText size={13} />;
    case "escalate_admin":
      return <UserCheck size={13} />;
    case "apply_partial":
      return <AlertCircle size={13} />;
    default:
      return <ArrowUpRight size={13} />;
  }
}

function formatMessageTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      className="neo-unread-badge"
      aria-label={`${count} unread notifications`}
      style={{
        position: "absolute",
        top: "-6px",
        right: "-6px",
        background: "#DC2626",
        color: "#FFFFFF",
        fontSize: "0.66rem",
        fontWeight: 800,
        minWidth: "22px",
        height: "22px",
        borderRadius: "999px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "0 5px",
        border: "2.5px solid #FFFFFF",
        boxShadow: "0 3px 10px rgba(220, 38, 38, 0.55)",
        zIndex: 5,
        pointerEvents: "none",
        lineHeight: 1,
      }}
    >
      {count > 99 ? "99+" : count > 9 ? "9+" : count}
    </span>
  );
}

// ─── Smart AI Brain (Local Fallback) ──────────────────────────────────────────
function buildReply(
  query: string,
  store: ReturnType<typeof useNeoStore>[0],
): { text: string; actions: ActionBtn[] } {
  const q = query.toLowerCase();
  const unpaid = store.fees?.filter((f: Fee) => f.status !== "paid") ?? [];
  const primaryFee = unpaid[0] ?? store.fees?.[0];
  const latestTxn = store.transactions?.[0];
  const walletBal = store.balances?.walletBalance ?? 0;
  const totalDue = store.balances?.totalDue ?? 0;
  const name =
    store.currentSessionUser?.fullName?.split(" ")[0] ||
    store.studentProfile?.name?.split(" ")[0] ||
    "there";

  if (q.match(/hi|hello|hey|salaam|asa/)) {
    return {
      text: `Hello ${name}! I'm your Neo AI financial copilot. I can help with fees, partial payments, wallet balance, receipts, and admin support.`,
      actions: [
        { label: "Check my fees", actionType: "view_fees" },
        { label: "My wallet balance", actionType: "topup_wallet" },
      ],
    };
  }
  if (q.match(/partial|can'?t pay|cannot pay|hardship|installment|split|কিস্তি/)) {
    return {
      text: `**Partial Payment** lets you split your fees into installments:\n\n1. Select an unpaid fee\n2. Enter the amount you can pay now\n3. Write a financial plan\n4. AI scores it — **80%+** qualifies for instant approval\n\nYou currently have **${unpaid.length}** unpaid fee(s) totaling **${formatTaka(totalDue, false)}**.`,
      actions: [
        {
          label: "Apply Partial Payment",
          actionType: "apply_partial",
          ...(primaryFee?.id !== undefined ? { feeId: primaryFee.id } : {}),
        },
        { label: "Talk to Admin", actionType: "escalate_admin" },
      ],
    };
  }
  if (q.match(/due|deadline|when.*pay|pay.*when|overdue|late|penalty/)) {
    if (primaryFee) {
      return {
        text: `Your next due: **${primaryFee.title}** — **${formatTaka(primaryFee.amount, false)}** due on **${primaryFee.dueDate}**.\n\nYou have **${unpaid.length}** pending fee(s) totaling **${formatTaka(totalDue, false)}**.`,
        actions: [
          { label: "Pay Now", actionType: "pay_fee", feeId: primaryFee.id },
          { label: "Apply Partial", actionType: "apply_partial", feeId: primaryFee.id },
        ],
      };
    }
    return { text: "All your fees are paid. No upcoming deadlines.", actions: [] };
  }
  if (q.match(/fee|dues|tuition|semester|course fee/)) {
    const feeList = unpaid
      .slice(0, 3)
      .map((f: Fee) => `• ${f.title}: ${formatTaka(f.amount, false)} (due ${f.dueDate})`)
      .join("\n");
    return {
      text:
        unpaid.length > 0
          ? `You have **${unpaid.length}** unpaid fee(s):\n\n${feeList}\n\nTotal outstanding: **${formatTaka(totalDue, false)}**`
          : "All fees paid! No outstanding dues.",
      actions:
        unpaid.length > 0
          ? [
              {
                label: "Pay Fee",
                actionType: "pay_fee",
                ...(primaryFee?.id !== undefined ? { feeId: primaryFee.id } : {}),
              },
              {
                label: "Apply Partial",
                actionType: "apply_partial",
                ...(primaryFee?.id !== undefined ? { feeId: primaryFee.id } : {}),
              },
            ]
          : [],
    };
  }
  if (q.match(/wallet|balance|money|fund|bkash|nagad|rocket|topup|top.?up|add.*fund/)) {
    return {
      text: `Your **Neo Wallet balance** is **${formatTaka(walletBal, false)}**.\n\nTop up via bKash, Nagad, Rocket, or cards to pay fees instantly.`,
      actions: [
        { label: "Top Up Wallet", actionType: "topup_wallet" },
        {
          label: "Pay Fee with Wallet",
          actionType: "pay_fee",
          ...(primaryFee?.id !== undefined ? { feeId: primaryFee.id } : {}),
        },
      ],
    };
  }
  if (q.match(/receipt|paid.*proof|transaction|download|pdf|history/)) {
    return {
      text: `Your latest transaction: **${latestTxn?.title ?? "Tuition Fee"}** — Receipt **#${latestTxn?.receiptNumber ?? "REC-982104"}**.\n\nDownload verified PDF receipts anytime from your Transactions history.`,
      actions: [{ label: "View Receipts", actionType: "view_receipts" }],
    };
  }
  return {
    text: `I can help with:\n\n• **Fees & deadlines** — check what's due\n• **Partial payments** — split fees into installments\n• **Wallet** — check balance or top up\n• **Receipts** — download payment proofs\n• **Admin support** — escalate an issue\n\nCurrent due: **${formatTaka(totalDue, false)}** · Wallet: **${formatTaka(walletBal, false)}**`,
    actions: [
      { label: "View Fees", actionType: "view_fees" },
      { label: "Top Up Wallet", actionType: "topup_wallet" },
      { label: "Contact Admin", actionType: "escalate_admin" },
    ],
  };
}

const QUICK_CHIPS = [
  "Check my fees",
  "Partial payment",
  "Wallet balance",
  "Download receipt",
];

// ─── Component ────────────────────────────────────────────────────────────────
export function FloatingAI() {
  const [store] = useNeoStore();
  const [orbExpanded, setOrbExpanded] = useState(false);
  const [activePanel, setActivePanel] = useState<"none" | "ai" | "messenger">("none");

  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [aiUnread, setAiUnread] = useState(0);
  const [messengerUnread, setMessengerUnread] = useState(0);
  const [messages, setMessages] = useState<Msg[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isAiOpen = activePanel === "ai";
  const isMessengerOpen = activePanel === "messenger";
  const anyPanelOpen = activePanel !== "none";
  const totalUnread = aiUnread + messengerUnread;

  const firstName =
    store.currentSessionUser?.fullName?.split(" ")[0] ||
    store.studentProfile?.name?.split(" ")[0] ||
    "there";

  const createWelcomeMessage = useCallback(
    (): Msg => ({
      id: "init",
      role: "ai",
      text: `Hi ${firstName}! I'm Neo AI, your financial copilot. Ask me about fees, partial payments, wallet balance, receipts, or admin support.`,
      actions: [
        { label: "View my fees", actionType: "view_fees" },
        { label: "My wallet", actionType: "topup_wallet" },
      ],
      ts: Date.now(),
    }),
    [firstName],
  );

  useEffect(() => {
    setMessages([createWelcomeMessage()]);
  }, [createWelcomeMessage]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, typing]);

  useEffect(() => {
    if (isAiOpen) {
      setAiUnread(0);
      inputRef.current?.focus();
    }
  }, [isAiOpen]);

  useEffect(() => {
    if (!anyPanelOpen && !orbExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (anyPanelOpen) setActivePanel("none");
        else setOrbExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [anyPanelOpen, orbExpanded]);

  const handleResetChat = () => {
    setMessages([createWelcomeMessage()]);
    setInput("");
    setTyping(false);
    inputRef.current?.focus();
  };

  const send = useCallback(
    async (q?: string) => {
      const text = (q ?? input).trim();
      if (!text) return;
      setInput("");

      const userMsg: Msg = { id: `u-${Date.now()}`, role: "user", text, ts: Date.now() };
      setMessages((prev) => [...prev, userMsg]);
      setTyping(true);

      const history = messages
        .filter((m) => m.id !== "init" && !m.id.startsWith("sys-"))
        .slice(-6)
        .map((m) => ({
          role: (m.role === "user" ? "user" : "model") as "user" | "model",
          text: m.text,
        }));

      const unpaidFees =
        store.fees
          ?.filter((f: Fee) => f.status !== "paid")
          .map((f: Fee) => ({
            id: f.id,
            title: f.title,
            amount: f.amount,
            dueDate: f.dueDate,
            category: f.category,
          })) ?? [];

      const recentTxns =
        store.transactions?.slice(0, 3).map((t) => ({
          title: t.title,
          amount: t.amount,
          date: t.date,
          receiptNumber: t.receiptNumber,
        })) ?? [];

      const studentContext = {
        studentName: store.currentSessionUser?.fullName || store.studentProfile?.name,
        studentId: store.currentSessionUser?.studentId || store.studentProfile?.studentId,
        institutionName:
          store.currentSessionUser?.institutionName ||
          store.studentProfile?.institution ||
          "Academic Institution",
        walletBalance: store.balances?.walletBalance ?? 0,
        totalDue: store.balances?.totalDue ?? 0,
        unpaidFees,
        recentTransactions: recentTxns,
      };

      try {
        const res = await chatWithNeoAI({
          data: { message: text, history, context: studentContext },
        });
        if (res && res.ok && res.reply) {
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: "ai",
              ts: Date.now(),
              text: res.reply,
              actions:
                res.actions && res.actions.length > 0 ? (res.actions as ActionBtn[]) : undefined,
            },
          ]);
        } else {
          const reply = buildReply(text, store);
          setMessages((prev) => [
            ...prev,
            { id: `a-${Date.now()}`, role: "ai", ts: Date.now(), ...reply },
          ]);
        }
      } catch (err) {
        console.warn("[FloatingAI] Error communicating with AI assistant:", err);
        const reply = buildReply(text, store);
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: "ai", ts: Date.now(), ...reply },
        ]);
      } finally {
        setTyping(false);
        if (!isAiOpen) setAiUnread((u) => u + 1);
      }
    },
    [input, store, isAiOpen, messages],
  );

  const handleAction = (action: ActionBtn) => {
    const act: ExternalAction = { type: action.actionType };
    if (action.feeId !== undefined) act.feeId = action.feeId;
    AIBus.emit(act);
    const labels: Record<string, string> = {
      apply_partial: "Opening Partial Payment form…",
      pay_fee: "Opening payment screen…",
      topup_wallet: "Opening Wallet Top-Up…",
      escalate_admin: "Opening Admin Escalation…",
      view_receipts: "Navigating to Transactions…",
      view_fees: "Navigating to Fees & Dues…",
    };
    setMessages((prev) => [
      ...prev,
      {
        id: `sys-${Date.now()}`,
        role: "ai",
        ts: Date.now(),
        text: labels[action.actionType] ?? "Done!",
        actions: [],
      },
    ]);
  };

  return (
    <>
      {/* Hidden SVG Liquid / Gooey Filter */}
      <svg width="0" height="0" style={{ position: "absolute", pointerEvents: "none" }} aria-hidden="true">
        <defs>
          <filter id="neo-liquid-goo">
            <feGaussianBlur in="SourceGraphic" stdDeviation="8" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
              result="goo"
            />
            <feBlend in="SourceGraphic" in2="goo" />
          </filter>
        </defs>
      </svg>

      {/* ── LIQUID-SPLIT DUAL FLOATING ORB HUB ───────────────────────── */}
      <div
        className="floating-ai-fab"
        style={{
          position: "fixed",
          bottom: "calc(72px + env(safe-area-inset-bottom, 0px))",
          right: "16px",
          left: "auto",
          zIndex: 999,
          width: "56px",
          height: "56px",
          opacity: anyPanelOpen ? 0 : 1,
          pointerEvents: anyPanelOpen ? "none" : "auto",
          transition: "opacity 0.2s ease",
        }}
      >
        {/* Satellite 1 (Top, ~-30° liquid droplet): Neo AI Financial Assistant */}
        <button
          type="button"
          data-no-water="true"
          className={aiUnread > 0 && orbExpanded ? "neo-orb-alert-blink" : undefined}
          aria-label={aiUnread > 0 ? `Open Neo AI Assistant (${aiUnread} unread)` : "Open Neo AI Assistant"}
          title="Neo AI Assistant"
          onClick={() => {
            setOrbExpanded(false);
            setActivePanel("ai");
          }}
          style={{
            position: "absolute",
            inset: 0,
            margin: "auto",
            width: "50px",
            height: "50px",
            borderRadius: "50%",
            overflow: "visible",
            background:
              aiUnread > 0 && orbExpanded
                ? "rgba(254, 226, 226, 0.96)"
                : "var(--ms-surface, #FFFFFF)",
            border: `2px solid ${aiUnread > 0 && orbExpanded ? "#DC2626" : "var(--theme-color-900)"}`,
            boxShadow: "0 8px 22px rgba(0, 0, 0, 0.2)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
            transform: orbExpanded
              ? "translate(-36px, -74px) scale(1)"
              : "translate(0px, 0px) scale(0.4)",
            opacity: orbExpanded ? 1 : 0,
            pointerEvents: orbExpanded ? "auto" : "none",
            transition:
              "transform 0.42s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.25s ease",
          }}
        >
          <img
            src={chatBoxIcon}
            alt="Neo AI"
            style={{ width: "30px", height: "30px", objectFit: "contain", pointerEvents: "none" }}
          />
          <UnreadBadge count={aiUnread} />
          {orbExpanded && (
            <span className={`neo-orb-label ${aiUnread > 0 ? "neo-orb-label-alert" : ""}`}>
              Neo AI{aiUnread > 0 ? ` · ${aiUnread}` : ""}
            </span>
          )}
        </button>

        {/* Satellite 2 (Angled Side, ~+30° liquid droplet): Neo Connect Messenger */}
        <button
          type="button"
          data-no-water="true"
          className={messengerUnread > 0 && orbExpanded ? "neo-orb-alert-blink" : undefined}
          aria-label={
            messengerUnread > 0
              ? `Open Neo Connect Campus Messenger (${messengerUnread} unread)`
              : "Open Neo Connect Campus Messenger"
          }
          title="Neo Connect (Classmates)"
          onClick={() => {
            setOrbExpanded(false);
            setActivePanel("messenger");
          }}
          style={{
            position: "absolute",
            inset: 0,
            margin: "auto",
            width: "50px",
            height: "50px",
            borderRadius: "50%",
            overflow: "visible",
            background:
              messengerUnread > 0 && orbExpanded
                ? "rgba(254, 226, 226, 0.96)"
                : "var(--ms-surface, #FFFFFF)",
            border: `2px solid ${messengerUnread > 0 && orbExpanded ? "#DC2626" : "#9F1239"}`,
            boxShadow: "0 8px 22px rgba(159, 18, 57, 0.26)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
            transform: orbExpanded
              ? "translate(-78px, -16px) scale(1)"
              : "translate(0px, 0px) scale(0.4)",
            opacity: orbExpanded ? 1 : 0,
            pointerEvents: orbExpanded ? "auto" : "none",
            transition:
              "transform 0.46s cubic-bezier(0.34, 1.56, 0.64, 1) 0.04s, opacity 0.25s ease",
          }}
        >
          <img
            src={maroonLogo}
            alt="Neo Connect"
            style={{ width: "34px", height: "34px", objectFit: "contain", pointerEvents: "none" }}
          />
          <UnreadBadge count={messengerUnread} />
          {orbExpanded && (
            <span
              className={`neo-orb-label neo-orb-label-red ${messengerUnread > 0 ? "neo-orb-label-alert" : ""}`}
            >
              Neo Connect{messengerUnread > 0 ? ` · ${messengerUnread} new` : ""}
            </span>
          )}
        </button>

        {/* Main Hub Orb: Neo Logo ↔ Morphs to X (blinks full red when unread > 0) */}
        <button
          type="button"
          data-no-water="true"
          className={!orbExpanded && totalUnread > 0 ? "neo-orb-alert-blink" : undefined}
          aria-label={
            orbExpanded
              ? "Close quick chat menu"
              : totalUnread > 0
                ? `Open Neo AI & Campus Chat (${totalUnread} unread)`
                : "Open Neo AI & Campus Chat"
          }
          aria-expanded={orbExpanded}
          onClick={() => setOrbExpanded((prev) => !prev)}
          style={{
            position: "relative",
            width: "58px",
            height: "58px",
            borderRadius: "50%",
            overflow: "visible",
            background: orbExpanded
              ? "#1E1612"
              : totalUnread > 0
                ? "rgba(254, 226, 226, 0.98)"
                : "var(--ms-surface, #FFFFFF)",
            border: `2.5px solid ${
              orbExpanded ? "#C49A6C" : totalUnread > 0 ? "#DC2626" : "var(--theme-color-900)"
            }`,
            boxShadow:
              totalUnread > 0 && !orbExpanded
                ? "0 0 0 0 rgba(220, 38, 38, 0.7), 0 8px 26px rgba(220, 38, 38, 0.45)"
                : "0 8px 24px rgba(0, 0, 0, 0.2)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
            transform: orbExpanded ? "rotate(90deg) scale(0.95)" : "rotate(0deg) scale(1)",
            transition:
              "transform 0.34s cubic-bezier(0.34, 1.56, 0.64, 1), background 0.25s ease, border-color 0.25s ease",
          }}
        >
          {orbExpanded ? (
            <X size={22} color="#FFFFFF" />
          ) : (
            <img
              src={purpleLogo}
              alt="Neo"
              style={{ width: "36px", height: "36px", objectFit: "contain", pointerEvents: "none" }}
            />
          )}
          {!orbExpanded && <UnreadBadge count={totalUnread} />}
        </button>
      </div>

      {/* ── NEO CONNECT CAMPUS MESSENGER ─────────────────────────────── */}
      <NeoCampusMessenger
        isOpen={isMessengerOpen}
        onClose={() => setActivePanel("none")}
        onUnreadChange={setMessengerUnread}
        onRequestOpen={() => {
          setOrbExpanded(false);
          setActivePanel("messenger");
        }}
      />

      {/* ── NEO AI ASSISTANT CHAT PANEL ──────────────────────────────── */}
      <div
        role="dialog"
        aria-label="Neo AI Financial Assistant"
        style={{
          position: "fixed",
          bottom: "calc(72px + 8px + env(safe-area-inset-bottom, 0px))",
          right: "16px",
          left: "auto",
          zIndex: 1001,
          width: "clamp(320px, 92vw, 400px)",
          height: "min(600px, 82dvh)",
          borderRadius: "18px",
          background: "var(--ms-surface, #FFFFFF)",
          border: "1px solid var(--ms-border, rgba(0, 0, 0, 0.1))",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.22), 0 4px 12px rgba(0, 0, 0, 0.08)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          transformOrigin: "bottom right",
          opacity: isAiOpen ? 1 : 0,
          transform: isAiOpen ? "scale(1) translateY(0)" : "scale(0.88) translateY(24px)",
          pointerEvents: isAiOpen ? "auto" : "none",
          visibility: isAiOpen ? "visible" : "hidden",
          transition: "all 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        {/* HEADER */}
        <div
          style={{
            background:
              "linear-gradient(135deg, var(--theme-color-900) 0%, var(--theme-color-500) 100%)",
            padding: "14px 16px",
            display: "flex",
            alignItems: "center",
            gap: "11px",
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "10px",
              background: "rgba(255, 255, 255, 0.96)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              boxShadow: "0 2px 6px rgba(0, 0, 0, 0.14)",
            }}
          >
            <img
              src={purpleLogo}
              alt="Neo AI"
              style={{ width: "22px", height: "22px", objectFit: "contain" }}
            />
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ color: "#FFFFFF", fontWeight: 800, fontSize: "0.92rem" }}>
                Neo AI
              </span>
              <span
                style={{
                  fontSize: "0.62rem",
                  fontWeight: 700,
                  color: "#FFFFFF",
                  background: "rgba(255, 255, 255, 0.2)",
                  padding: "1px 6px",
                  borderRadius: "999px",
                }}
              >
                Copilot
              </span>
            </div>
            <div
              style={{
                color: "rgba(255, 255, 255, 0.82)",
                fontSize: "0.7rem",
                display: "flex",
                alignItems: "center",
                gap: "5px",
                marginTop: "2px",
              }}
            >
              <span
                style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  background: "#34D399",
                  display: "inline-block",
                  boxShadow: "0 0 6px #34D399",
                }}
              />
              Online · Financial Assistant
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            <button
              type="button"
              aria-label="Start new conversation"
              title="New chat"
              onClick={handleResetChat}
              style={{
                width: "28px",
                height: "28px",
                background: "rgba(255, 255, 255, 0.16)",
                border: "none",
                color: "#FFFFFF",
                cursor: "pointer",
                borderRadius: "8px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <RotateCcw size={14} />
            </button>
            <button
              type="button"
              aria-label="Close Neo AI Assistant"
              title="Close"
              onClick={() => setActivePanel("none")}
              style={{
                width: "28px",
                height: "28px",
                background: "rgba(255, 255, 255, 0.16)",
                border: "none",
                color: "#FFFFFF",
                cursor: "pointer",
                borderRadius: "8px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* MESSAGES AREA */}
        <div
          className="neo-ai-scroll"
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "16px 14px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            background: "var(--theme-color-50, #FAF7F2)",
          }}
        >
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: isUser ? "flex-end" : "flex-start",
                  gap: "6px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-end",
                    gap: "7px",
                    maxWidth: "88%",
                  }}
                >
                  {!isUser && (
                    <div
                      style={{
                        width: "24px",
                        height: "24px",
                        borderRadius: "50%",
                        background: "var(--ms-surface, #FFFFFF)",
                        border: "1px solid var(--ms-border, rgba(0, 0, 0, 0.1))",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        marginBottom: "2px",
                      }}
                    >
                      <img
                        src={purpleLogo}
                        alt=""
                        style={{ width: "15px", height: "15px", objectFit: "contain" }}
                      />
                    </div>
                  )}

                  <div
                    style={{
                      background: isUser
                        ? "var(--theme-color-900)"
                        : "var(--ms-surface, #FFFFFF)",
                      color: isUser ? "#FFFFFF" : "var(--ms-text-main, #241A14)",
                      border: isUser
                        ? "none"
                        : "1px solid var(--ms-border, rgba(0, 0, 0, 0.08))",
                      boxShadow: isUser
                        ? "0 2px 6px rgba(0, 0, 0, 0.12)"
                        : "0 1px 2px rgba(0, 0, 0, 0.04)",
                      padding: "10px 13px",
                      borderRadius: isUser
                        ? "14px 14px 4px 14px"
                        : "14px 14px 14px 4px",
                      fontSize: "0.82rem",
                      lineHeight: 1.55,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {msg.isEscalationNotice && (
                      <div
                        style={{
                          fontSize: "0.68rem",
                          color: "#D97706",
                          fontWeight: 700,
                          marginBottom: "4px",
                        }}
                      >
                        ESCALATION NOTICE
                      </div>
                    )}
                    {renderFormattedText(msg.text)}
                  </div>
                </div>

                {(msg.actions?.length ?? 0) > 0 && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px",
                      paddingLeft: isUser ? 0 : "31px",
                      maxWidth: "92%",
                    }}
                  >
                    {msg.actions!.map((action, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => handleAction(action)}
                        className="neo-ai-action-pill"
                        style={{
                          background: "var(--ms-surface, #FFFFFF)",
                          border: "1px solid var(--ms-border, rgba(0, 0, 0, 0.12))",
                          borderRadius: "9px",
                          padding: "6px 10px",
                          fontSize: "0.73rem",
                          color: "var(--theme-color-900)",
                          cursor: "pointer",
                          fontWeight: 700,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                        }}
                      >
                        {getActionIcon(action.actionType)}
                        <span>{stripLeadingEmoji(action.label)}</span>
                      </button>
                    ))}
                  </div>
                )}

                <span
                  style={{
                    fontSize: "0.65rem",
                    color: "var(--ms-text-muted, #8C7A6A)",
                    paddingLeft: isUser ? 0 : "31px",
                    paddingRight: isUser ? "2px" : 0,
                  }}
                >
                  {formatMessageTime(msg.ts)}
                </span>
              </div>
            );
          })}

          {typing && (
            <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
              <div
                style={{
                  width: "24px",
                  height: "24px",
                  borderRadius: "50%",
                  background: "var(--ms-surface, #FFFFFF)",
                  border: "1px solid var(--ms-border, rgba(0, 0, 0, 0.1))",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <img
                  src={purpleLogo}
                  alt=""
                  style={{ width: "15px", height: "15px", objectFit: "contain" }}
                />
              </div>
              <div
                style={{
                  background: "var(--ms-surface, #FFFFFF)",
                  border: "1px solid var(--ms-border, rgba(0, 0, 0, 0.08))",
                  borderRadius: "14px 14px 14px 4px",
                  padding: "8px 12px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <span style={{ display: "inline-flex", gap: "4px" }}>
                  {[0.1, 0.22, 0.34].map((d) => (
                    <span
                      key={d}
                      style={{
                        width: "6px",
                        height: "6px",
                        borderRadius: "50%",
                        background: "var(--theme-color-900)",
                        animation: `neo-ai-bounce 1.2s ${d}s infinite`,
                      }}
                    />
                  ))}
                </span>
                <span
                  style={{
                    fontSize: "0.73rem",
                    color: "var(--ms-text-muted, #8C7A6A)",
                    fontWeight: 600,
                  }}
                >
                  Thinking…
                </span>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* QUICK PROMPTS */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "6px",
            padding: "10px 14px 8px",
            flexShrink: 0,
            background: "var(--ms-surface, #FFFFFF)",
            borderTop: "1px solid var(--ms-border, rgba(0, 0, 0, 0.07))",
          }}
        >
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => void send(chip)}
              className="neo-ai-chip"
              style={{
                background: "var(--theme-color-50, #FDF9F3)",
                border: "1px solid var(--ms-border, rgba(0, 0, 0, 0.1))",
                borderRadius: "999px",
                padding: "4px 10px",
                fontSize: "0.71rem",
                color: "var(--ms-text-main, #241A14)",
                cursor: "pointer",
                fontWeight: 600,
                whiteSpace: "nowrap",
              }}
            >
              {chip}
            </button>
          ))}
        </div>

        {/* COMPOSER */}
        <div
          style={{
            padding: "8px 14px 14px",
            background: "var(--ms-surface, #FFFFFF)",
            flexShrink: 0,
          }}
        >
          <div
            className="neo-ai-composer"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "5px 6px 5px 14px",
              borderRadius: "14px",
              border: "1px solid var(--ms-border, rgba(0, 0, 0, 0.14))",
              background: "var(--theme-color-50, #FDF9F3)",
            }}
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void send()}
              placeholder="Ask about fees, payments, receipts…"
              style={{
                flex: 1,
                border: "none",
                background: "transparent",
                padding: "6px 0",
                fontSize: "0.84rem",
                outline: "none",
                color: "var(--ms-text-main, #241A14)",
                minWidth: 0,
              }}
            />
            <button
              type="button"
              aria-label="Send message"
              onClick={() => void send()}
              disabled={!input.trim()}
              style={{
                background: input.trim()
                  ? "var(--theme-color-900)"
                  : "rgba(102, 86, 74, 0.14)",
                border: "none",
                borderRadius: "10px",
                width: "34px",
                height: "34px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: input.trim() ? "pointer" : "default",
                flexShrink: 0,
              }}
            >
              <Send size={15} color={input.trim() ? "#FFFFFF" : "var(--ms-text-muted, #8C7A6A)"} />
            </button>
          </div>
        </div>
      </div>

      <style>{`
        .neo-orb-label {
          position: absolute;
          right: calc(100% + 8px);
          top: 50%;
          transform: translateY(-50%);
          background: #1E1612;
          color: #FFFFFF;
          font-size: 0.68rem;
          font-weight: 700;
          padding: 3px 9px;
          border-radius: 999px;
          white-space: nowrap;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
          pointer-events: none;
        }
        .neo-orb-label-red {
          background: #9F1239;
        }
        .neo-orb-label-alert {
          background: #DC2626 !important;
          box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.9), 0 4px 14px rgba(220, 38, 38, 0.6) !important;
        }
        .neo-orb-alert-blink {
          animation: neo-orb-red-blink 1.25s ease-in-out infinite !important;
        }
        .neo-unread-badge {
          animation: neo-badge-pulse 1.25s ease-in-out infinite;
        }
        @keyframes neo-orb-red-blink {
          0%, 100% {
            box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.75), 0 8px 24px rgba(220, 38, 38, 0.45);
            background-color: #FEE2E2;
            border-color: #DC2626;
          }
          50% {
            box-shadow: 0 0 0 11px rgba(220, 38, 38, 0), 0 8px 28px rgba(220, 38, 38, 0.75);
            background-color: #FECACA;
            border-color: #EF4444;
          }
        }
        @keyframes neo-badge-pulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.12); }
        }
        @media (prefers-reduced-motion: reduce) {
          .neo-orb-alert-blink, .neo-unread-badge { animation: none !important; }
        }
        @keyframes neo-ai-bounce {
          0%, 100% { transform: translateY(0); opacity: 0.45; }
          50%       { transform: translateY(-3px); opacity: 1; }
        }
        .neo-ai-scroll::-webkit-scrollbar { width: 4px; }
        .neo-ai-scroll::-webkit-scrollbar-track { background: transparent; }
        .neo-ai-scroll::-webkit-scrollbar-thumb { background: rgba(102, 86, 74, 0.25); border-radius: 4px; }
        .neo-ai-composer:focus-within {
          border-color: var(--theme-color-900) !important;
          box-shadow: 0 0 0 3px var(--theme-transparent) !important;
        }
        .neo-ai-action-pill:hover {
          border-color: var(--theme-color-900) !important;
          background: var(--theme-color-50, #FDF9F3) !important;
        }
        .neo-ai-chip:hover {
          border-color: var(--theme-color-900) !important;
          color: var(--theme-color-900) !important;
        }
      `}</style>
    </>
  );
}
