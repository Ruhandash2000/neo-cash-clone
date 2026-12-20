/**
 * Neo Cash AI — Phase 2: College Identity Verification Engine
 *
 * Server-side validation logic for all three identity approaches:
 *
 * Approach A — Email Domain:
 *   Student signs up with their institutional email (e.g. student@du.ac.bd).
 *   We compare the domain against the institution's registered email_domains array.
 *
 * Approach B — Roster Lookup:
 *   Admin uploads a CSV/Excel file. We cross-reference student_id + email
 *   against the uploaded roster table to confirm enrolment.
 *
 * Approach C — OAuth SSO (Google Workspace / Microsoft):
 *   Student signs in via Google OAuth and we verify their hd (hosted domain)
 *   claim matches the institution's configured oauth_domain.
 *
 * All results are written back to profiles.is_verified = true  and a
 * verification_method field so the admin audit trail records how each
 * student was confirmed.
 */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validateDisabledAdmissionRoute } from "./security-validators";

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────
export type VerificationResult =
  | {
      ok: true;
      method: VerificationMethod;
      status: "approved" | "pending";
      institutionId: string;
      institutionName: string;
    }
  | { ok: false; reason: string };

export type VerificationMethod = "email_domain" | "roster_match" | "oauth_sso" | "admin_manual";

export type RosterRow = {
  student_id: string;
  full_name: string;
  email: string;
  department: string;
  class_year?: string;
  section?: string;
  semester?: string;
};

// ─────────────────────────────────────────────────────────────────────────────
// APPROACH A — EMAIL DOMAIN VERIFICATION
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Checks whether the authenticated user's email domain matches any institution
 * that has this domain registered in institutions.email_domains[].
 *
 * Called automatically after email/password sign-up when the email looks
 * institutional (not gmail.com / yahoo.com etc).
 */
export const verifyByEmailDomain = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = data as { institutionId?: string };
    return { institutionId: d?.institutionId ?? null };
  })
  .handler(async () => {
    return validateDisabledAdmissionRoute("email_domain") as VerificationResult;
  });

// ─────────────────────────────────────────────────────────────────────────────
// APPROACH B — ROSTER LOOKUP
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Looks up the student in the uploaded roster for the given institution.
 * Matches on: (student_id OR email) AND institution_id.
 */
export const verifyByRoster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = data as { institutionId: string; studentId: string; email: string };
    if (!d?.institutionId) throw new Error("institutionId is required");
    if (!d?.studentId && !d?.email) throw new Error("studentId or email is required");
    return { institutionId: d.institutionId, studentId: d.studentId ?? "", email: d.email ?? "" };
  })
  .handler(async ({ context, data }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userDb = context.supabase as any;

    const { data: result, error } = await userDb.rpc("submit_admission_request", {
      p_institution_id: data.institutionId,
      p_student_id: data.studentId,
      p_full_name: null,
    });

    if (error) {
      return { ok: false, reason: error.message } as VerificationResult;
    }

    // Validate the RPC returned a known status
    const rpcStatus = result?.status;
    if (rpcStatus !== "approved" && rpcStatus !== "pending") {
      return {
        ok: false,
        reason: `Unexpected admission status: ${String(rpcStatus ?? "missing")}`,
      } as VerificationResult;
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;

    // Fetch institution name for the UI result
    const { data: inst } = await db
      .from("institutions")
      .select("name")
      .eq("id", data.institutionId)
      .single();

    const instName = inst?.name ?? "Your Institution";

    if (rpcStatus === "approved") {
      // Initialize wallet only for verified, approved admissions.
      // Errors are logged but not swallowed silently — a wallet-init
      // failure does NOT block the approved response since the user
      // can retry wallet creation later.
      try {
        const { error: walletError } = await userDb.rpc("ensure_student_wallet", {
          p_institution_id: data.institutionId,
        });
        if (walletError) {
          console.error(
            "[verifyByRoster] Wallet init failed:",
            walletError.code ?? "unknown_error",
          );
        }
      } catch (walletErr: unknown) {
        const msg = walletErr instanceof Error ? walletErr.message : String(walletErr);
        // Log but do not fail the admission — wallet can be retried
        console.error(`[verifyByRoster] Wallet init failed for ${context.userId}: ${msg}`);
      }

      return {
        ok: true,
        status: "approved",
        method: "roster_match",
        institutionId: data.institutionId,
        institutionName: instName,
      } as VerificationResult;
    }

    // Pending — awaiting admin review
    return {
      ok: true,
      status: "pending",
      method: "admin_manual",
      institutionId: data.institutionId,
      institutionName: instName,
    } as VerificationResult;
  });

// ─────────────────────────────────────────────────────────────────────────────
// APPROACH C — OAUTH SSO VERIFICATION (post-login hook)
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Called after a successful Google OAuth sign-in.
 * Checks the user's verified email domain against institutional records.
 * This is the same as email domain check but uses the verified OAuth email
 * from Supabase auth (which Google has already confirmed ownership of).
 */
export const verifyOAuthSSO = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = data as { institutionId?: string };
    return { institutionId: d?.institutionId ?? null };
  })
  .handler(async () => {
    return validateDisabledAdmissionRoute("oauth_sso") as VerificationResult;
  });

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN: ROSTER CSV IMPORT
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Server fn called by the admin roster import component.
 * Accepts a parsed array of student rows and bulk-upserts into student_roster.
 */
export const importStudentRoster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = data as { institutionId: string; rows: RosterRow[]; fileName: string };
    if (!d?.institutionId) throw new Error("institutionId is required");
    if (!Array.isArray(d?.rows) || d.rows.length === 0) throw new Error("No rows to import");
    return d;
  })
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;

    // Verify caller is admin for this institution
    const { data: profile } = await db
      .from("profiles")
      .select("role, institution_id, full_name")
      .eq("id", context.userId)
      .single();

    if (profile?.role !== "admin" && profile?.role !== "head") {
      throw new Error("Only administrators can import student rosters.");
    }
    if (profile.institution_id !== data.institutionId) {
      throw new Error("You can only import rosters for your own institution.");
    }

    // Upsert rows in batches of 200
    const batchSize = 200;
    let imported = 0;
    let rejected = 0;
    const errors: string[] = [];

    for (let i = 0; i < data.rows.length; i += batchSize) {
      const batch = data.rows.slice(i, i + batchSize).map((row) => ({
        institution_id: data.institutionId,
        student_id: row.student_id?.trim(),
        full_name: row.full_name?.trim(),
        email: row.email?.trim().toLowerCase(),
        department: row.department?.trim(),
        class_year: row.class_year?.trim() ?? null,
        section: row.section?.trim() ?? null,
        semester: row.semester?.trim() ?? null,
      }));

      // Validate required fields
      const valid = batch.filter((r) => r.student_id && r.full_name && r.email);
      rejected += batch.length - valid.length;

      if (valid.length === 0) continue;

      const { error: upsertErr } = await db
        .from("student_roster")
        .upsert(valid, { onConflict: "institution_id,student_id" });

      if (upsertErr) {
        errors.push(`Batch ${Math.ceil(i / batchSize) + 1}: ${upsertErr.message}`);
        rejected += valid.length;
      } else {
        imported += valid.length;
      }
    }

    // Record the import in audit log
    await db.from("import_logs").insert({
      institution_id: data.institutionId,
      admin_user_id: context.userId,
      admin_name: profile.full_name ?? "Admin",
      file_name: data.fileName,
      imported_count: imported,
      rejected_count: rejected,
      warning_count: 0,
      status: errors.length === 0 ? "Completed" : imported > 0 ? "Partial Success" : "Failed",
      error_details: errors.length > 0 ? { errors } : null,
    });

    return { imported, rejected, errors };
  });

/**
 * Allows an institution Admin to correct a pending student's registration/student ID
 * (for example, when the submitted ID collides with an already-approved student).
 * Uniqueness is strictly enforced server-side against approved profiles in the same institution.
 */
export const adminUpdatePendingStudentId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const d = input as { targetUserId?: unknown; studentId?: unknown };
    const targetUserId = typeof d?.targetUserId === "string" ? d.targetUserId.trim() : "";
    const studentId = typeof d?.studentId === "string" ? d.studentId.trim() : "";
    if (!targetUserId) {
      throw new Error("Target student is required.");
    }
    if (studentId.length < 1 || studentId.length > 128) {
      throw new Error("Student ID must be between 1 and 128 characters.");
    }
    return { targetUserId, studentId };
  })
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;

    const { data: adminProfile, error: adminErr } = await db
      .from("profiles")
      .select("role, institution_id")
      .eq("id", context.userId)
      .maybeSingle();

    if (adminErr || adminProfile?.role !== "admin" || !adminProfile.institution_id) {
      throw new Error("Unauthorized: Only an institution Admin can update a pending student ID.");
    }

    const { data: targetProfile, error: targetErr } = await db
      .from("profiles")
      .select("id, role, institution_id, admission_status")
      .eq("id", data.targetUserId)
      .maybeSingle();

    if (targetErr || !targetProfile) {
      throw new Error("Student record was not found.");
    }
    if (targetProfile.institution_id !== adminProfile.institution_id) {
      throw new Error("Unauthorized: Student belongs to a different institution.");
    }
    if (targetProfile.role !== "student") {
      throw new Error("Only student accounts can be updated here.");
    }
    if ((targetProfile.admission_status || "pending") !== "pending") {
      throw new Error("Only pending admission requests can have their Student ID edited.");
    }

    const normalizedNewId = data.studentId.toLowerCase();
    const { data: approvedMatches, error: dupErr } = await db
      .from("profiles")
      .select("id, full_name, student_id")
      .eq("institution_id", adminProfile.institution_id)
      .eq("admission_status", "approved")
      .neq("id", data.targetUserId)
      .not("student_id", "is", null);

    if (dupErr) {
      throw new Error("Could not verify Student ID uniqueness. Please retry.");
    }

    const conflict = (approvedMatches ?? []).find(
      (row: { student_id?: string | null }) =>
        typeof row.student_id === "string" && row.student_id.trim().toLowerCase() === normalizedNewId,
    );
    if (conflict) {
      const ownerName =
        typeof conflict.full_name === "string" && conflict.full_name.trim()
          ? conflict.full_name.trim()
          : "another approved student";
      throw new Error(`Student ID "${data.studentId}" is already claimed by ${ownerName}.`);
    }

    const { error: updateErr } = await db
      .from("profiles")
      .update({
        student_id: data.studentId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.targetUserId)
      .eq("institution_id", adminProfile.institution_id)
      .eq("admission_status", "pending");

    if (updateErr) {
      throw new Error("Could not update Student ID. Please retry.");
    }

    return { ok: true, studentId: data.studentId };
  });
