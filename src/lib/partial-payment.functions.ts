import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const createPartialDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (data: unknown) =>
      data as {
        feeId: string;
        requestedAmount: number;
        reason: string;
        hardshipStatement: string;
        guardianName: string;
        guardianPhone: string;
      },
  )
  .handler(async ({ context, data }) => {
    // Use the authenticated client so auth.uid() works in RPCs
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;

    const { data: result, error } = await db.rpc("create_partial_application_draft", {
      p_fee_id: data.feeId,
      p_requested_amount: data.requestedAmount,
      p_reason: data.reason,
      p_hardship_statement: data.hardshipStatement,
      p_guardian_name: data.guardianName,
      p_guardian_phone: data.guardianPhone,
    });

    if (error) throw new Error(error.message);
    return result;
  });

export const submitPartialApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => data as { appId: string })
  .handler(async ({ context, data }) => {
    // Use the authenticated client so auth.uid() works in RPCs
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;

    const { data: result, error } = await db.rpc("submit_partial_application", {
      p_app_id: data.appId,
    });

    if (error) throw new Error(error.message);
    return result;
  });

export const adminReviewPartial = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => data as { appId: string; action: string; notes: string })
  .handler(async ({ context, data }) => {
    // Use the authenticated client so auth.uid() works in RPCs
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;

    const { data: result, error } = await db.rpc("admin_review_partial", {
      p_app_id: data.appId,
      p_action: data.action,
      p_notes: data.notes,
    });

    if (error) throw new Error(error.message);
    return result;
  });

export const headReviewPartial = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (data: unknown) =>
      data as {
        appId: string;
        action: string;
        approvedAmount: number;
        newDeadline: string;
        notes: string;
      },
  )
  .handler(async ({ context, data }) => {
    // Use the authenticated client so auth.uid() works in RPCs
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;

    const { data: result, error } = await db.rpc("head_approve_partial", {
      p_app_id: data.appId,
      p_action: data.action,
      p_approved_amount: data.approvedAmount,
      p_new_deadline: data.newDeadline,
      p_notes: data.notes,
    });

    if (error) throw new Error(error.message);
    return result;
  });
