import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FileImage, Loader2, Sparkles, Upload } from "lucide-react";
import { getMyStudentIdentityDocument } from "@/lib/partial-payment.functions";
import {
  extractAndSyncStudentNid,
  uploadDocument,
  type IdentityDocumentKind,
} from "@/lib/signature-verification.functions";
import { useNeoStore } from "@/lib/neo-cash-store";

export interface IdentityDocumentInfo {
  id: string;
  kind: IdentityDocumentKind;
  uploadedAt: string;
  fullName?: string;
  fatherName?: string;
  motherName?: string;
  nidVerifiedName?: string;
  nidVerifiedAt?: string;
}

export function StudentIdentityDocumentCard({
  userId,
  onDocumentChange,
}: {
  userId: string;
  onDocumentChange?: (document: IdentityDocumentInfo | null) => void;
}) {
  const [store, actions] = useNeoStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<IdentityDocumentKind>("nid");
  const [document, setDocument] = useState<IdentityDocumentInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  const applyExtractedResult = (
    baseDoc: IdentityDocumentInfo | null,
    aiRes: Awaited<ReturnType<typeof extractAndSyncStudentNid>>,
  ) => {
    if (aiRes.ok) {
      const merged: IdentityDocumentInfo | null = baseDoc
        ? {
            ...baseDoc,
            ...(aiRes.studentName ? { nidVerifiedName: aiRes.studentName, fullName: aiRes.studentName } : {}),
            ...(aiRes.fatherName ? { fatherName: aiRes.fatherName } : {}),
            ...(aiRes.motherName ? { motherName: aiRes.motherName } : {}),
          }
        : null;
      if (merged) {
        setDocument(merged);
        onDocumentChange?.(merged);
      }
      if (aiRes.nameSynced && aiRes.studentName) {
        actions.updateStudentProfile({ name: aiRes.studentName });
        if (store.currentSessionUser) {
          actions.activateSessionUser({
            ...store.currentSessionUser,
            fullName: aiRes.studentName,
          });
        }
        setMessage(
          `NID verified! Your profile name was updated from "${aiRes.previousName || "previous"}" to "${aiRes.studentName}" to match your NID.`,
        );
      } else {
        setMessage("NID verified and your father's & mother's names are saved securely.");
      }
      setIsError(false);
    } else {
      setIsError(true);
      setMessage(
        aiRes.error ||
          "Document uploaded, but AI could not read the names clearly. Please re-upload a sharper front & back PDF or photo.",
      );
    }
  };

  useEffect(() => {
    let mounted = true;
    if (!userId) {
      setLoading(false);
      return;
    }
    void getMyStudentIdentityDocument()
      .then((result) => {
        if (!mounted) return;
        setDocument(result);
        onDocumentChange?.(result);
      })
      .catch(() => {
        if (mounted) {
          setIsError(true);
          setMessage("Could not load your saved identity document. Retry the page.");
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [userId, onDocumentChange]);

  const handleSyncExistingNid = async () => {
    if (!document?.id) return;
    setExtracting(true);
    setIsError(false);
    setMessage("");
    try {
      const aiRes = await extractAndSyncStudentNid({ data: { docId: document.id } });
      const refreshed = await getMyStudentIdentityDocument();
      const base = refreshed ?? document;
      setDocument(base);
      onDocumentChange?.(base);
      applyExtractedResult(base, aiRes);
    } catch (error) {
      setIsError(true);
      setMessage(error instanceof Error ? error.message : "Could not sync name from your NID.");
    } finally {
      setExtracting(false);
    }
  };

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "application/pdf"].includes(file.type)) {
      setIsError(true);
      setMessage("Upload a clear PDF, JPG, or PNG document.");
      return;
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      setIsError(true);
      setMessage("The document must be smaller than 5 MB.");
      return;
    }
    setUploading(true);
    setIsError(false);
    setMessage("");
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("Could not read the selected file."));
        reader.readAsDataURL(file);
      });
      const result = await uploadDocument({
        data: {
          base64Data: base64,
          mimeType: file.type,
          fileName: file.name,
          fileSizeBytes: file.size,
          docType: "student_identity",
          identityDocKind: kind,
        },
      });
      if (!result.ok || !result.docId) throw new Error(result.error || "Upload failed.");

      setUploading(false);
      setExtracting(true);
      const aiRes = await extractAndSyncStudentNid({ data: { docId: result.docId } });
      const updated = await getMyStudentIdentityDocument();
      const base = updated ?? {
        id: result.docId,
        kind,
        uploadedAt: new Date().toISOString(),
      };
      setDocument(base);
      onDocumentChange?.(base);
      applyExtractedResult(base, aiRes);
    } catch (error) {
      setIsError(true);
      setMessage(error instanceof Error ? error.message : "Could not upload the document.");
    } finally {
      setUploading(false);
      setExtracting(false);
    }
  };

  const actionColor = "var(--theme-color-900, #D35400)";
  const busy = uploading || extracting || loading;

  return (
    <section
      aria-labelledby="student-identity-document-heading"
      style={{
        border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
        borderRadius: 14,
        padding: 18,
        background: "var(--ms-surface, #FFFDF9)",
      }}
    >
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {document ? (
          <CheckCircle2 size={20} color="#047857" aria-hidden="true" style={{ flexShrink: 0 }} />
        ) : (
          <FileImage size={20} color={actionColor} aria-hidden="true" style={{ flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3
            id="student-identity-document-heading"
            style={{
              margin: 0,
              fontSize: "0.96rem",
              fontWeight: 800,
              color: "var(--ms-text-main, #241A14)",
            }}
          >
            Student Identity Document (NID){" "}
            <span style={{ color: "#B91C1C", fontSize: "0.78rem" }}>Required for Partial</span>
          </h3>
          <p
            style={{
              margin: "5px 0 12px",
              fontSize: "0.8rem",
              color: "var(--ms-text-muted, #66564A)",
              lineHeight: 1.55,
            }}
          >
            Upload a clear <strong>PDF containing both front &amp; back</strong> (or a clear photo)
            of your NID / Birth Registration so your <strong>name</strong>,{" "}
            <strong>father&apos;s name</strong>, and <strong>mother&apos;s name</strong> are clearly
            visible. Gemini AI will verify and sync your exact NID name with your profile.
          </p>

          {document && !loading && (
            <div
              style={{
                margin: "0 0 12px",
                padding: "10px 12px",
                borderRadius: 10,
                background: "rgba(4, 120, 87, 0.08)",
                border: "1px solid rgba(4, 120, 87, 0.25)",
                display: "grid",
                gap: 4,
                fontSize: "0.78rem",
              }}
            >
              <div style={{ color: "#047857", fontWeight: 700, display: "flex", gap: 6, alignItems: "center" }}>
                <Sparkles size={13} />
                Saved: {document.kind === "nid" ? "National ID" : "Birth Registration"}
              </div>
              {document.nidVerifiedName && (
                <div style={{ color: "var(--ms-text-main, #241A14)" }}>
                  <strong>Verified Name:</strong> {document.nidVerifiedName}
                </div>
              )}
              {document.fatherName && (
                <div style={{ color: "var(--ms-text-main, #241A14)" }}>
                  <strong>Father&apos;s Name:</strong> {document.fatherName}
                </div>
              )}
              {document.motherName && (
                <div style={{ color: "var(--ms-text-main, #241A14)" }}>
                  <strong>Mother&apos;s Name:</strong> {document.motherName}
                </div>
              )}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select
              aria-label="Identity document type"
              value={kind}
              onChange={(event) => setKind(event.target.value as IdentityDocumentKind)}
              disabled={busy}
              style={{
                minHeight: 40,
                padding: "7px 10px",
                border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.5))",
                borderRadius: 8,
                color: "var(--ms-text-main, #241A14)",
                background: "var(--ms-surface, #FFFFFF)",
              }}
            >
              <option value="nid">National ID (NID)</option>
              <option value="birth_registration">Birth registration</option>
            </select>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
              onChange={handleUpload}
              hidden
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={!userId || busy}
              style={{
                minHeight: 40,
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                border: 0,
                borderRadius: 8,
                padding: "8px 14px",
                background: actionColor,
                color: "#fff",
                fontWeight: 700,
                cursor: busy ? "wait" : "pointer",
              }}
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
              {uploading
                ? "Uploading…"
                : extracting
                  ? "Reading NID with Gemini AI…"
                  : document
                    ? "Replace NID Document"
                    : "Upload Front & Back NID"}
            </button>
            {document && (
              <button
                type="button"
                onClick={() => void handleSyncExistingNid()}
                disabled={!userId || busy}
                style={{
                  minHeight: 40,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.5))",
                  borderRadius: 8,
                  padding: "8px 13px",
                  background: "var(--ms-surface, #FFFFFF)",
                  color: "var(--ms-text-main, #241A14)",
                  fontWeight: 700,
                  cursor: busy ? "wait" : "pointer",
                }}
              >
                <Sparkles size={14} color={actionColor} />
                Sync Name &amp; Parents from NID
              </button>
            )}
          </div>
          {message && (
            <p
              role="status"
              style={{
                margin: "9px 0 0",
                fontSize: "0.78rem",
                fontWeight: 600,
                color: isError ? "#B91C1C" : "#047857",
              }}
            >
              {message}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
