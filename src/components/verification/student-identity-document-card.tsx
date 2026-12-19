import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FileImage, Loader2, Upload } from "lucide-react";
import { getMyStudentIdentityDocument } from "@/lib/partial-payment.functions";
import { uploadDocument, type IdentityDocumentKind } from "@/lib/signature-verification.functions";

interface IdentityDocument {
  id: string;
  kind: IdentityDocumentKind;
  uploadedAt: string;
}

export function StudentIdentityDocumentCard({
  userId,
  onDocumentChange,
}: {
  userId: string;
  onDocumentChange?: (document: IdentityDocument | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<IdentityDocumentKind>("nid");
  const [document, setDocument] = useState<IdentityDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");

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
        if (mounted) setMessage("Could not load your saved identity document. Retry the page.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [userId, onDocumentChange]);

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "application/pdf"].includes(file.type)) {
      setMessage("Upload a JPG, PNG, or PDF document.");
      return;
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      setMessage("The document must be smaller than 5 MB.");
      return;
    }
    setUploading(true);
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
      if (!result.ok) throw new Error(result.error || "Upload failed.");
      const updated = await getMyStudentIdentityDocument();
      setDocument(updated);
      onDocumentChange?.(updated);
      setMessage("Identity document saved securely.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not upload the document.");
    } finally {
      setUploading(false);
    }
  };

  const actionColor = "var(--theme-color-900, #D35400)";
  return (
    <section
      aria-labelledby="student-identity-document-heading"
      style={{
        border: "1px solid rgba(196,154,108,.35)",
        borderRadius: 12,
        padding: 16,
        background: "#FFFDF9",
      }}
    >
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        {document ? (
          <CheckCircle2 size={19} color="#047857" aria-hidden="true" />
        ) : (
          <FileImage size={19} color={actionColor} aria-hidden="true" />
        )}
        <div style={{ flex: 1 }}>
          <h3 id="student-identity-document-heading" style={{ margin: 0, fontSize: ".95rem" }}>
            Student identity document <span style={{ color: "#B91C1C" }}>Required</span>
          </h3>
          <p style={{ margin: "5px 0 12px", fontSize: ".8rem", color: "#66564A", lineHeight: 1.5 }}>
            Upload your NID or birth registration showing your mother’s and father’s names. This
            private document is required before applying for partial payment.
          </p>
          {document && !loading && (
            <p
              style={{ margin: "0 0 10px", fontSize: ".78rem", color: "#047857", fontWeight: 700 }}
            >
              Saved: {document.kind === "nid" ? "National ID" : "Birth registration"}
            </p>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select
              aria-label="Identity document type"
              value={kind}
              onChange={(event) => setKind(event.target.value as IdentityDocumentKind)}
              disabled={uploading}
              style={{
                minHeight: 40,
                padding: "7px 10px",
                border: "1px solid rgba(196,154,108,.5)",
                borderRadius: 8,
                color: "#241A14",
                background: "#fff",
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
              disabled={!userId || uploading || loading}
              style={{
                minHeight: 40,
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                border: 0,
                borderRadius: 8,
                padding: "8px 13px",
                background: actionColor,
                color: "#fff",
                fontWeight: 700,
                cursor: uploading ? "wait" : "pointer",
              }}
            >
              {uploading || loading ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Upload size={15} />
              )}
              {uploading ? "Uploading…" : document ? "Replace document" : "Upload document"}
            </button>
          </div>
          {message && (
            <p
              role="status"
              style={{
                margin: "9px 0 0",
                fontSize: ".78rem",
                color: document ? "#047857" : "#B91C1C",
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
