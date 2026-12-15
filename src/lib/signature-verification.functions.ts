/**
 * Phase 4: AI Signature Verification
 *
 * Uses Gemini 1.5 Flash Vision via Vertex AI (service account auth) to:
 * 1. Accept two uploaded images (ID card + application form)
 * 2. Extract and compare signatures from both
 * 3. Return a similarity score (0–100) and verdict
 *
 * Also handles document upload to Supabase Storage.
 */
"use server";

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validateDocumentUpload } from "./security-validators";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface UploadDocumentInput {
  base64Data: string; // base64-encoded file content
  mimeType: string; // e.g. "image/jpeg"
  fileName: string;
  fileSizeBytes: number;
  docType: "id_card" | "application_form";
  studentId: string;
  partialAppId?: string;
}

export interface UploadDocumentResult {
  ok: boolean;
  docId?: string;
  storagePath?: string;
  error?: string;
}

export interface VerifySignaturesInput {
  idCardBase64: string;
  idCardMimeType: string;
  applicationBase64: string;
  applicationMimeType: string;
  partialAppId: string;
  idCardDocId: string;
  applicationDocId: string;
  studentId: string;
}

export interface SignatureVerificationResult {
  ok: boolean;
  similarityScore?: number;
  verdict?: "verified" | "rejected" | "manual_review";
  reasoning?: string;
  verificationId?: string;
  error?: string;
}

// ─── Upload document to Supabase Storage ─────────────────────────────────────

export const uploadDocumentHandler = async (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  userId: string,
  data: UploadDocumentInput,
): Promise<UploadDocumentResult> => {
  try {
    if (data.partialAppId) {
      const { data: appData, error: appError } = await db
        .from("partial_payment_applications")
        .select("id")
        .eq("id", data.partialAppId)
        .eq("user_id", userId)
        .single();

      if (appError || !appData) {
        return {
          ok: false,
          error: "Unauthorized: Application not found or belongs to another user.",
        };
      }
    }

    // Convert base64 data to buffer using standard web API since we are on edge runtime (or Node via Buffer)
    // Actually, the original code used `data.buffer`. Wait, where does `data.buffer` come from?
    // Let me check if `data.buffer` exists in `UploadDocumentInput`.
    // It is not in the interface! The original code used `const buffer = data.buffer;` which would be undefined if not provided.
    // Let's decode base64Data to Uint8Array instead.

    // We must handle the base64 decoding correctly for Edge runtime
    let base64String = data.base64Data;
    if (base64String.startsWith("data:")) {
      base64String = base64String.split(",")[1] ?? "";
    }
    const byteCharacters = atob(base64String);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const buffer = new Uint8Array(byteNumbers);

    // Safe unique object name from context userId
    const ext =
      data.mimeType === "image/png" ? "png" : data.mimeType === "application/pdf" ? "pdf" : "jpg";
    const safeObjectName = `${Date.now()}_${crypto.randomUUID()}.${ext}`;
    const storagePath = `${userId}/${data.docType}/${safeObjectName}`;

    // Upload to Supabase Storage bucket
    const { error: uploadError } = await db.storage
      .from("partial-applications")
      .upload(storagePath, buffer, {
        contentType: data.mimeType,
        upsert: true,
      });

    if (uploadError) {
      return { ok: false, error: uploadError.message };
    }

    // Record in DB (Private storage, no signed url generated)
    const { data: doc, error: dbError } = await db
      .from("document_uploads")
      .insert({
        student_id: userId,
        partial_app_id: data.partialAppId ?? null,
        doc_type: data.docType,
        storage_path: storagePath,
        public_url: null, // Enforce private access
        file_name: data.fileName,
        file_size_bytes: buffer.length,
        mime_type: data.mimeType,
      })
      .select("id")
      .single();

    if (dbError) {
      // Cleanup storage on DB insert failure
      await db.storage
        .from("partial-applications")
        .remove([storagePath])
        .catch(() => {
          // Ignore cleanup errors to prevent masking the original error
        });
      return { ok: false, error: dbError.message };
    }

    return { ok: true, docId: doc.id, storagePath };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Upload failed" };
  }
};

export const uploadDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = data as UploadDocumentInput;
    return validateDocumentUpload(d);
  })
  .handler(async ({ context, data }): Promise<UploadDocumentResult> => {
    return uploadDocumentHandler(context.supabase, context.userId, data);
  });

// ─── AI Signature Verification ───────────────────────────────────────────────

export const verifySignaturesHandler = async (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  userId: string,
  data: VerifySignaturesInput,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockVertexAI?: any, // Injection point for testing Vertex AI
): Promise<SignatureVerificationResult> => {
  try {
    // Verify ownership of the partial application
    const { data: appData, error: appError } = await db
      .from("partial_payment_applications")
      .select("id")
      .eq("id", data.partialAppId)
      .eq("user_id", userId)
      .single();

    if (appError || !appData) {
      return {
        ok: false,
        error: "Unauthorized: Application not found or belongs to another user.",
      };
    }

    if (data.idCardDocId === data.applicationDocId) {
      return { ok: false, error: "Unauthorized: Duplicate document IDs provided." };
    }

    // Verify ownership and association of both uploaded documents
    const { data: docs, error: docsError } = await db
      .from("document_uploads")
      .select("id, doc_type")
      .eq("student_id", userId)
      .eq("partial_app_id", data.partialAppId)
      .in("id", [data.idCardDocId, data.applicationDocId]);

    if (docsError || !docs || docs.length !== 2) {
      return {
        ok: false,
        error: "Unauthorized: Documents not found or do not belong to this application.",
      };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const types = docs.map((d: any) => d.doc_type);
    if (!types.includes("id_card") || !types.includes("application_form")) {
      return { ok: false, error: "Unauthorized: Missing required document types." };
    }

    // Validate base64 shapes, MIME types, and size limits (throws if invalid)
    validateDocumentUpload({
      base64Data: data.idCardBase64,
      mimeType: data.idCardMimeType,
      docType: "id_card",
      fileName: "id_card_verify",
    });
    validateDocumentUpload({
      base64Data: data.applicationBase64,
      mimeType: data.applicationMimeType,
      docType: "application_form",
      fileName: "application_verify",
    });

    let model;
    if (mockVertexAI) {
      model = mockVertexAI;
    } else {
      const { VertexAI } = await import("@google-cloud/vertexai");
      const project = process.env["GOOGLE_CLOUD_PROJECT"] ?? "neo-cashless";
      const location = process.env["GOOGLE_CLOUD_LOCATION"] ?? "us-central1";

      // Vertex AI uses GOOGLE_APPLICATION_CREDENTIALS env var automatically
      const vertexAI = new VertexAI({ project, location });
      model = vertexAI.getGenerativeModel({ model: "gemini-1.5-flash-001" });
    }

    const prompt = `You are an expert forensic document examiner specializing in handwriting and signature analysis.

You are given two images:
1. IMAGE 1: A National ID card or Student ID card
2. IMAGE 2: A signed application form

Your task:
1. Locate the SIGNATURE on Image 1 (ID card signature field)
2. Locate the SIGNATURE on Image 2 (application form signature)
3. Compare them carefully looking at:
   - Overall shape and flow of strokes
   - Starting and ending points
   - Pressure patterns and stroke thickness
   - Unique flourishes or distinctive marks
   - Letter formations if legible

Respond ONLY with a valid JSON object in this exact format (no markdown, no explanation outside JSON):
{
  "similarityScore": <number 0-100>,
  "verdict": "<verified|rejected|manual_review>",
  "reasoning": "<2-3 sentences explaining your analysis>"
}

Rules:
- similarityScore >= 75 → verdict must be "verified"
- similarityScore 50-74 → verdict must be "manual_review"  
- similarityScore < 50 → verdict must be "rejected"
- If you cannot find a signature in either image, set similarityScore to 0 and verdict to "manual_review"`;

    const result = await model.generateContent({
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            { inlineData: { mimeType: data.idCardMimeType, data: data.idCardBase64 } },
            { inlineData: { mimeType: data.applicationMimeType, data: data.applicationBase64 } },
          ],
        },
      ],
    });

    const raw = (result.response.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();

    // Parse JSON response from Gemini
    let parsed: { similarityScore: number; verdict: string; reasoning: string };
    try {
      // Strip markdown code fences if present
      const clean = raw.replace(/^```json\n?/, "").replace(/\n?```$/, "");
      parsed = JSON.parse(clean) as typeof parsed;
    } catch {
      return { ok: false, error: "Invalid AI response format." };
    }

    const score = Math.min(100, Math.max(0, Number(parsed.similarityScore)));
    if (isNaN(score)) return { ok: false, error: "Invalid similarity score from AI." };

    const rawVerdict = parsed.verdict;
    const validVerdicts = ["verified", "rejected", "manual_review"];
    if (!validVerdicts.includes(rawVerdict)) {
      return { ok: false, error: "Invalid verdict from AI." };
    }

    const verdict = rawVerdict as "verified" | "rejected" | "manual_review";

    const matchStatus = score >= 90 ? "eligible_for_review" : "needs_manual_review";

    await db
      .from("partial_payment_applications")
      .update({
        ai_match_score: score,
        ai_match_status: matchStatus,
        admin_notes: `AI Reasoning: ${parsed.reasoning}`,
      })
      .eq("id", data.partialAppId);

    return {
      ok: true,
      similarityScore: score,
      verdict: matchStatus === "eligible_for_review" ? "verified" : "manual_review", // 'verified' here just means UI shows green check, not DB approved
      reasoning: parsed.reasoning,
      verificationId: data.partialAppId,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "AI verification failed",
    };
  }
};

export const verifySignatures = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => data as VerifySignaturesInput)
  .handler(async ({ context, data }): Promise<SignatureVerificationResult> => {
    return verifySignaturesHandler(context.supabase, context.userId, data);
  });
