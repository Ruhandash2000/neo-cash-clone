import { useEffect, useState } from "react";
import { Transaction, useNeoStore } from "@/lib/neo-cash-store";
import { Printer, X, ShieldCheck, Download, Lock, Copy, Check } from "lucide-react";
import purpleLogo from "@/assets/neo-purple-logo.png";
import { generatePaymentReceipt } from "@/lib/receipt-generator";

function formatReceiptDate(raw?: string): string {
  if (!raw || !raw.trim()) return "—";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function ReceiptModal({
  transaction,
  onClose,
}: {
  transaction: Transaction;
  onClose: () => void;
}) {
  const [store] = useNeoStore();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const raw = transaction as unknown as Record<string, unknown>;
  const receiptNumber =
    transaction.receiptNumber ||
    (typeof raw["receipt_number"] === "string" ? raw["receipt_number"] : "") ||
    `RC-${String(transaction.id || "00000000").slice(0, 8).toUpperCase()}`;

  const rawDate =
    transaction.date ||
    (typeof raw["occurred_at"] === "string" ? raw["occurred_at"] : "") ||
    (typeof raw["created_at"] === "string" ? raw["created_at"] : "");
  const formattedDate = formatReceiptDate(rawDate);

  const paymentMethod =
    transaction.method ||
    (typeof raw["payment_method"] === "string" ? raw["payment_method"] : "") ||
    (transaction.type === "donation" ? "Available Balance" : "Online Gateway");

  const referenceId =
    transaction.referenceId ||
    (typeof raw["reference_id"] === "string" ? raw["reference_id"] : "") ||
    (typeof raw["gateway_session"] === "string" ? raw["gateway_session"] : "");

  const statusLower = String(transaction.status ?? "").toLowerCase();
  const normalizedStatus: "completed" | "failed" | "pending" =
    statusLower === "success" || statusLower === "completed" || statusLower === "paid"
      ? "completed"
      : statusLower === "failed" || statusLower === "rejected"
        ? "failed"
        : "pending";

  const statusMeta =
    normalizedStatus === "completed"
      ? {
          label: "Completed",
          bg: "rgba(16, 185, 129, 0.14)",
          color: "#047857",
          border: "rgba(16, 185, 129, 0.35)",
        }
      : normalizedStatus === "failed"
        ? {
            label: "Failed",
            bg: "rgba(220, 38, 38, 0.12)",
            color: "#B91C1C",
            border: "rgba(220, 38, 38, 0.35)",
          }
        : {
            label: "Pending",
            bg: "rgba(217, 119, 6, 0.14)",
            color: "#B45309",
            border: "rgba(217, 119, 6, 0.35)",
          };

  const studentName =
    store.currentSessionUser?.fullName || store.studentProfile.name || "Student";
  const studentId =
    store.currentSessionUser?.studentId || store.studentProfile.studentId || "—";
  const institution =
    store.currentSessionUser?.institutionName || store.studentProfile.institution || "—";
  const department =
    store.currentSessionUser?.department || store.studentProfile.department || "";
  const semester = store.currentSessionUser?.semester || "";
  const departmentAndTerm = [department, semester ? `${semester} Semester` : ""]
    .filter(Boolean)
    .join(" · ") || "—";

  const amountValue = Number(transaction.amount || 0);

  const handleCopyReceipt = async () => {
    try {
      await navigator.clipboard.writeText(receiptNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadPDF = () => {
    generatePaymentReceipt({
      receiptNumber,
      transactionId: transaction.id || "N/A",
      studentName,
      studentId,
      institution,
      ...(departmentAndTerm !== "—" ? { department: departmentAndTerm } : {}),
      paymentFor: transaction.title || "Payment",
      amount: amountValue,
      method: paymentMethod,
      status: normalizedStatus,
      paidAt: rawDate || new Date().toISOString(),
      ...(referenceId ? { referenceId } : {}),
    });
  };

  const handlePrint = () => window.print();

  return (
    <div
      className="ms-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Digital payment receipt"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={{ padding: "16px" }}
    >
      <div
        className="ms-modal"
        style={{
          width: "100%",
          maxWidth: "540px",
          maxHeight: "90dvh",
          overflowY: "auto",
          background: "var(--ms-surface, #FFFFFF)",
          color: "var(--ms-text-main, #241A14)",
          padding: "28px",
          borderRadius: "20px",
          border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
          boxShadow: "0 20px 60px rgba(0, 0, 0, 0.25)",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            marginBottom: "18px",
            borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
            paddingBottom: "14px",
          }}
        >
          <div>
            <img src={purpleLogo} alt="Neo Cash AI" style={{ height: "34px", width: "auto" }} />
            <span
              style={{
                display: "block",
                fontSize: "0.78rem",
                color: "var(--ms-text-muted, #66564A)",
                marginTop: "4px",
                fontWeight: 600,
              }}
            >
              Official Institutional Financial Digital Receipt
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            style={{
              background: "transparent",
              border: "none",
              cursor: "pointer",
              color: "var(--ms-text-muted, #66564A)",
              width: "32px",
              height: "32px",
              borderRadius: "8px",
              display: "grid",
              placeItems: "center",
            }}
          >
            <X size={19} />
          </button>
        </div>

        {/* Receipt Body */}
        <div style={{ display: "flex", flexDirection: "column", gap: "14px", fontSize: "0.88rem" }}>
          <div
            style={{
              background: "var(--theme-color-50, #FDF9F3)",
              padding: "13px 16px",
              borderRadius: "12px",
              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <div>
              <span
                style={{
                  fontSize: "0.7rem",
                  color: "var(--ms-text-muted, #66564A)",
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  fontWeight: 700,
                }}
              >
                Receipt Number
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "2px" }}>
                <p
                  style={{
                    margin: 0,
                    fontWeight: 800,
                    color: "var(--theme-color-900, #D35400)",
                    fontSize: "1.05rem",
                    fontFeatureSettings: "'tnum'",
                  }}
                >
                  {receiptNumber}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyReceipt()}
                  title="Copy receipt number"
                  aria-label="Copy receipt number"
                  style={{
                    background: "transparent",
                    border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                    color: copied ? "#047857" : "var(--ms-text-muted, #66564A)",
                    borderRadius: "6px",
                    padding: "3px 6px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "3px",
                    fontSize: "0.7rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <span
              style={{
                background: "rgba(16, 185, 129, 0.12)",
                color: "#047857",
                padding: "4px 11px",
                borderRadius: "999px",
                fontSize: "0.73rem",
                fontWeight: 800,
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                border: "1px solid rgba(16, 185, 129, 0.3)",
                whiteSpace: "nowrap",
              }}
            >
              <ShieldCheck size={14} /> VERIFIED &amp; SEALED
            </span>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
              gap: "12px",
              borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.22))",
              paddingBottom: "14px",
            }}
          >
            <div>
              <span style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                Student Name
              </span>
              <p style={{ margin: "2px 0 0", fontWeight: 700 }}>{studentName}</p>
            </div>
            <div>
              <span style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                Student ID
              </span>
              <p style={{ margin: "2px 0 0", fontWeight: 700, fontFeatureSettings: "'tnum'" }}>
                {studentId}
              </p>
            </div>
            <div>
              <span style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                Institution
              </span>
              <p style={{ margin: "2px 0 0", fontWeight: 700 }}>{institution}</p>
            </div>
            <div>
              <span style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                Department &amp; Term
              </span>
              <p style={{ margin: "2px 0 0", fontWeight: 700 }}>{departmentAndTerm}</p>
            </div>
          </div>

          <div
            style={{
              borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.22))",
              paddingBottom: "14px",
            }}
          >
            <span style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
              Payment Purpose / Item Description
            </span>
            <p style={{ margin: "4px 0 0", fontWeight: 800, fontSize: "1.02rem" }}>
              {transaction.title || "Institutional Payment"}
            </p>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
              gap: "12px",
              borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.22))",
              paddingBottom: "14px",
            }}
          >
            <div>
              <span style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                Date &amp; Time
              </span>
              <p style={{ margin: "2px 0 0", fontWeight: 600 }}>{formattedDate}</p>
            </div>
            <div>
              <span style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                Payment Method
              </span>
              <p style={{ margin: "2px 0 0", fontWeight: 600 }}>{paymentMethod}</p>
            </div>
            <div>
              <span style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                Reference ID
              </span>
              <p
                style={{
                  margin: "2px 0 0",
                  fontWeight: 600,
                  wordBreak: "break-all",
                  fontSize: "0.82rem",
                }}
              >
                {referenceId || "—"}
              </p>
            </div>
            <div>
              <span style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
                Status
              </span>
              <div style={{ marginTop: "4px" }}>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    padding: "2px 10px",
                    borderRadius: "999px",
                    fontSize: "0.74rem",
                    fontWeight: 800,
                    background: statusMeta.bg,
                    color: statusMeta.color,
                    border: `1px solid ${statusMeta.border}`,
                  }}
                >
                  {statusMeta.label}
                </span>
              </div>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              paddingTop: "4px",
              gap: "12px",
            }}
          >
            <span style={{ fontWeight: 800, fontSize: "1.02rem" }}>Total Amount Cleared:</span>
            <span
              style={{
                fontWeight: 900,
                fontSize: "1.65rem",
                color: "var(--theme-color-900, #D35400)",
                fontFeatureSettings: "'tnum'",
              }}
            >
              ৳{amountValue.toLocaleString("en-BD")}
            </span>
          </div>

          <div
            style={{
              background: "var(--theme-color-50, #FDF9F3)",
              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
              padding: "10px 14px",
              borderRadius: "12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              textAlign: "center",
              fontSize: "0.75rem",
              color: "var(--ms-text-muted, #66564A)",
              marginTop: "6px",
            }}
          >
            <Lock size={14} style={{ flexShrink: 0, color: "#047857" }} />
            <span>
              Authenticated and cryptographically timestamped by Neo Cash AI Financial System.
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div
          style={{
            display: "flex",
            gap: "10px",
            justifyContent: "flex-end",
            flexWrap: "wrap",
            marginTop: "22px",
          }}
        >
          <button
            type="button"
            onClick={handlePrint}
            style={{
              background: "var(--theme-color-50, #FDF9F3)",
              color: "var(--ms-text-main, #241A14)",
              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
              padding: "10px 16px",
              borderRadius: "12px",
              fontWeight: 700,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "0.85rem",
            }}
          >
            <Printer size={15} /> Print
          </button>
          <button
            type="button"
            onClick={handleDownloadPDF}
            style={{
              background: "var(--theme-color-900, #D35400)",
              color: "#FFFFFF",
              border: "none",
              padding: "10px 18px",
              borderRadius: "12px",
              fontWeight: 700,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "0.85rem",
            }}
          >
            <Download size={15} /> Download PDF Receipt
          </button>
        </div>
      </div>
    </div>
  );
}
