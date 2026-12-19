import { describe, expect, it } from "vitest";
import { renderEmailHtml, type EmailQueueRow } from "@/lib/email-queue.server";

function makeRow(overrides: Partial<EmailQueueRow>): EmailQueueRow {
  return {
    id: "e1",
    to_email: "student@example.com",
    to_name: "Ruhan Dibya",
    subject: "Fee Notice",
    template: "direct_admin_alert",
    payload: {},
    attempts: 0,
    ...overrides,
  };
}

describe("renderEmailHtml", () => {
  it("renders Overdue Red Alert with urgent theme and mobile responsive CSS", () => {
    const html = renderEmailHtml(
      makeRow({
        subject: "[URGENT] Overdue Fee Notice",
        payload: {
          title: "Overdue Fee Notice",
          body: "Your institutional fee is overdue.",
          urgent: true,
          alertKind: "overdue_alert",
        },
      }),
      "https://neo-cash-clone.sp2khb.workers.dev",
    );

    expect(html).toContain("#B91C1C");
    expect(html).toContain("URGENT RED ALERT");
    expect(html).toContain("@media only screen and (max-width: 600px)");
    expect(html).toContain("https://neo-cash-clone.sp2khb.workers.dev/dashboard?tab=fees");
    expect(html).toContain("Hello Ruhan Dibya,");
  });

  it("renders Payment Reminder with warm amber theme", () => {
    const html = renderEmailHtml(
      makeRow({
        payload: {
          title: "Upcoming Fee Payment Reminder",
          body: "Please pay before the deadline.",
          urgent: false,
          alertKind: "payment_reminder",
        },
      }),
    );

    expect(html).toContain("#D35400");
    expect(html).toContain("PAYMENT REMINDER");
  });

  it("renders Partial Follow-up with blue theme", () => {
    const html = renderEmailHtml(
      makeRow({
        payload: {
          title: "Partial Payment Follow-up",
          body: "Check your installment deadline.",
          urgent: false,
          alertKind: "partial_followup",
        },
      }),
    );

    expect(html).toContain("#1D4ED8");
    expect(html).toContain("PARTIAL PLAN FOLLOW-UP");
  });

  it("escapes untrusted HTML inside title and body", () => {
    const html = renderEmailHtml(
      makeRow({
        payload: {
          title: "<script>alert(1)</script>",
          body: "Check <b>now</b>",
          alertKind: "payment_reminder",
        },
      }),
    );

    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;now&lt;/b&gt;");
  });
});
