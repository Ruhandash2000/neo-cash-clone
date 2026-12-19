import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type EmailQueueRow = {
  id: string;
  to_email: string;
  to_name: string | null;
  subject: string;
  template: string;
  payload: Record<string, unknown> | null;
  attempts: number;
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

type AlertTheme = {
  headerBg: string;
  pillBg: string;
  pillColor: string;
  pillText: string;
  accent: string;
  tint: string;
  ctaLabel: string;
};

function resolveAlertTheme(row: EmailQueueRow): AlertTheme {
  const p = row.payload ?? {};
  const alertKind = String(p["alertKind"] ?? "").toLowerCase();
  const isUrgent =
    p["urgent"] === true ||
    alertKind === "overdue_alert" ||
    row.template === "admin_overdue_alert";

  if (isUrgent) {
    return {
      headerBg: "linear-gradient(135deg, #B91C1C 0%, #991B1B 100%)",
      pillBg: "rgba(255, 255, 255, 0.2)",
      pillColor: "#FFFFFF",
      pillText: "🚨 URGENT RED ALERT",
      accent: "#DC2626",
      tint: "#FEF2F2",
      ctaLabel: "Pay Overdue Fee Now →",
    };
  }

  if (alertKind === "partial_followup") {
    return {
      headerBg: "linear-gradient(135deg, #1D4ED8 0%, #1E40AF 100%)",
      pillBg: "rgba(255, 255, 255, 0.2)",
      pillColor: "#FFFFFF",
      pillText: "📋 PARTIAL PLAN FOLLOW-UP",
      accent: "#2563EB",
      tint: "#EFF6FF",
      ctaLabel: "Review Installment Plan →",
    };
  }

  if (
    alertKind === "payment_reminder" ||
    row.template === "fee_reminder" ||
    row.template === "fee_assigned"
  ) {
    return {
      headerBg: "linear-gradient(135deg, #D35400 0%, #EA580C 100%)",
      pillBg: "rgba(255, 255, 255, 0.2)",
      pillColor: "#FFFFFF",
      pillText: row.template === "fee_assigned" ? "💳 NEW FEE ASSIGNED" : "💳 PAYMENT REMINDER",
      accent: "#D35400",
      tint: "#FFF7ED",
      ctaLabel: "Open Neo Cash Dashboard →",
    };
  }

  return {
    headerBg: "linear-gradient(135deg, #241A14 0%, #3E2C22 100%)",
    pillBg: "rgba(211, 84, 0, 0.35)",
    pillColor: "#FFF7E6",
    pillText: "📢 INSTITUTIONAL NOTICE",
    accent: "#D35400",
    tint: "#FDF9F3",
    ctaLabel: "View on Neo Cash →",
  };
}

export function renderEmailHtml(
  row: EmailQueueRow,
  appUrl = "https://neo-cash-clone.sp2khb.workers.dev",
): string {
  const p = row.payload ?? {};
  const theme = resolveAlertTheme(row);
  const safeAppUrl = appUrl.replace(/\/+$/, "");
  const alertKind = String(p["alertKind"] ?? "").toLowerCase();
  const isPaymentAction =
    row.template !== "cohort_announcement" && alertKind !== "custom";
  const dashboardUrl = isPaymentAction
    ? `${safeAppUrl}/dashboard?tab=fees`
    : `${safeAppUrl}/dashboard`;
  const greetingName = row.to_name?.trim() || "Student";

  const rawTitle = String(p["title"] ?? row.subject).replace(/^\[URGENT\]\s*/i, "");
  let rawMessage = String(p["body"] ?? p["message"] ?? "");
  if (!rawMessage) {
    if (row.template === "fee_assigned") {
      rawMessage = "A new institutional fee has been assigned to your Neo Cash account.";
    } else if (row.template === "admin_overdue_alert") {
      rawMessage = "A student has an overdue institutional fee that requires attention.";
    } else {
      rawMessage = "Please sign in to your Neo Cash dashboard to review details and take action.";
    }
  }

  const detailRows: Array<[string, string]> = [];
  if (p["student_name"]) {
    detailRows.push([
      "Student",
      `${String(p["student_name"])}${p["student_id"] ? ` (ID: ${String(p["student_id"])})` : ""}`,
    ]);
  }
  if (p["title"] && row.template !== "direct_admin_alert" && row.template !== "cohort_announcement") {
    detailRows.push(["Fee", String(p["title"])]);
  }
  if (p["category"]) detailRows.push(["Category", String(p["category"])]);
  if (p["amount"] !== undefined && p["amount"] !== null && String(p["amount"]).trim() !== "") {
    detailRows.push(["Amount", `৳${String(p["amount"])}`]);
  }
  if (p["due_date"]) detailRows.push(["Due Date", String(p["due_date"])]);
  if (p["days_overdue"] !== undefined && p["days_overdue"] !== null) {
    detailRows.push(["Overdue By", `${String(p["days_overdue"])} day(s)`]);
  }

  const preheaderText = escapeHtml(rawMessage.replace(/\s+/g, " ").slice(0, 120));
  const detailTableHtml =
    detailRows.length > 0
      ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:18px 0;border-collapse:collapse;border:1px solid #E7D8C8;border-radius:10px;overflow:hidden;">
          ${detailRows
            .map(
              ([k, v], i) => `<tr>
                <td style="padding:10px 14px;font-size:13px;font-weight:700;color:#66564A;background:#FDF9F3;${i > 0 ? "border-top:1px solid #EFE5DA;" : ""}width:36%;">${escapeHtml(k)}</td>
                <td style="padding:10px 14px;font-size:13px;font-weight:700;color:#241A14;background:#FFFFFF;${i > 0 ? "border-top:1px solid #EFE5DA;" : ""}">${escapeHtml(v)}</td>
              </tr>`,
            )
            .join("")}
        </table>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(rawTitle)}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .email-shell { padding: 12px !important; }
      .email-card { border-radius: 14px !important; }
      .email-header { padding: 20px 18px !important; }
      .email-body { padding: 22px 18px !important; }
      .email-title { font-size: 20px !important; line-height: 1.3 !important; }
      .email-cta { display: block !important; width: 100% !important; box-sizing: border-box !important; text-align: center !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#F6F1EA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#241A14;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
    ${preheaderText}
  </div>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" class="email-shell" style="background-color:#F6F1EA;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" class="email-card" style="max-width:560px;background:#FFFFFF;border-radius:18px;overflow:hidden;border:1px solid #E7D8C8;box-shadow:0 8px 28px rgba(36,26,20,0.08);">
          <tr>
            <td class="email-header" style="background:${theme.headerBg};padding:26px 28px;color:#FFFFFF;">
              <div style="font-size:13px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;opacity:0.92;margin-bottom:10px;">
                Neo Cash AI
              </div>
              <span style="display:inline-block;padding:5px 11px;border-radius:999px;background:${theme.pillBg};color:${theme.pillColor};font-size:11px;font-weight:800;letter-spacing:0.05em;">
                ${theme.pillText}
              </span>
              <h1 class="email-title" style="margin:14px 0 0;font-size:22px;line-height:1.28;font-weight:800;color:#FFFFFF;">
                ${escapeHtml(rawTitle)}
              </h1>
            </td>
          </tr>
          <tr>
            <td class="email-body" style="padding:28px;">
              <p style="margin:0 0 14px;font-size:15px;font-weight:600;color:#241A14;">
                Hello ${escapeHtml(greetingName)},
              </p>
              <div style="background:${theme.tint};border-left:4px solid ${theme.accent};border-radius:10px;padding:15px 16px;font-size:14px;line-height:1.62;color:#241A14;">
                ${escapeHtml(rawMessage).replace(/\n/g, "<br />")}
              </div>
              ${detailTableHtml}
              <div style="margin:24px 0 12px;">
                <a href="${escapeHtml(dashboardUrl)}" class="email-cta" style="display:inline-block;background:${theme.accent};color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:800;padding:13px 24px;border-radius:10px;">
                  ${theme.ctaLabel}
                </a>
              </div>
              <p style="margin:18px 0 0;font-size:12px;line-height:1.55;color:#66564A;">
                If you have already completed this payment, please disregard this notice. You can always view verified digital receipts inside your Neo Cash dashboard.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background:#FDF9F3;border-top:1px solid #EFE5DA;font-size:11px;line-height:1.5;color:#8C7A6A;text-align:center;">
              Neo Cash AI · Intelligent Cashless Financial Ecosystem for Academic Institutions<br />
              <a href="${escapeHtml(safeAppUrl)}" style="color:#D35400;text-decoration:none;font-weight:700;">${escapeHtml(safeAppUrl.replace(/^https?:\/\//, ""))}</a> · Sent to ${escapeHtml(row.to_email)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function renderEmailText(
  row: EmailQueueRow,
  appUrl = "https://neo-cash-clone.sp2khb.workers.dev",
): string {
  const p = row.payload ?? {};
  const greeting = row.to_name ? `Hello ${row.to_name},` : "Hello,";
  const safeAppUrl = appUrl.replace(/\/+$/, "");
  const alertKind = String(p["alertKind"] ?? "").toLowerCase();
  const actionUrl =
    row.template !== "cohort_announcement" && alertKind !== "custom"
      ? `${safeAppUrl}/dashboard?tab=fees`
      : `${safeAppUrl}/dashboard`;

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
        `Pay now: ${actionUrl}`,
      ].join("\n");

    case "cohort_announcement":
      return [greeting, "", String(p["title"] ?? "Notice"), "", String(p["body"] ?? ""), "", `Open dashboard: ${actionUrl}`].join("\n");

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
        `Pay now: ${actionUrl}`,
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
        `Review: ${safeAppUrl}/dashboard`,
      ].join("\n");

    case "direct_admin_alert":
      return [
        greeting,
        "",
        p["urgent"] === true ? `[URGENT ALERT] ${String(p["title"] ?? row.subject)}` : String(p["title"] ?? row.subject),
        "",
        String(p["body"] ?? ""),
        "",
        `Open payment section: ${actionUrl}`,
      ].join("\n");

    default:
      return `${greeting}\n\n${row.subject}\n\n${actionUrl}`;
  }
}

/**
 * Processes pending rows in `public.email_queue` via Brevo API (`BREVO_API_KEY`)
 * or Resend API (`RESEND_API_KEY`). Returns counts of sent, failed, and skipped messages.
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

  const brevoKey = process.env["BREVO_API_KEY"]?.trim();
  const resendKey = process.env["RESEND_API_KEY"]?.trim();
  const fromEmail =
    process.env["CONTACT_FROM_EMAIL"]?.trim() || "Neo Cash <onboarding@resend.dev>";

  const extractedFromEmail =
    fromEmail.match(/<([^>]+)>/)?.[1]?.trim() || (fromEmail.includes("@") ? fromEmail : "");
  const brevoSenderEmail =
    process.env["BREVO_SENDER_EMAIL"]?.trim() ||
    (extractedFromEmail && !extractedFromEmail.endsWith("@resend.dev")
      ? extractedFromEmail
      : "ruhandashdibya.ed@gmail.com");
  const brevoSenderName = process.env["BREVO_SENDER_NAME"]?.trim() || "Neo Cash";

  if (!brevoKey && !resendKey) {
    return { sent: 0, failed: 0, skipped: rows.length };
  }

  let sent = 0;
  let failed = 0;

  const appUrl = (
    process.env["PUBLIC_APP_URL"]?.trim() || "https://neo-cash-clone.sp2khb.workers.dev"
  ).replace(/\/+$/, "");

  for (const row of rows as EmailQueueRow[]) {
    try {
      const textBody = renderEmailText(row, appUrl);
      const htmlBody = renderEmailHtml(row, appUrl);
      const res = brevoKey
        ? await fetch("https://api.brevo.com/v3/smtp/email", {
            method: "POST",
            headers: {
              "api-key": brevoKey,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              sender: { name: brevoSenderName, email: brevoSenderEmail },
              to: [{ email: row.to_email, name: row.to_name || row.to_email }],
              subject: row.subject,
              textContent: textBody,
              htmlContent: htmlBody,
            }),
            signal: AbortSignal.timeout(10000),
          })
        : await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: fromEmail,
              to: [row.to_email],
              subject: row.subject,
              text: textBody,
              html: htmlBody,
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
