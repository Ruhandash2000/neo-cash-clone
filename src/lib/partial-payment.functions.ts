import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface SupabaseRpcClient {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

function requireText(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") throw new Error(`${label} is required.`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new Error(`${label} must be between ${min} and ${max} characters.`);
  }
  return trimmed;
}

function requireUuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new Error(`${label} is invalid.`);
  }
  return value;
}

function requireSettlementDays(value: unknown): number {
  const days = Number(value);
  if (!Number.isInteger(days) || days < 14 || days > 30) {
    throw new Error("Choose a full-payment deadline between 14 and 30 days.");
  }
  return days;
}

export const createPartialDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as {
      feeId?: unknown;
      requestedAmount?: unknown;
      reason?: unknown;
      guardianName?: unknown;
      guardianPhone?: unknown;
    };
    const requestedAmount = Number(data.requestedAmount);
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      throw new Error("Enter a valid partial-payment amount.");
    }
    return {
      feeId: requireUuid(data.feeId, "Fee"),
      requestedAmount,
      reason: requireText(data.reason, "Reason", 10, 2000),
      guardianName:
        typeof data.guardianName === "string" ? data.guardianName.trim().slice(0, 160) : "",
      guardianPhone:
        typeof data.guardianPhone === "string" ? data.guardianPhone.trim().slice(0, 40) : "",
    };
  })
  .handler(async ({ context, data }) => {
    const client = context.supabase as unknown as SupabaseRpcClient;
    const { data: result, error } = await client.rpc("create_partial_application_draft", {
      p_fee_id: data.feeId,
      p_requested_amount: data.requestedAmount,
      p_reason: data.reason,
      p_hardship_statement: data.reason,
      p_guardian_name: data.guardianName || null,
      p_guardian_phone: data.guardianPhone || null,
    });
    if (error) throw new Error("Could not start the partial-payment application. Please retry.");
    return result as { success: boolean; application_id: string };
  });

export interface SubmitPartialApplicationInput {
  appId: string;
  requestedAmount: number;
  reason: string;
  guardianName?: string;
  guardianPhone?: string;
  guardianRelation?: "mother" | "father";
  approvalMode: "guardian_signature" | "admin_exception";
  settlementDays: number;
  studentIdentityDocId: string;
  guardianIdDocId?: string;
  applicationFormDocId?: string;
}

export const submitPartialApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown): SubmitPartialApplicationInput => {
    const data = input as {
      appId?: unknown;
      requestedAmount?: unknown;
      reason?: unknown;
      guardianName?: unknown;
      guardianPhone?: unknown;
      guardianRelation?: unknown;
      approvalMode?: unknown;
      settlementDays?: unknown;
      studentIdentityDocId?: unknown;
      guardianIdDocId?: unknown;
      applicationFormDocId?: unknown;
    };
    const requestedAmount = Number(data.requestedAmount);
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      throw new Error("Enter a valid partial-payment amount.");
    }
    if (data.approvalMode !== "guardian_signature" && data.approvalMode !== "admin_exception") {
      throw new Error("Choose a valid guardian approval option.");
    }
    if (
      data.guardianRelation !== undefined &&
      data.guardianRelation !== "mother" &&
      data.guardianRelation !== "father"
    ) {
      throw new Error("Choose mother or father as the guardian relationship.");
    }
    return {
      appId: requireUuid(data.appId, "Application"),
      requestedAmount,
      reason: requireText(data.reason, "Reason", 10, 2000),
      guardianName:
        typeof data.guardianName === "string" ? data.guardianName.trim().slice(0, 160) : "",
      guardianPhone:
        typeof data.guardianPhone === "string" ? data.guardianPhone.trim().slice(0, 40) : "",
      ...(data.guardianRelation === "mother" || data.guardianRelation === "father"
        ? { guardianRelation: data.guardianRelation }
        : {}),
      approvalMode: data.approvalMode,
      settlementDays: requireSettlementDays(data.settlementDays),
      studentIdentityDocId: requireUuid(data.studentIdentityDocId, "Student identity document"),
      ...(typeof data.guardianIdDocId === "string"
        ? { guardianIdDocId: requireUuid(data.guardianIdDocId, "Guardian ID") }
        : {}),
      ...(typeof data.applicationFormDocId === "string"
        ? { applicationFormDocId: requireUuid(data.applicationFormDocId, "Application form") }
        : {}),
    };
  })
  .handler(async ({ context, data }) => {
    // Service-role RPC; p_user_id is always taken from the verified JWT context.
    const client = supabaseAdmin as unknown as SupabaseRpcClient;
    const { data: result, error } = await client.rpc("submit_partial_application_v2", {
      p_app_id: data.appId,
      p_user_id: context.userId,
      p_requested_amount: data.requestedAmount,
      p_reason: data.reason,
      p_guardian_name: data.guardianName || null,
      p_guardian_phone: data.guardianPhone || null,
      p_guardian_relation: data.guardianRelation ?? null,
      p_approval_mode: data.approvalMode,
      p_settlement_days: data.settlementDays,
      p_student_identity_doc_id: data.studentIdentityDocId,
      p_guardian_id_doc_id: data.guardianIdDocId ?? null,
      p_application_form_doc_id: data.applicationFormDocId ?? null,
    });
    if (error) throw new Error(error.message || "The application could not be submitted.");
    return result as {
      success: boolean;
      status: string;
      auto_approved: boolean;
      deadline: string | null;
    };
  });

export const getMyStudentIdentityDocument = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const { data: profile, error: profileErr } = await db
      .from("profiles")
      .select("role, full_name")
      .eq("id", context.userId)
      .maybeSingle();
    if (profileErr || profile?.role !== "student") {
      throw new Error("Student profile is unavailable.");
    }

    // Resiliently read Phase 47 NID columns (may not exist before migration runs)
    const { data: nidMeta } = await db
      .from("profiles")
      .select("father_name, mother_name, nid_verified_name, nid_verified_at")
      .eq("id", context.userId)
      .maybeSingle();

    const { data, error } = await db
      .from("document_uploads")
      .select("id, identity_doc_kind, uploaded_at")
      .eq("student_id", context.userId)
      .is("partial_app_id", null)
      .eq("doc_type", "student_identity")
      .order("uploaded_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error("Could not load your identity document.");
    return data
      ? {
          id: String(data.id),
          kind: data.identity_doc_kind as "nid" | "birth_registration",
          uploadedAt: String(data.uploaded_at ?? ""),
          fullName: typeof profile.full_name === "string" ? profile.full_name : "",
          fatherName: typeof nidMeta?.father_name === "string" ? nidMeta.father_name : "",
          motherName: typeof nidMeta?.mother_name === "string" ? nidMeta.mother_name : "",
          nidVerifiedName:
            typeof nidMeta?.nid_verified_name === "string" ? nidMeta.nid_verified_name : "",
          nidVerifiedAt:
            typeof nidMeta?.nid_verified_at === "string" ? nidMeta.nid_verified_at : "",
        }
      : null;
  });

export interface PartialApplicationDocumentLink {
  id: string;
  type: "student_identity" | "guardian_id_card" | "application_form";
  fileName: string;
  url: string;
}

export interface PartialApplicationReviewData {
  documents: PartialApplicationDocumentLink[];
  verification: {
    similarityScore: number | null;
    guardianRelation: "mother" | "father" | null;
    guardianRelationMatched: boolean;
    guardianNameMatched: boolean;
    applicationFormValid: boolean;
    studentParentName: string;
    guardianIdName: string;
    studentNameOnApplication: string;
    reasoning: string;
  } | null;
}

interface DbSignatureVerification {
  similarity_score: number | null;
  guardian_relation: "mother" | "father" | null;
  guardian_relation_matched: boolean;
  guardian_name_matched: boolean;
  application_form_valid: boolean;
  student_parent_name: string | null;
  guardian_id_name: string | null;
  student_name_on_application: string | null;
  ai_reasoning: string | null;
}

export interface StudentStaffDocument {
  id: string;
  docType: "student_identity" | "guardian_id_card" | "application_form";
  identityDocKind: string | null;
  fileName: string;
  uploadedAt: string | null;
  partialAppId: string | null;
  url: string;
}

export const getStudentDocumentsForStaff = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as { studentUserId?: unknown };
    return { studentUserId: requireUuid(data.studentUserId, "Student") };
  })
  .handler(
    async ({
      context,
      data,
    }): Promise<{ documents: StudentStaffDocument[]; walletBalance: number }> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabaseAdmin as any;
      const { data: staff, error: staffError } = await db
        .from("profiles")
        .select("role, institution_id")
        .eq("id", context.userId)
        .maybeSingle();
      if (
        staffError ||
        !staff ||
        !["admin", "head"].includes(String(staff.role)) ||
        !staff.institution_id
      ) {
        throw new Error("Only institution staff can access student documents.");
      }

      const { data: student, error: studentError } = await db
        .from("profiles")
        .select("id, institution_id")
        .eq("id", data.studentUserId)
        .eq("institution_id", staff.institution_id)
        .maybeSingle();
      if (studentError || !student) {
        throw new Error("Student not found in your institution.");
      }

      const [{ data: wallet }, { data: docs, error: docsError }] = await Promise.all([
        db
          .from("wallets")
          .select("available_balance, wallet_balance")
          .eq("user_id", data.studentUserId)
          .eq("institution_id", staff.institution_id)
          .maybeSingle(),
        db
          .from("document_uploads")
          .select(
            "id, doc_type, identity_doc_kind, file_name, storage_path, uploaded_at, partial_app_id",
          )
          .eq("student_id", data.studentUserId)
          .order("uploaded_at", { ascending: false }),
      ]);

      if (docsError) {
        throw new Error("Could not load student documents.");
      }

      const signedDocs = Array.isArray(docs)
        ? (
            await Promise.all(
              docs.map(async (doc: Record<string, unknown>) => {
                const docType = String(doc["doc_type"] ?? "");
                const storagePath = doc["storage_path"];
                if (
                  typeof storagePath !== "string" ||
                  !storagePath ||
                  !["student_identity", "guardian_id_card", "application_form"].includes(docType)
                ) {
                  return null;
                }
                const { data: signed, error } = await db.storage
                  .from("partial-applications")
                  .createSignedUrl(storagePath, 300);
                if (error || !signed?.signedUrl) return null;
                return {
                  id: String(doc["id"]),
                  docType: docType as StudentStaffDocument["docType"],
                  identityDocKind:
                    typeof doc["identity_doc_kind"] === "string"
                      ? doc["identity_doc_kind"]
                      : null,
                  fileName: String(doc["file_name"] ?? "Document"),
                  uploadedAt: typeof doc["uploaded_at"] === "string" ? doc["uploaded_at"] : null,
                  partialAppId:
                    typeof doc["partial_app_id"] === "string" ? doc["partial_app_id"] : null,
                  url: signed.signedUrl,
                } satisfies StudentStaffDocument;
              }),
            )
          ).filter((item): item is StudentStaffDocument => item !== null)
        : [];

      const walletBalance = Number(wallet?.available_balance ?? wallet?.wallet_balance ?? 0);
      return { documents: signedDocs, walletBalance };
    },
  );

export const getPartialApplicationDocumentLinks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as { appId?: unknown };
    return { appId: requireUuid(data.appId, "Application") };
  })
  .handler(async ({ context, data }): Promise<PartialApplicationReviewData> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const { data: staff, error: staffError } = await db
      .from("profiles")
      .select("role, institution_id")
      .eq("id", context.userId)
      .maybeSingle();
    if (staffError || !staff || !["admin", "head"].includes(staff.role) || !staff.institution_id) {
      throw new Error("Institution staff access is required to view application documents.");
    }
    const { data: application, error: appError } = await db
      .from("partial_payment_applications")
      .select(
        "id, user_id, institution_id, status, guardian_approval_mode, student_identity_doc_id, guardian_id_doc_id, application_form_doc_id",
      )
      .eq("id", data.appId)
      .eq("institution_id", staff.institution_id)
      .maybeSingle();
    if (
      appError ||
      !application ||
      !["pending_admin", "forwarded_head"].includes(application.status)
    ) {
      throw new Error("Application documents are unavailable for this review.");
    }
    const documentIds = [
      application.student_identity_doc_id,
      application.guardian_id_doc_id,
      application.application_form_doc_id,
    ].filter((id): id is string => typeof id === "string");
    if (documentIds.length === 0) {
      return { documents: [], verification: null };
    }

    const { data: documents, error: documentsError } = await db
      .from("document_uploads")
      .select("id, doc_type, file_name, storage_path")
      .eq("student_id", application.user_id)
      .in("id", documentIds);
    if (documentsError || !Array.isArray(documents)) {
      throw new Error("Application documents could not be loaded.");
    }
    const links = await Promise.all(
      documents.map(async (document: Record<string, unknown>) => {
        const type = document["doc_type"] as PartialApplicationDocumentLink["type"];
        if (
          !document["storage_path"] ||
          !["student_identity", "guardian_id_card", "application_form"].includes(type)
        ) {
          return null;
        }
        const { data: signed, error } = await db.storage
          .from("partial-applications")
          .createSignedUrl(String(document["storage_path"]), 300);
        if (error || !signed?.signedUrl) return null;
        return {
          id: String(document["id"]),
          type,
          fileName: String(document["file_name"] ?? "Uploaded document").slice(0, 180),
          url: signed.signedUrl,
        } satisfies PartialApplicationDocumentLink;
      }),
    );
    let verification: DbSignatureVerification | null = null;
    if (
      application.guardian_approval_mode === "guardian_signature" &&
      application.guardian_id_doc_id &&
      application.application_form_doc_id
    ) {
      const { data: matchingVerification } = await db
        .from("signature_verifications")
        .select(
          "similarity_score, guardian_relation, guardian_relation_matched, guardian_name_matched, application_form_valid, student_parent_name, guardian_id_name, student_name_on_application, ai_reasoning",
        )
        .eq("partial_app_id", data.appId)
        .eq("student_id", application.user_id)
        .eq("guardian_id_doc_id", application.guardian_id_doc_id)
        .eq("application_doc_id", application.application_form_doc_id)
        .order("verified_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      verification = matchingVerification as DbSignatureVerification | null;
    }
    return {
      documents: links.filter((link): link is PartialApplicationDocumentLink => link !== null),
      verification: verification
        ? {
            similarityScore:
              verification.similarity_score == null ? null : Number(verification.similarity_score),
            guardianRelation:
              verification.guardian_relation === "mother" ||
              verification.guardian_relation === "father"
                ? verification.guardian_relation
                : null,
            guardianRelationMatched: verification.guardian_relation_matched === true,
            guardianNameMatched: verification.guardian_name_matched === true,
            applicationFormValid: verification.application_form_valid === true,
            studentParentName: String(verification.student_parent_name ?? ""),
            guardianIdName: String(verification.guardian_id_name ?? ""),
            studentNameOnApplication: String(verification.student_name_on_application ?? ""),
            reasoning: String(verification.ai_reasoning ?? "").slice(0, 1000),
          }
        : null,
    };
  });

export const adminApproveGuardianException = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as { appId?: unknown; settlementDays?: unknown; notes?: unknown };
    return {
      appId: requireUuid(data.appId, "Application"),
      settlementDays: requireSettlementDays(data.settlementDays),
      notes: requireText(data.notes, "Admin approval note", 5, 1000),
    };
  })
  .handler(async ({ context, data }) => {
    const client = context.supabase as unknown as SupabaseRpcClient;
    const { data: result, error } = await client.rpc("admin_approve_guardian_exception", {
      p_app_id: data.appId,
      p_settlement_days: data.settlementDays,
      p_notes: data.notes,
    });
    if (error) throw new Error(error.message || "Admin approval failed.");
    return result as { success: boolean; status: string; deadline: string };
  });

export const adminReviewPartial = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as { appId?: unknown; action?: unknown; notes?: unknown };
    if (
      data.action !== "forward" &&
      data.action !== "reject" &&
      data.action !== "request_changes"
    ) {
      throw new Error("Invalid Admin review action.");
    }
    return {
      appId: requireUuid(data.appId, "Application"),
      action: data.action,
      notes: typeof data.notes === "string" ? data.notes.trim().slice(0, 1000) : "",
    };
  })
  .handler(async ({ context, data }) => {
    const client = context.supabase as unknown as SupabaseRpcClient;
    const { data: result, error } = await client.rpc("admin_review_partial", {
      p_app_id: data.appId,
      p_action: data.action,
      p_notes: data.notes,
    });
    if (error) throw new Error(error.message);
    return result as { success: boolean; status: string };
  });

export const headReviewPartial = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as {
      appId?: unknown;
      action?: unknown;
      approvedAmount?: unknown;
      newDeadline?: unknown;
      notes?: unknown;
    };
    if (
      data.action !== "approve" &&
      data.action !== "reject" &&
      data.action !== "request_changes"
    ) {
      throw new Error("Invalid Head review action.");
    }
    return {
      appId: requireUuid(data.appId, "Application"),
      action: data.action,
      ...(typeof data.approvedAmount === "number" ? { approvedAmount: data.approvedAmount } : {}),
      ...(typeof data.newDeadline === "string" ? { newDeadline: data.newDeadline } : {}),
      notes: typeof data.notes === "string" ? data.notes.trim().slice(0, 1000) : "",
    };
  })
  .handler(async ({ context, data }) => {
    const client = context.supabase as unknown as SupabaseRpcClient;
    const { data: result, error } = await client.rpc("head_approve_partial", {
      p_app_id: data.appId,
      p_action: data.action,
      p_approved_amount: data.approvedAmount ?? null,
      p_new_deadline: data.newDeadline ?? null,
      p_notes: data.notes,
    });
    if (error) throw new Error(error.message);
    return result as { success: boolean; status: string };
  });
