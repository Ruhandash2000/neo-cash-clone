/**
 * Resilient profile loader / bootstrapper for authenticated users.
 * - Uses requireSupabaseAuth so callers can only load/bootstrap their own profile.
 * - Never elevates roles or modifies existing profiles.
 * - Creates a default `student` profile only when an auth.users record has no `profiles` row yet
 *   (e.g. brand-new Google OAuth signup or legacy user before the trigger existed).
 */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type BootstrappedProfile = {
  id: string;
  role: string;
  username: string;
  full_name?: string | null;
  institution_id?: string | null;
  is_demo_user?: boolean;
  is_verified?: boolean;
  admission_status?: string | null;
  admission_submitted_at?: string | null;
  avatar_url?: string | null;
  student_id?: string | null;
  department?: string | null;
  class_year?: string | null;
  section?: string | null;
  semester?: string | null;
  session_year?: string | null;
  phone?: string | null;
  onboarding_completed?: boolean;
};

export const ensureAuthenticatedProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BootstrappedProfile | null> => {
    const userId = context.userId;
    if (!userId) return null;

    // 1. Check if the profile already exists (service role bypasses any transient client JWT/RLS race)
    const { data: existing, error: selectErr } = await supabaseAdmin
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();

    if (selectErr) {
      console.error("[ensureAuthenticatedProfile] select error:", selectErr.code || "UNKNOWN");
      throw new Error("Could not load your account profile.");
    }

    if (existing) {
      return existing as unknown as BootstrappedProfile;
    }

    // 2. No profile row exists yet — create a minimal `student` profile so onboarding can proceed.
    const { data: authLookup } = await supabaseAdmin.auth.admin.getUserById(userId);
    const authUser = authLookup?.user;
    const email = authUser?.email || "";
    const emailPrefix = (email.split("@")[0] || "student").replace(/[^a-zA-Z0-9._-]/g, "_");
    const username = `${emailPrefix}_${userId.slice(0, 6)}`;
    const meta = (authUser?.user_metadata ?? {}) as Record<string, unknown>;
    const fullName =
      (typeof meta["full_name"] === "string" && meta["full_name"].trim()) ||
      (typeof meta["name"] === "string" && meta["name"].trim()) ||
      emailPrefix;

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from("profiles")
      .upsert(
        {
          id: userId,
          username,
          full_name: fullName,
          role: "student",
          institution_id: null,
          onboarding_completed: false,
        },
        { onConflict: "id" },
      )
      .select("*")
      .single();

    if (insertErr) {
      console.error("[ensureAuthenticatedProfile] insert error:", insertErr.code || "UNKNOWN");
      throw new Error("Could not initialize your account profile.");
    }

    return inserted as unknown as BootstrappedProfile;
  });
