import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    let user: { id: string; email?: string } | null = null;
    let profile: {
      id: string;
      role: string;
      username: string;
      full_name?: string | null;
      institution_id?: string | null;
      is_demo_user?: boolean;
      is_verified?: boolean;
      onboarding_completed?: boolean;
    } | null = null;
    try {
      if (typeof window !== "undefined") {
        const { data: sessionData } = await supabase.auth.getSession();
        user = sessionData?.session?.user || null;

        if (user) {
          try {
            const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
            profile = data;
          } catch {
            // Keep user session valid even if profile query encounters a transient error
          }
        }
      }
    } catch {
      user = null;
    }

    // Fallback: check persisted store for active demo accounts
    if (!user && typeof window !== "undefined") {
      try {
        const rawStore = window.localStorage.getItem("neo_cash_state_v1");
        if (rawStore) {
          const parsed = JSON.parse(rawStore);
          const demoUser = parsed?.currentSessionUser;
          if (demoUser && demoUser.isDemoUser) {
            user = {
              id: demoUser.id,
              email: demoUser.email,
            };
            profile = {
              id: demoUser.id,
              role: demoUser.role,
              username: demoUser.userId || demoUser.fullName,
              full_name: demoUser.fullName,
              institution_id: demoUser.institutionId,
              is_demo_user: true,
              is_verified: true,
              onboarding_completed: true,
            };
          }
        }
      } catch {
        // ignore parse error
      }
    }

    if (!user) {
      throw redirect({ to: "/", search: { login: true } });
    }

    return { user, profile };
  },
  component: () => <Outlet />,
});
