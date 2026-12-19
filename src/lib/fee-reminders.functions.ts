import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Allows an authenticated institution admin/head to trigger the escalating
 * fee reminder schedule & flush pending notification emails on demand.
 */
export const runFeeRemindersNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { drainEmailQueue } = await import("@/lib/email-queue.server");

    // Verify caller role server-side
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: caller } = await (supabaseAdmin as any)
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .maybeSingle();

    if (!caller || !["admin", "head"].includes(String(caller.role))) {
      throw new Error("Only institution admins or heads can run fee reminders.");
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: scheduleResult, error } = await (supabaseAdmin as any).rpc(
      "process_fee_reminder_schedule",
    );
    if (error) {
      throw new Error(error.message || "Failed to process fee reminder schedule.");
    }

    const emailResult = await drainEmailQueue(50);
    return {
      ...(scheduleResult as { student_alerts?: number; admin_alerts?: number }),
      emails: emailResult,
    };
  });

export type SendStudentAlertInput = {
  mode: "individual" | "section" | "cohort" | "department" | "institution";
  targetId?: string;
  title: string;
  body: string;
  urgent?: boolean;
  alertKind?: "payment_reminder" | "overdue_alert" | "partial_followup" | "custom";
};

/**
 * Sends a tenant-scoped alert (in-app real-time popup + Gmail email queue)
 * to an individual student, section, cohort, department, or entire institution.
 */
export const sendStudentAlert = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown): SendStudentAlertInput => {
    if (!value || typeof value !== "object") {
      throw new Error("Invalid alert payload.");
    }
    const input = value as Record<string, unknown>;
    const mode = input["mode"];
    if (
      mode !== "individual" &&
      mode !== "section" &&
      mode !== "cohort" &&
      mode !== "department" &&
      mode !== "institution"
    ) {
      throw new Error("Invalid alert target scope.");
    }
    const targetId = typeof input["targetId"] === "string" ? input["targetId"].trim() : undefined;
    if (mode !== "institution" && !targetId) {
      throw new Error("A target ID is required for scoped alerts.");
    }
    const title = typeof input["title"] === "string" ? input["title"].trim() : "";
    const body = typeof input["body"] === "string" ? input["body"].trim() : "";
    if (!title || title.length > 160) {
      throw new Error("Alert title must be between 1 and 160 characters.");
    }
    if (!body || body.length > 2000) {
      throw new Error("Alert message must be between 1 and 2000 characters.");
    }
    const alertKind = input["alertKind"];
    const validAlertKind =
      alertKind === "payment_reminder" ||
      alertKind === "overdue_alert" ||
      alertKind === "partial_followup" ||
      alertKind === "custom"
        ? alertKind
        : undefined;
    return {
      mode,
      ...(targetId ? { targetId } : {}),
      title,
      body,
      urgent: input["urgent"] === true,
      ...(validAlertKind ? { alertKind: validAlertKind } : {}),
    };
  })
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { drainEmailQueue } = await import("@/lib/email-queue.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;

    const { data: caller, error: callerError } = await db
      .from("profiles")
      .select("role, institution_id")
      .eq("id", context.userId)
      .maybeSingle();

    if (
      callerError ||
      !caller ||
      !["admin", "head"].includes(String(caller.role)) ||
      !caller.institution_id
    ) {
      throw new Error("Only institution admins or heads can send student alerts.");
    }

    let query = db
      .from("profiles")
      .select("id, email, full_name")
      .eq("institution_id", caller.institution_id)
      .eq("role", "student")
      .eq("admission_status", "approved");

    if (data.mode === "individual") query = query.eq("id", data.targetId);
    else if (data.mode === "section") query = query.eq("section_id", data.targetId);
    else if (data.mode === "cohort") query = query.eq("class_id", data.targetId);
    else if (data.mode === "department") query = query.eq("department_id", data.targetId);

    const { data: students, error: studentsError } = await query;
    if (studentsError) {
      throw new Error("Could not load target students for this alert.");
    }
    if (!Array.isArray(students) || students.length === 0) {
      return {
        ok: true,
        notifiedCount: 0,
        emails: { sent: 0, failed: 0, skipped: 0 },
      };
    }

    const nowIso = new Date().toISOString();
    const notifications = students.map((student: { id: string }) => ({
      user_id: student.id,
      title: data.title,
      body: data.body,
      type: "admin_message",
      event_type: data.urgent ? "overdue_red_alert" : "admin_message",
      category: "announcement",
      icon: data.urgent ? "🚨" : "🔔",
      is_read: false,
    }));

    const { error: notifError } = await db.from("notifications").insert(notifications);
    if (notifError) {
      throw new Error(notifError.message || "Failed to save in-app notifications.");
    }

    const emailRows = students
      .filter((s: { email?: string | null }) => typeof s.email === "string" && s.email.includes("@"))
      .map((s: { email: string; full_name?: string | null }) => ({
        to_email: s.email,
        to_name: s.full_name ?? null,
        subject:
          data.urgent && !/^\[?urgent\]?[:\s]/i.test(data.title)
            ? `[URGENT] ${data.title}`
            : data.title,
        template: "direct_admin_alert",
        payload: {
          title: data.title,
          body: data.body,
          urgent: data.urgent === true,
          alertKind: data.alertKind ?? (data.urgent ? "overdue_alert" : "custom"),
        },
        status: "pending",
        scheduled_at: nowIso,
      }));

    if (emailRows.length > 0) {
      const { error: emailInsertError } = await db.from("email_queue").insert(emailRows);
      if (emailInsertError) {
        console.error("[Admin Alert] Could not enqueue emails:", emailInsertError.message);
      }
    }

    const emailResult = await drainEmailQueue(50);
    return {
      ok: true,
      notifiedCount: students.length,
      emails: emailResult,
    };
  });
