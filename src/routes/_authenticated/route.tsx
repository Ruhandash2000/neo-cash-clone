import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";
import { ensureAuthenticatedProfile } from "@/lib/profile-bootstrap.functions";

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
            const { data, error } = await supabase
              .from("profiles")
              .select("*")
              .eq("id", user.id)
              .maybeSingle();
            if (!error && data) {
              profile = data;
            }
          } catch {
            // Fall through to resilient refresh + server bootstrap below
          }

          if (!profile) {
            try {
              const { data: refreshed } = await supabase.auth.refreshSession();
              if (refreshed?.session?.user) {
                user = refreshed.session.user;
              }
              const { data: retryData } = await supabase
                .from("profiles")
                .select("*")
                .eq("id", user.id)
                .maybeSingle();
              if (retryData) {
                profile = retryData;
              }
            } catch {
              // Fall through to server bootstrap
            }
          }

          if (!profile) {
            try {
              const bootstrapped = await ensureAuthenticatedProfile();
              if (bootstrapped) {
                profile = bootstrapped;
              }
            } catch {
              // Keep user session valid; dashboard renders Retry + Sign out if still unavailable
            }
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
      if (typeof window !== "undefined") {
        const requestedTab = new URLSearchParams(window.location.search).get("tab");
        if (
          requestedTab === "fees" ||
          requestedTab === "transactions" ||
          requestedTab === "donation" ||
          requestedTab === "overview"
        ) {
          window.sessionStorage.setItem("neo_post_login_tab", requestedTab);
        }
      }
      throw redirect({ to: "/", search: { login: true } });
    }

    return { user, profile };
  },
  component: () => <Outlet />,
});
