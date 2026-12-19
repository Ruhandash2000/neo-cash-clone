import { supabaseAdmin } from "@/integrations/supabase/client.server";

type EmailQueueRow = {
  id: string;
  to_email: string;
  to_name: string | null;
  subject: string;
  template: string;
  payload: Record<string, unknown> | null;
  attempts: number;
};

function renderEmailText(row: EmailQueueRow): string {
  const p = row.payload ?? {};
  const greeting = row.to_name ? `Hello ${row.to_name},` : "Hello,";

  switch (row.template) {
    case "fee_assigned":
      return [
        greeting,
        "",
        `A new institutional fee has been assigned to your Neo Cash account:`,
        `Fee: ${String(p["title"] ?? "Fee")}`,
        `Category: ${String(p["category"] ?? "Tuition")}`,
        `Amount: ৳${String(p["amount"] ?? "")}`,
        `Due Date: ${String(p["due_date"] ?? "")}`,
        "",
        `Sign in to your Neo Cash dashboard to review and pay online.`,
      ].join("\n");

    case "cohort_announcement":
      return [greeting, "", String(p["title"] ?? "Notice"), "", String(p["body"] ?? "")].join("\n");

    case "fee_reminder":
      return [
        greeting,
        "",
        String(p["message"] ?? "You have an upcoming or overdue fee payment on Neo Cash."),
        "",
        `Fee: ${String(p["title"] ?? "")}`,
        `Amount: ৳${String(p["amount"] ?? "")}`,
        `Due Date: ${String(p["due_date"] ?? "")}`,
        "",
        `Please sign in to your Neo Cash dashboard to complete payment.`,
      ].join("\n");

    case "admin_overdue_alert":
      return [
        greeting,
        "",
        `OVERDUE FEE ALERT:`,
        `Student: ${String(p["student_name"] ?? "Student")}${p["student_id"] ? ` (ID: ${String(p["student_id"])})` : ""}`,
        `Fee: ${String(p["title"] ?? "")}`,
        `Amount: ৳${String(p["amount"] ?? "")}`,
        `Due Date: ${String(p["due_date"] ?? "")}`,
        `Overdue By: ${String(p["days_overdue"] ?? "")} day(s)`,
        "",
        `Review student payment status in your Neo Cash Admin Dashboard.`,
      ].join("\n");

    default:
      return `${greeting}\n\n${row.subject}`;
  }
}

/**
 * Processes pending rows in `public.email_queue` via Resend API when RESEND_API_KEY is set.
 * Returns counts of sent, failed, and skipped messages.
 */
export async function drainEmailQueue(limit = 50): Promise<{
  sent: number;
  failed: number;
  skipped: number;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  const { data: rows, error } = await db
    .from("email_queue")
    .select("id, to_email, to_name, subject, template, payload, attempts")
    .eq("status", "pending")
    .lte("scheduled_at", new Date().toISOString())
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error || !Array.isArray(rows) || rows.length === 0) {
    return { sent: 0, failed: 0, skipped: 0 };
  }

  const resendKey = process.env["RESEND_API_KEY"]?.trim();
  const fromEmail =
    process.env["CONTACT_FROM_EMAIL"]?.trim() || "Neo Cash <onboarding@resend.dev>";

  if (!resendKey) {
    return { sent: 0, failed: 0, skipped: rows.length };
  }

  let sent = 0;
  let failed = 0;

  for (const row of rows as EmailQueueRow[]) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [row.to_email],
          subject: row.subject,
          text: renderEmailText(row),
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (res.ok) {
        await db
          .from("email_queue")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            attempts: row.attempts + 1,
            last_error: null,
          })
          .eq("id", row.id);
        sent += 1;
      } else {
        const detail = await res.text().catch(() => `HTTP ${res.status}`);
        await db
          .from("email_queue")
          .update({
            status: row.attempts + 1 >= 3 ? "failed" : "pending",
            attempts: row.attempts + 1,
            last_error: detail.slice(0, 500),
          })
          .eq("id", row.id);
        failed += 1;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      await db
        .from("email_queue")
        .update({
          status: row.attempts + 1 >= 3 ? "failed" : "pending",
          attempts: row.attempts + 1,
          last_error: msg.slice(0, 500),
        })
        .eq("id", row.id);
      failed += 1;
    }
  }

  return { sent, failed, skipped: 0 };
}
