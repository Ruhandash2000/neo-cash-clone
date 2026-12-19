import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

async function handleCron(request: Request): Promise<Response> {
  const authError = await authenticateCronRequest(request);
  if (authError) return authError;

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { drainEmailQueue } = await import("@/lib/email-queue.server");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: scheduleResult, error } = await (supabaseAdmin as any).rpc(
    "process_fee_reminder_schedule",
  );
  if (error) {
    return Response.json({ ok: false, error: error.message }, { status: 500 });
  }

  const emailResult = await drainEmailQueue(100);
  return Response.json({
    ok: true,
    schedule: scheduleResult,
    emails: emailResult,
  });
}

export const Route = createFileRoute("/api/cron/fee-reminders")({
  server: {
    handlers: {
      GET: ({ request }) => handleCron(request),
      POST: ({ request }) => handleCron(request),
    },
  },
});
