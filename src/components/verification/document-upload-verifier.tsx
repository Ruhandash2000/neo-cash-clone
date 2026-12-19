/**
 * Document Upload + AI Signature Verification Panel (Top-Notch UI/UX)
 *
 * Always-visible side-by-side dashed dropzones (matching the reference design)
 * supporting click + drag-and-drop for PDF, JPG, and PNG:
 *   1. Signed Application Form (guardian signature at bottom-right)
 *   2. Selected Parent's National ID (front & back, name + bottom signature)
 *
 * Automatically ensures a partial-payment draft exists on first upload,
 * shows a live animated AI scan indicator, and displays a 3-point verification
 * checklist (Parent Name Match, Application Valid, Signature Score >= 80%).
 */

import { useState, type DragEvent } from "react";
import {
  Upload,
  CheckCircle2,
  XCircle,
  AlertCircle,
  FileImage,
  FileText,
  Loader2,
  ShieldCheck,
  Eye,
  Sparkles,
  ScanLine,
} from "lucide-react";
import { uploadDocument, verifySignatures } from "@/lib/signature-verification.functions";
import type { SignatureVerificationResult } from "@/lib/signature-verification.functions";

interface Props {
  partialAppId: string;
  ensureDraft?: () => Promise<string | null>;
  studentIdentityDocId: string;
  guardianRelation: "mother" | "father";
  guardianName: string;
  onVerified: (result: SignatureVerificationResult | null) => void;
}

interface DocState {
  file: File | null;
  fileName: string;
  isPdf: boolean;
  preview: string;
  docId: string;
  uploading: boolean;
  uploaded: boolean;
  dragging: boolean;
  error: string | null;
}

const EMPTY_DOC: DocState = {
  file: null,
  fileName: "",
  isPdf: false,
  preview: "",
  docId: "",
  uploading: false,
  uploaded: false,
  dragging: false,
  error: null,
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(",")[1] ?? "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function scoreColor(score: number): string {
  if (score >= 80) return "#047857";
  if (score >= 60) return "#10B981";
  if (score >= 50) return "#D97706";
  return "#DC2626";
}

function scoreLabel(score: number): string {
  if (score >= 80) return "80%+ Match — Eligible for Instant Auto-Approval";
  if (score >= 50) return "Moderate Match — Routed to Admin Review";
  return "Low Confidence — Likely Signature Mismatch";
}

export function DocumentUploadVerifier({
  partialAppId,
  ensureDraft,
  studentIdentityDocId,
  guardianRelation,
  guardianName,
  onVerified,
}: Props) {
  const [idCard, setIdCard] = useState<DocState>({ ...EMPTY_DOC });
  const [appForm, setAppForm] = useState<DocState>({ ...EMPTY_DOC });
  const [resolvedDraftId, setResolvedDraftId] = useState<string>(partialAppId);
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<SignatureVerificationResult | null>(null);

  const activeDraftId = partialAppId || resolvedDraftId;
  const displayGuardian = guardianName.trim() || (guardianRelation === "father" ? "Father" : "Mother");

  const getOrCreateDraftId = async (): Promise<string | null> => {
    if (activeDraftId) return activeDraftId;
    if (!ensureDraft) return null;
    const created = await ensureDraft();
    if (created) setResolvedDraftId(created);
    return created;
  };

  const processFile = async (
    file: File,
    docType: "guardian_id_card" | "application_form",
  ) => {
    const setter = docType === "guardian_id_card" ? setIdCard : setAppForm;
    setResult(null);
    onVerified(null);

    if (!["image/jpeg", "image/png", "application/pdf"].includes(file.type)) {
      setter((prev) => ({
        ...prev,
        dragging: false,
        error: "Upload a PDF, JPG, or PNG file.",
      }));
      return;
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      setter((prev) => ({
        ...prev,
        dragging: false,
        error: "File too large (Max 5 MB).",
      }));
      return;
    }

    const isPdf = file.type === "application/pdf";
    const preview = isPdf ? "" : URL.createObjectURL(file);

    setter({
      file,
      fileName: file.name,
      isPdf,
      preview,
      docId: "",
      uploading: true,
      uploaded: false,
      dragging: false,
      error: null,
    });

    try {
      const appId = await getOrCreateDraftId();
      if (!appId) {
        setter((prev) => ({
          ...prev,
          uploading: false,
          error: "Fill in your requested amount & guardian details first.",
        }));
        return;
      }

      const base64 = await fileToBase64(file);
      const res = await uploadDocument({
        data: {
          base64Data: base64,
          mimeType: file.type,
          fileName: file.name,
          fileSizeBytes: file.size,
          docType,
          partialAppId: appId,
        },
      });

      if (res.ok && res.docId) {
        setter((prev) => ({ ...prev, docId: res.docId!, uploading: false, uploaded: true }));
      } else {
        setter((prev) => ({
          ...prev,
          uploading: false,
          error: res.error ?? "Upload failed. Try again.",
        }));
      }
    } catch (err) {
      setter((prev) => ({
        ...prev,
        uploading: false,
        error: err instanceof Error ? err.message : "Upload failed. Try again.",
      }));
    }
  };

  const handleFileSelect = (
    e: React.ChangeEvent<HTMLInputElement>,
    docType: "guardian_id_card" | "application_form",
  ) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    void processFile(file, docType);
  };

  const handleDrop = (
    e: DragEvent<HTMLLabelElement>,
    docType: "guardian_id_card" | "application_form",
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const setter = docType === "guardian_id_card" ? setIdCard : setAppForm;
    setter((prev) => ({ ...prev, dragging: false }));
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file, docType);
  };

  const handleVerify = async () => {
    if (!idCard.uploaded || !appForm.uploaded) return;
    const appId = await getOrCreateDraftId();
    if (!appId) return;
    if (!guardianName.trim()) {
      setResult({
        ok: false,
        error: "Select your Father or Mother from your NID profile before running the scan.",
      });
      return;
    }

    setVerifying(true);
    setResult(null);

    const res = await verifySignatures({
      data: {
        studentIdentityDocId,
        guardianIdDocId: idCard.docId,
        applicationDocId: appForm.docId,
        partialAppId: appId,
        guardianRelation,
        guardianName,
      },
    });

    setVerifying(false);
    setResult(res);
    if (res.ok) onVerified(res);
  };

  const renderDropzone = ({
    label,
    hint,
    docType,
    state,
    icon,
  }: {
    label: string;
    hint: string;
    docType: "guardian_id_card" | "application_form";
    state: DocState;
    icon: "form" | "nid";
  }) => {
    const setter = docType === "guardian_id_card" ? setIdCard : setAppForm;
    const borderColor = state.uploaded
      ? "rgba(16, 185, 129, 0.7)"
      : state.error
        ? "rgba(220, 38, 38, 0.65)"
        : state.dragging
          ? "var(--theme-color-900, #D35400)"
          : "var(--ms-border, rgba(196, 154, 108, 0.45))";

    return (
      <label
        className="neo-doc-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          if (!state.dragging) setter((prev) => ({ ...prev, dragging: true }));
        }}
        onDragLeave={() => setter((prev) => ({ ...prev, dragging: false }))}
        onDrop={(e) => handleDrop(e, docType)}
        style={{
          border: `1.5px dashed ${borderColor}`,
          borderRadius: "14px",
          padding: "16px 14px 12px",
          background: state.uploaded
            ? "rgba(16, 185, 129, 0.05)"
            : state.dragging
              ? "rgba(211, 84, 0, 0.06)"
              : "var(--theme-color-50, #FAF7F2)",
          cursor: state.uploading ? "wait" : "pointer",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          minHeight: "168px",
          transition: "border-color 0.18s ease, background 0.18s ease, transform 0.18s ease",
        }}
      >
        <input
          type="file"
          accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
          style={{ display: "none" }}
          onChange={(e) => handleFileSelect(e, docType)}
        />

        {state.preview ? (
          <div style={{ position: "relative", flex: 1 }}>
            <img
              src={state.preview}
              alt={label}
              style={{
                width: "100%",
                height: "112px",
                objectFit: "cover",
                borderRadius: "10px",
                display: "block",
              }}
            />
            {state.uploading && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: "rgba(0, 0, 0, 0.45)",
                  borderRadius: "10px",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Loader2 size={24} color="#FFFFFF" className="animate-spin" />
              </div>
            )}
            {state.uploaded && (
              <div
                style={{
                  position: "absolute",
                  top: 7,
                  right: 7,
                  background: "#047857",
                  borderRadius: "999px",
                  padding: "3px",
                  display: "grid",
                  placeItems: "center",
                  boxShadow: "0 2px 8px rgba(0, 0, 0, 0.25)",
                }}
              >
                <CheckCircle2 size={14} color="#FFFFFF" />
              </div>
            )}
          </div>
        ) : state.isPdf && state.fileName ? (
          <div
            style={{
              flex: 1,
              minHeight: "112px",
              borderRadius: "10px",
              background: "rgba(211, 84, 0, 0.08)",
              border: "1px solid rgba(211, 84, 0, 0.22)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              padding: "10px",
              textAlign: "center",
              gap: "6px",
            }}
          >
            {state.uploading ? (
              <Loader2 size={26} color="var(--theme-color-900)" className="animate-spin" />
            ) : (
              <FileText size={30} style={{ color: "var(--theme-color-900)" }} />
            )}
            <span
              style={{
                fontSize: "0.73rem",
                fontWeight: 700,
                color: "var(--ms-text-main, #241A14)",
                wordBreak: "break-word",
                maxWidth: "100%",
              }}
            >
              {state.fileName}
            </span>
          </div>
        ) : (
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              padding: "10px 6px",
            }}
          >
            <div
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "12px",
                background: "rgba(196, 154, 108, 0.14)",
                border: "1px solid rgba(196, 154, 108, 0.28)",
                display: "grid",
                placeItems: "center",
                marginBottom: "10px",
              }}
            >
              {icon === "form" ? (
                <FileText size={22} style={{ color: "#C49A6C" }} />
              ) : (
                <FileImage size={22} style={{ color: "#C49A6C" }} />
              )}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: "0.84rem",
                fontWeight: 800,
                color: "var(--ms-text-main, #241A14)",
                lineHeight: 1.25,
              }}
            >
              {label}
            </p>
            <p
              style={{
                margin: "4px 0 0",
                fontSize: "0.72rem",
                color: "var(--ms-text-muted, #8C7A6A)",
                lineHeight: 1.4,
              }}
            >
              {hint}
            </p>
          </div>
        )}

        <div
          style={{
            marginTop: "10px",
            paddingTop: "8px",
            borderTop: "1px solid rgba(196, 154, 108, 0.18)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "6px",
            fontSize: "0.73rem",
          }}
        >
          {state.uploading ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                color: "var(--theme-color-900)",
                fontWeight: 700,
              }}
            >
              <Loader2 size={13} className="animate-spin" /> Uploading…
            </span>
          ) : state.uploaded ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                color: "#047857",
                fontWeight: 700,
              }}
            >
              <CheckCircle2 size={13} /> Uploaded
            </span>
          ) : state.error ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                color: "#DC2626",
                fontWeight: 600,
              }}
            >
              <XCircle size={13} /> {state.error}
            </span>
          ) : (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                color: "var(--ms-text-muted, #8C7A6A)",
                fontWeight: 600,
              }}
            >
              <Upload size={13} /> Click or drop to upload
            </span>
          )}
          {!state.error && (
            <span style={{ fontSize: "0.66rem", color: "var(--ms-text-muted, #8C7A6A)" }}>
              PDF/JPG/PNG
            </span>
          )}
        </div>
      </label>
    );
  };

  const ResultPanel = () => {
    if (!result) return null;
    if (!result.ok) {
      return (
        <div
          style={{
            background: "rgba(220, 38, 38, 0.07)",
            border: "1px solid rgba(220, 38, 38, 0.3)",
            borderRadius: "12px",
            padding: "12px 14px",
            marginTop: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "4px" }}>
            <XCircle size={16} color="#DC2626" />
            <span style={{ fontWeight: 700, color: "#DC2626", fontSize: "0.86rem" }}>
              Verification Failed
            </span>
          </div>
          <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--ms-text-muted, #66564A)" }}>
            {result.error}
          </p>
        </div>
      );
    }

    const score = result.similarityScore ?? 0;
    const color = scoreColor(score);

    const CheckPill = ({ ok, label }: { ok: boolean | undefined; label: string }) => (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "5px",
          fontSize: "0.72rem",
          fontWeight: 700,
          padding: "4px 10px",
          borderRadius: "999px",
          background: ok ? "rgba(4, 120, 87, 0.1)" : "rgba(220, 38, 38, 0.09)",
          color: ok ? "#047857" : "#DC2626",
          border: `1px solid ${ok ? "rgba(4, 120, 87, 0.25)" : "rgba(220, 38, 38, 0.25)"}`,
        }}
      >
        {ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
        {label}
      </span>
    );

    return (
      <div
        style={{
          background: "var(--ms-surface, #FFFFFF)",
          border: `1.5px solid ${color}45`,
          borderRadius: "14px",
          padding: "16px",
          marginTop: "14px",
        }}
      >
        {/* 3-Point Live Verification Checklist */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "7px", marginBottom: "12px" }}>
          <CheckPill
            ok={Boolean(result.guardianRelationMatched && result.guardianNameMatched)}
            label="Parent Name Match"
          />
          <CheckPill ok={Boolean(result.applicationFormValid)} label="Application Valid" />
          <CheckPill ok={score >= 80} label={`Signature ${score.toFixed(0)}%`} />
        </div>

        {/* Score Bar */}
        <div style={{ marginBottom: "12px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
            <span
              style={{
                fontSize: "0.72rem",
                fontWeight: 700,
                color: "var(--ms-text-muted, #66564A)",
                textTransform: "uppercase",
                letterSpacing: "0.04em",
              }}
            >
              Neural Signature Match Score
            </span>
            <span
              style={{
                fontSize: "1.25rem",
                fontWeight: 900,
                color,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {score.toFixed(0)}%
            </span>
          </div>
          <div
            style={{
              height: "8px",
              background: "rgba(196, 154, 108, 0.22)",
              borderRadius: "999px",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${score}%`,
                height: "100%",
                background: color,
                borderRadius: "999px",
                transition: "width 0.7s ease",
              }}
            />
          </div>
          <p style={{ margin: "6px 0 0", fontSize: "0.75rem", color, fontWeight: 700 }}>
            {scoreLabel(score)}
          </p>
        </div>

        {/* Verdict Badge */}
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            background: `${color}15`,
            border: `1px solid ${color}40`,
            borderRadius: "999px",
            padding: "4px 12px",
            marginBottom: result.aiRewrittenApplication || result.reasoning ? "12px" : 0,
          }}
        >
          {result.verdict === "verified" ? (
            <CheckCircle2 size={13} color={color} />
          ) : result.verdict === "rejected" ? (
            <XCircle size={13} color={color} />
          ) : (
            <AlertCircle size={13} color={color} />
          )}
          <span style={{ fontSize: "0.72rem", fontWeight: 800, color, textTransform: "uppercase" }}>
            {result.verdict === "verified"
              ? "Auto-Approval Ready (80%+)"
              : result.verdict === "rejected"
                ? "Rejected — Re-upload Clear Docs"
                : "Sent for Admin Manual Review"}
          </span>
        </div>

        {/* AI-Rewritten Formal Application */}
        {result.aiRewrittenApplication && (
          <div
            style={{
              background: "rgba(4, 120, 87, 0.06)",
              border: "1px solid rgba(4, 120, 87, 0.22)",
              borderRadius: "10px",
              padding: "10px 12px",
              marginBottom: result.reasoning ? "10px" : 0,
              fontSize: "0.78rem",
              color: "var(--ms-text-main, #241A14)",
              lineHeight: 1.5,
            }}
          >
            <strong style={{ display: "block", color: "#047857", marginBottom: 3, fontSize: "0.74rem" }}>
              AI-Rewritten Formal Application (Sent to Admin)
            </strong>
            {result.aiRewrittenApplication}
          </div>
        )}

        {result.reasoning && (
          <div
            style={{
              background: "var(--theme-color-50, #FDF9F3)",
              borderRadius: "10px",
              padding: "10px 12px",
              fontSize: "0.77rem",
              color: "var(--ms-text-muted, #66564A)",
              lineHeight: 1.45,
              borderLeft: `3px solid ${color}`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "5px", marginBottom: "3px" }}>
              <Eye size={13} color="var(--theme-color-900)" />
              <span
                style={{
                  fontWeight: 700,
                  color: "var(--ms-text-main, #241A14)",
                  fontSize: "0.74rem",
                }}
              >
                AI Analysis
              </span>
            </div>
            {result.reasoning}
          </div>
        )}
      </div>
    );
  };

  const bothUploaded = idCard.uploaded && appForm.uploaded;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {/* Executive Header Strip */}
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: "11px",
          padding: "13px 15px",
          background: "linear-gradient(135deg, #1E1612 0%, #2F231C 100%)",
          borderRadius: "14px",
          border: "1px solid rgba(196, 154, 108, 0.25)",
        }}
      >
        <div
          style={{
            width: "34px",
            height: "34px",
            borderRadius: "10px",
            background: "rgba(211, 84, 0, 0.2)",
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
            marginTop: "1px",
          }}
        >
          <ShieldCheck size={18} color="#FF8C42" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <p style={{ margin: 0, fontSize: "0.88rem", fontWeight: 800, color: "#FFFFFF" }}>
              AI Document &amp; Signature Verification
            </p>
            <span
              style={{
                fontSize: "0.66rem",
                padding: "2px 8px",
                background: "rgba(16, 185, 129, 0.2)",
                color: "#34D399",
                borderRadius: "999px",
                fontWeight: 700,
                border: "1px solid rgba(16, 185, 129, 0.4)",
              }}
            >
              Auto-Approve 80%+
            </span>
          </div>
          <p style={{ margin: "3px 0 0", fontSize: "0.73rem", color: "#D4B499", lineHeight: 1.45 }}>
            Upload both documents below. Place <strong>{displayGuardian}&apos;s</strong> signature
            at the <strong>bottom-right corner</strong> of the application. All documents are sent
            to your Admin for record review.
          </p>
        </div>
      </div>

      {/* Side-by-Side Dashed Upload Dropzones */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))",
          gap: "12px",
        }}
      >
        {renderDropzone({
          label: "Signed Application Form",
          hint: `PDF or photo · ${displayGuardian}'s signature at bottom-right`,
          docType: "application_form",
          state: appForm,
          icon: "form",
        })}
        {renderDropzone({
          label: `${guardianRelation === "father" ? "Father" : "Mother"}'s National ID`,
          hint: "PDF or photo (front & back) · name & bottom signature",
          docType: "guardian_id_card",
          state: idCard,
          icon: "nid",
        })}
      </div>

      {/* Scanning Progress Bar */}
      {verifying && (
        <div
          style={{
            padding: "11px 14px",
            borderRadius: "12px",
            background: "rgba(211, 84, 0, 0.07)",
            border: "1px solid rgba(211, 84, 0, 0.22)",
            display: "flex",
            flexDirection: "column",
            gap: "7px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "0.8rem",
              fontWeight: 700,
              color: "var(--theme-color-900, #D35400)",
            }}
          >
            <ScanLine size={16} />
            <span>Scanning parent name, application &amp; signature with Gemini AI…</span>
          </div>
          <div
            style={{
              height: "5px",
              borderRadius: "999px",
              background: "rgba(211, 84, 0, 0.15)",
              overflow: "hidden",
            }}
          >
            <div className="neo-scan-progress" />
          </div>
        </div>
      )}

      {/* Primary AI Verify Button */}
      {!result && !verifying && (
        <button
          type="button"
          onClick={() => void handleVerify()}
          disabled={!bothUploaded}
          style={{
            width: "100%",
            padding: "12px 16px",
            background: bothUploaded
              ? "var(--theme-color-900, #D35400)"
              : "rgba(196, 154, 108, 0.25)",
            color: bothUploaded ? "#FFFFFF" : "var(--ms-text-muted, #8C7A6A)",
            border: "none",
            borderRadius: "12px",
            fontWeight: 800,
            fontSize: "0.88rem",
            cursor: bothUploaded ? "pointer" : "not-allowed",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "8px",
            transition: "background 0.18s ease",
          }}
        >
          <Sparkles size={15} />
          {bothUploaded
            ? "Run AI Scan & Signature Check (80%+ Auto-Approve)"
            : "Upload Both Documents to Run AI Scan"}
        </button>
      )}

      <ResultPanel />

      {result && result.ok && (
        <button
          type="button"
          onClick={() => {
            setResult(null);
            onVerified(null);
            setIdCard({ ...EMPTY_DOC });
            setAppForm({ ...EMPTY_DOC });
          }}
          style={{
            width: "100%",
            padding: "8px",
            background: "transparent",
            color: "var(--ms-text-muted, #66564A)",
            border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
            borderRadius: "10px",
            fontSize: "0.76rem",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Re-upload &amp; Verify Again
        </button>
      )}

      <style>{`
        .neo-doc-dropzone:hover {
          border-color: var(--theme-color-900, #D35400) !important;
        }
        .neo-scan-progress {
          height: 100%;
          width: 45%;
          border-radius: 999px;
          background: var(--theme-color-900, #D35400);
          animation: neo-scan-slide 1.2s ease-in-out infinite;
        }
        @keyframes neo-scan-slide {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(260%); }
        }
      `}</style>
    </div>
  );
}
