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
