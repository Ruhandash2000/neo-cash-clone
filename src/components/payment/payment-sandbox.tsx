import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, MouseEvent } from "react";
import { Check, Clock3, FlaskConical, History, ShieldAlert, X } from "lucide-react";
import { useNeoStore } from "@/lib/neo-cash-store";
import type { PaymentPurpose } from "@/lib/sslcommerz.functions";

const STORAGE_KEY = "neo_cash_payment_sandbox_v1";

const CHANNELS = {
  "Mobile financial services": ["bKash", "Nagad", "Rocket", "Upay", "Tap"],
  Cards: ["Visa", "Mastercard", "American Express", "DBBL Nexus", "Q-Cash"],
  "Internet banking": [
    "Bank Asia",
    "BRAC Bank",
    "City Bank",
    "Dutch-Bangla Bank",
    "Islami Bank Bangladesh",
    "Mutual Trust Bank",
  ],
} as const;

type ChannelGroup = keyof typeof CHANNELS;
type SimulationResult = "simulated_success" | "pending_review" | "failed" | "cancelled";
type SimulationStatus =
  SimulationResult | "review_approved_simulation" | "review_rejected_simulation";

interface SandboxTransaction {
  id: string;
  purpose: PaymentPurpose;
  amount: number;
  channel: string;
  status: SimulationStatus;
  createdAt: string;
  reviewedAt?: string;
}

interface Props {
  onClose: () => void;
  initialAmount?: number;
  initialPurpose?: PaymentPurpose;
  feeTitle?: string;
  lockedPurpose?: boolean;
}

function isSandboxTransaction(value: unknown): value is SandboxTransaction {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<SandboxTransaction>;
  return (
    typeof item.id === "string" &&
    (item.purpose === "fee_payment" || item.purpose === "wallet_topup") &&
    typeof item.amount === "number" &&
    Number.isFinite(item.amount) &&
    item.amount > 0 &&
    typeof item.channel === "string" &&
    typeof item.createdAt === "string" &&
    [
      "simulated_success",
      "pending_review",
      "failed",
      "cancelled",
      "review_approved_simulation",
      "review_rejected_simulation",
    ].includes(item.status ?? "")
  );
}

function readTransactions(): SandboxTransaction[] {
  if (typeof window === "undefined") return [];
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isSandboxTransaction).slice(0, 50) : [];
  } catch (error) {
    console.warn("Local payment sandbox history could not be read.", error);
    return [];
  }
}

const RESULT_LABELS: Record<SimulationStatus, string> = {
  simulated_success: "Simulated success",
  pending_review: "Pending local review",
  failed: "Simulated failure",
  cancelled: "Simulated cancellation",
  review_approved_simulation: "Locally approved",
  review_rejected_simulation: "Locally rejected",
};

export function PaymentSandboxModal({
  onClose,
  initialAmount = 500,
  initialPurpose = "wallet_topup",
  feeTitle,
  lockedPurpose = false,
}: Props) {
  const [store] = useNeoStore();
  const [tab, setTab] = useState<"checkout" | "activity">("checkout");
  const [amount, setAmount] = useState(String(initialAmount || 500));
  const [purpose, setPurpose] = useState<PaymentPurpose>(initialPurpose);
  const [group, setGroup] = useState<ChannelGroup>("Mobile financial services");
  const [channel, setChannel] = useState<string>(CHANNELS["Mobile financial services"][0]);
  const [result, setResult] = useState<SimulationResult>("simulated_success");
  const [transactions, setTransactions] = useState<SandboxTransaction[]>(readTransactions);
  const [message, setMessage] = useState("");

  const canReview =
    store.currentSessionUser?.role === "admin" || store.currentSessionUser?.role === "head";
  const channels = useMemo(() => CHANNELS[group] as readonly string[], [group]);
  const parsedAmount = Number(amount);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setTransactions(readTransactions());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  if (!import.meta.env.DEV) return null;

  const persist = (next: SandboxTransaction[]) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(0, 50)));
      setTransactions(next.slice(0, 50));
      return true;
    } catch (error) {
      console.error("Local payment sandbox history could not be saved.", error);
      setMessage("Browser storage is unavailable, so this simulation was not saved.");
      return false;
    }
  };

  const simulate = () => {
    if (!Number.isFinite(parsedAmount) || parsedAmount < 1 || parsedAmount > 1_000_000) {
      setMessage("Enter a sandbox amount between ৳1 and ৳10,00,000.");
      return;
    }
    const transaction: SandboxTransaction = {
      id: `SIM-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      purpose,
      amount: Math.round(parsedAmount * 100) / 100,
      channel,
      status: result,
      createdAt: new Date().toISOString(),
    };
    if (persist([transaction, ...transactions])) {
      setMessage(
        `${RESULT_LABELS[result]} recorded locally. No real payment, fee, wallet, or database data changed.`,
      );
      setTab("activity");
    }
  };

  const review = (id: string, approved: boolean) => {
    if (!canReview) return;
    const next = transactions.map((transaction) =>
      transaction.id === id && transaction.status === "pending_review"
        ? {
            ...transaction,
            status: approved
              ? ("review_approved_simulation" as const)
              : ("review_rejected_simulation" as const),
            reviewedAt: new Date().toISOString(),
          }
        : transaction,
    );
    persist(next);
    setMessage("Local review saved for this sandbox record only.");
  };

  const formatAmount = (value: number) => `৳${value.toLocaleString("en-BD")}`;
  const closeOnBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <div
      role="presentation"
      onMouseDown={closeOnBackdrop}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(18, 22, 30, 0.74)",
        backdropFilter: "blur(5px)",
        display: "grid",
        placeItems: "center",
        padding: "16px",
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-sandbox-title"
        style={{
          width: "min(760px, 100%)",
          maxHeight: "min(820px, 94vh)",
          overflow: "auto",
          background: "#fffdf9",
          borderRadius: "18px",
          boxShadow: "0 24px 80px rgba(0,0,0,.35)",
          border: "1px solid #ead9c6",
          color: "#241a14",
        }}
      >
        <header
          style={{
            padding: "20px 22px 16px",
            borderBottom: "1px solid #ead9c6",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "16px",
          }}
        >
          <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                background: "#fff0df",
                color: "#b74b0b",
                display: "grid",
                placeItems: "center",
              }}
            >
              <FlaskConical size={21} />
            </div>
            <div>
              <h2 id="payment-sandbox-title" style={{ margin: 0, fontSize: "1.1rem" }}>
                Neo Cash Local Payment Sandbox
              </h2>
              <p style={{ margin: "4px 0 0", color: "#76695f", fontSize: ".78rem" }}>
                Bangladesh payment-channel simulations · developer mode
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close sandbox"
            onClick={onClose}
            style={iconButtonStyle}
          >
            <X size={18} />
          </button>
        </header>

        <div style={{ padding: "18px 22px 22px" }}>
          <div
            role="note"
            style={{
              background: "#fff5e9",
              border: "1px solid #f1c694",
              borderRadius: 10,
              padding: "10px 12px",
              display: "flex",
              gap: 9,
              color: "#7c3d13",
              fontSize: ".8rem",
              lineHeight: 1.45,
              marginBottom: 16,
            }}
          >
            <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              <strong>Simulation only.</strong> This local tool never contacts a payment provider
              and never changes real fees, wallet balances, or Supabase records. Do not enter card,
              PIN, OTP, or account credentials.
            </span>
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            <button
              type="button"
              onClick={() => setTab("checkout")}
              style={tabButtonStyle(tab === "checkout")}
            >
              <FlaskConical size={15} /> Simulate payment
            </button>
            <button
              type="button"
              onClick={() => setTab("activity")}
              style={tabButtonStyle(tab === "activity")}
            >
              <History size={15} /> Local activity ({transactions.length})
            </button>
          </div>

          {tab === "checkout" ? (
            <div
              style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 }}
            >
              <label style={fieldLabelStyle}>
                Payment type
                <select
                  value={purpose}
                  disabled={lockedPurpose}
                  onChange={(event) => setPurpose(event.target.value as PaymentPurpose)}
                  style={inputStyle}
                >
                  <option value="fee_payment">Fee payment{feeTitle ? ` · ${feeTitle}` : ""}</option>
                  <option value="wallet_topup">Wallet top-up</option>
                </select>
              </label>
              <label style={fieldLabelStyle}>
                Amount (BDT)
                <input
                  type="number"
                  min={1}
                  max={1_000_000}
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  style={inputStyle}
                />
              </label>
              <label style={fieldLabelStyle}>
                Payment channel group
                <select
                  value={group}
                  onChange={(event) => {
                    const nextGroup = event.target.value as ChannelGroup;
                    setGroup(nextGroup);
                    setChannel(CHANNELS[nextGroup][0]);
                  }}
                  style={inputStyle}
                >
                  {Object.keys(CHANNELS).map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label style={fieldLabelStyle}>
                Simulated channel
                <select
                  value={channel}
                  onChange={(event) => setChannel(event.target.value)}
                  style={inputStyle}
                >
                  {channels.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label style={{ ...fieldLabelStyle, gridColumn: "1 / -1" }}>
                Test outcome
                <select
                  value={result}
                  onChange={(event) => setResult(event.target.value as SimulationResult)}
                  style={inputStyle}
                >
                  <option value="simulated_success">Simulated success</option>
                  <option value="pending_review">Pending · local admin review</option>
                  <option value="failed">Simulated failure</option>
                  <option value="cancelled">Simulated cancellation</option>
                </select>
              </label>
              <button
                type="button"
                onClick={simulate}
                style={{
                  gridColumn: "1 / -1",
                  border: 0,
                  borderRadius: 10,
                  background: "#b74b0b",
                  color: "#fff",
                  minHeight: 46,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                Run local simulation · {formatAmount(parsedAmount || 0)}
              </button>
            </div>
          ) : (
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  marginBottom: 12,
                  color: "#66564a",
                }}
              >
                <Clock3 size={16} />
                <span style={{ fontSize: ".82rem" }}>
                  Browser-local history only. Admin review changes the simulation record, not a
                  payment.
                </span>
              </div>
              {transactions.length === 0 ? (
                <div style={emptyStyle}>No local payment simulations yet.</div>
              ) : (
                <div style={{ display: "grid", gap: 9 }}>
                  {transactions.map((transaction) => (
                    <article key={transaction.id} style={transactionCardStyle}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 7,
                            alignItems: "center",
                          }}
                        >
                          <strong>{formatAmount(transaction.amount)}</strong>
                          <span style={statusStyle(transaction.status)}>
                            {RESULT_LABELS[transaction.status]}
                          </span>
                        </div>
                        <div style={{ marginTop: 5, fontSize: ".78rem", color: "#76695f" }}>
                          {transaction.channel} ·{" "}
                          {transaction.purpose === "fee_payment" ? "Fee payment" : "Wallet top-up"}
                        </div>
                        <div
                          style={{
                            marginTop: 3,
                            fontSize: ".68rem",
                            color: "#9b8d81",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {transaction.id} ·{" "}
                          {new Date(transaction.createdAt).toLocaleString("en-BD")}
                        </div>
                      </div>
                      {canReview && transaction.status === "pending_review" && (
                        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={() => review(transaction.id, true)}
                            style={reviewButtonStyle(true)}
                          >
                            <Check size={14} /> Approve simulation
                          </button>
                          <button
                            type="button"
                            onClick={() => review(transaction.id, false)}
                            style={reviewButtonStyle(false)}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {message && (
            <p
              role="status"
              style={{ margin: "14px 0 0", color: "#66564a", fontSize: ".78rem", lineHeight: 1.45 }}
            >
              {message}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

const iconButtonStyle: CSSProperties = {
  width: 36,
  height: 36,
  display: "grid",
  placeItems: "center",
  border: "1px solid #ead9c6",
  borderRadius: 9,
  background: "#fff",
  color: "#66564a",
  cursor: "pointer",
};

const fieldLabelStyle: CSSProperties = {
  display: "grid",
  gap: 6,
  fontSize: ".76rem",
  color: "#66564a",
  fontWeight: 700,
};

const inputStyle: CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  minHeight: 42,
  border: "1px solid #ddcbb7",
  borderRadius: 8,
  background: "#fff",
  padding: "8px 10px",
  color: "#241a14",
  font: "inherit",
};

const emptyStyle: CSSProperties = {
  border: "1px dashed #ddcbb7",
  borderRadius: 10,
  padding: 26,
  textAlign: "center",
  color: "#8c7a6a",
  fontSize: ".85rem",
};

const transactionCardStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "12px 13px",
  border: "1px solid #ead9c6",
  borderRadius: 10,
  background: "#fff",
};

function tabButtonStyle(active: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: 7,
    minHeight: 36,
    padding: "0 12px",
    borderRadius: 8,
    border: `1px solid ${active ? "#b74b0b" : "#ead9c6"}`,
    background: active ? "#fff0df" : "#fff",
    color: active ? "#9a3f08" : "#66564a",
    fontSize: ".78rem",
    fontWeight: 700,
    cursor: "pointer",
  };
}

function statusStyle(status: SimulationStatus): CSSProperties {
  const color =
    status === "simulated_success" || status === "review_approved_simulation"
      ? "#147342"
      : status === "failed" || status === "review_rejected_simulation"
        ? "#a52d2d"
        : status === "cancelled"
          ? "#76695f"
          : "#9a5c00";
  return {
    color,
    background: `${color}12`,
    border: `1px solid ${color}35`,
    borderRadius: 999,
    padding: "2px 8px",
    fontSize: ".67rem",
    fontWeight: 700,
  };
}

function reviewButtonStyle(approve: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: 4,
    minHeight: 34,
    padding: "0 9px",
    border: `1px solid ${approve ? "#9bc8ad" : "#dfb1b1"}`,
    borderRadius: 7,
    background: approve ? "#effaf3" : "#fff4f4",
    color: approve ? "#17623a" : "#912a2a",
    fontSize: ".7rem",
    fontWeight: 700,
    cursor: "pointer",
  };
}
