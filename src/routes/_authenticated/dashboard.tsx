import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Clock, LogOut, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { MasterControlPanel } from "@/components/dashboard/master-control-panel";
import { StaffInvitationBanner } from "@/components/dashboard/staff-invitation-banner";
import { StudentAcademicProfileEditor } from "@/components/dashboard/student-academic-profile-editor";
import { useNeoStore } from "@/lib/neo-cash-store";
import { DEMO_ACCOUNTS, DEMO_ACCOUNT_PASSWORDS } from "@/lib/demo-auth";
import { subscribeToFees, subscribeToWallet } from "@/lib/db";
import { verifyAndSettlePayment } from "@/lib/sslcommerz.functions";
import { verifyMoneybagPayment } from "@/lib/moneybag.functions";

export const Route = createFileRoute("/_authenticated/dashboard")({
  ssr: false,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    payment?: string;
    tran_id?: string;
    transaction_id?: string;
    purpose?: string;
    amount?: string;
    fee_id?: string;
    tab?: string;
  } => {
    const res: {
      payment?: string;
      tran_id?: string;
      transaction_id?: string;
      purpose?: string;
      amount?: string;
      fee_id?: string;
      tab?: string;
    } = {};
    if (search["payment"]) res.payment = String(search["payment"]);
    if (search["tran_id"]) res.tran_id = String(search["tran_id"]);
    if (search["transaction_id"]) res.transaction_id = String(search["transaction_id"]);
    if (search["purpose"]) res.purpose = String(search["purpose"]);
    if (search["amount"]) res.amount = String(search["amount"]);
    if (search["fee_id"]) res.fee_id = String(search["fee_id"]);
    if (search["tab"]) res.tab = String(search["tab"]);
    return res;
  },
  head: () => ({
    meta: [
      { title: "Neo Cash AI — Role-Based Financial Ecosystem Dashboard" },
      {
        name: "description",
        content: "Professional Student, Admin, and Executive Head financial operations platform.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [store, actions] = useNeoStore();
  const [showDemoController, setShowDemoController] = useState(false);
  const [sessionHydrated, setSessionHydrated] = useState(false);
  const [sessionHydrationFailed, setSessionHydrationFailed] = useState(false);
  const search = useSearch({ from: "/_authenticated/dashboard" });

  // Track which payment return we've already processed so re-renders don't re-fire.
  const processedTranRef = useRef<string | null>(null);
  const hydratedUserIdRef = useRef<string | null>(null);

  // ── Payment result: show toast + update local balance ───────────────────
  useEffect(() => {
    if (!search.payment) return;
    // Deduplicate: don't process the same tran_id twice (prevents balance doubling)
    const key = `${search.tran_id ?? search.payment}:${search.transaction_id ?? ""}`;
    if (processedTranRef.current === key) return;
    processedTranRef.current = key;

    let cancelled = false;
    const handlePaymentReturn = async () => {
      if (search.payment === "success") {
        let confirmed = false;
        let verificationUnavailable = false;
        let verificationError: string | undefined;
        if (search.tran_id?.startsWith("MB_")) {
          try {
            const result = await verifyMoneybagPayment({
              data: {
                orderId: search.tran_id,
                ...(search.transaction_id ? { transactionId: search.transaction_id } : {}),
              },
            });
            confirmed = result.settled;
            verificationError = result.error;
          } catch {
            verificationUnavailable = true;
          }

          if (!confirmed && !verificationUnavailable && !search.transaction_id) {
            toast.loading("Confirming payment with Moneybag...", { id: "mb-verify" });
            for (let attempt = 0; attempt < 8 && !cancelled; attempt += 1) {
              await new Promise((resolve) => setTimeout(resolve, 2000));
              if (cancelled) break;
              try {
                const retry = await verifyMoneybagPayment({
                  data: { orderId: search.tran_id },
                });
                if (retry.settled) {
                  confirmed = true;
                  verificationError = undefined;
                  break;
                }
                verificationError = retry.error;
              } catch {
                verificationUnavailable = true;
                break;
              }
            }
            toast.dismiss("mb-verify");
          }
        } else if (search.tran_id) {
          try {
            const result = await verifyAndSettlePayment({ data: { tranId: search.tran_id } });
            confirmed = result.settled;
          } catch {
            verificationUnavailable = true;
          }
        }

        if (cancelled) return;

        if (confirmed) {
          toast.success("Payment verified by the provider.", {
            description: `Ref: ${search.tran_id}`,
            duration: 6000,
          });
        } else {
          toast.info(
            verificationUnavailable
              ? "Payment returned, but provider verification is unavailable. No balance was changed."
              : verificationError || "Payment is not verified yet. No balance was changed.",
            { description: search.tran_id ? `Ref: ${search.tran_id}` : undefined, duration: 7000 },
          );
        }

        // Provider-confirmed settlement writes the canonical data in Supabase.
        await Promise.allSettled([
          queryClient.refetchQueries({ queryKey: ["wallet"] }),
          queryClient.refetchQueries({ queryKey: ["fees"] }),
          queryClient.refetchQueries({ queryKey: ["transactions"] }),
          queryClient.invalidateQueries({ queryKey: ["notifications"] }),
          queryClient.invalidateQueries({ queryKey: ["profile"] }),
        ]);
      } else if (search.payment === "failed") {
        toast.error("Payment failed", {
          description: "The payment was not completed. Please try again.",
          duration: 6000,
        });
      } else if (search.payment === "cancelled") {
        toast.info("Payment cancelled", {
          description: "You cancelled the payment. No charge was made.",
          duration: 5000,
        });
      }

      // Clean URL params cleanly so refresh doesn't re-trigger and router doesn't deadlock
      try {
        void navigate({
          to: "/dashboard",
          search: {},
          replace: true,
        });
      } catch {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    };

    void handlePaymentReturn();
    return () => {
      cancelled = true;
      toast.dismiss("mb-verify");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    search.payment,
    search.tran_id,
    search.transaction_id,
    search.purpose,
    search.amount,
    search.fee_id,
  ]);

  const { user, profile } = Route.useRouteContext() as {
    user: { id: string; email?: string } | null;
    profile: {
      id: string;
      role: string;
      username: string;
      full_name?: string;
      institution_id?: string;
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
    } | null;
  };

  useEffect(() => {
    if (!user?.id) return;
    const walletChannel = subscribeToWallet(user.id, () => {
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    });
    const feeChannel = subscribeToFees(user.id, () => {
      void queryClient.invalidateQueries({ queryKey: ["fees"] });
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    });
    return () => {
      void supabase.removeChannel(walletChannel);
      void supabase.removeChannel(feeChannel);
    };
  }, [user?.id, queryClient]);

  // Real-time popup toast whenever a new notification arrives for the signed-in user
  useEffect(() => {
    if (!user?.id) return;
    const notifChannel = supabase
      .channel(`user-notif-toast-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          void queryClient.invalidateQueries({ queryKey: ["notifications"] });
          const row = payload.new as
            | { title?: string; body?: string; type?: string; event_type?: string }
            | undefined;
          if (!row?.title) return;
          if (row.event_type === "overdue_red_alert" || row.type === "fee_overdue") {
            toast.error(row.title, { description: row.body, duration: 9000 });
          } else if (row.type === "payment_success") {
            toast.success(row.title, { description: row.body, duration: 6000 });
          } else {
            toast.info(row.title, { description: row.body, duration: 7000 });
          }
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(notifChannel);
    };
  }, [user?.id, queryClient]);

  // Load the authenticated profile and resolve its display institution name.
  useEffect(() => {
    let cancelled = false;
    if (!user || !profile) {
      hydratedUserIdRef.current = null;
      setSessionHydrated(true);
      return () => {
        cancelled = true;
      };
    }

    if (hydratedUserIdRef.current !== profile.id) {
      setSessionHydrated(false);
    }
    setSessionHydrationFailed(false);

    const hydrateSession = async () => {
      let institutionName = profile.institution_id || "";
      if (institutionName) {
        const { data: institutionData, error } = await supabase
          .from("institutions")
          .select("name")
          .eq("id", institutionName)
          .maybeSingle();
        if (error) throw error;
        institutionName = institutionData?.name || institutionName;
      }

      if (cancelled) return;
      if (!["student", "admin", "head"].includes(profile.role)) {
        setSessionHydrated(true);
        return;
      }

      if (typeof window !== "undefined") {
        const loginAuditKey = `neo-login-recorded:${profile.id}`;
        if (!window.sessionStorage.getItem(loginAuditKey)) {
          window.sessionStorage.setItem(loginAuditKey, "1");
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          void (supabase.rpc as any)("record_user_login", { p_method: "session" }).catch(() => {
            // Non-fatal if Phase 39 migration is not yet applied
          });
        }
      }

      actions.activateSessionUser({
        id: profile.id,
        userId: profile.username,
        email: user.email ?? "",
        fullName: profile.full_name || profile.username,
        role: profile.role as "student" | "admin" | "head",
        institutionId: profile.institution_id || "",
        institutionName,
        isDemoUser: false,
        ...(profile.avatar_url ? { avatarUrl: profile.avatar_url } : {}),
        ...(profile.student_id !== undefined ? { studentId: profile.student_id } : {}),
        ...(profile.department !== undefined ? { department: profile.department } : {}),
        ...(profile.class_year !== undefined ? { classYear: profile.class_year } : {}),
        ...(profile.section !== undefined ? { section: profile.section } : {}),
        ...(profile.semester !== undefined ? { semester: profile.semester } : {}),
        ...(profile.session_year !== undefined ? { sessionYear: profile.session_year } : {}),
        ...(profile.phone !== undefined ? { phone: profile.phone } : {}),
        ...(profile.is_verified !== undefined ? { isVerified: profile.is_verified } : {}),
      });
      actions.setIsOnboarded(profile.role !== "student" || profile.admission_status === "approved");
      hydratedUserIdRef.current = profile.id;
      setSessionHydrated(true);
    };

    void hydrateSession().catch(() => {
      if (!cancelled) {
        actions.clearSessionUser();
        setSessionHydrationFailed(true);
        setSessionHydrated(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [actions, user, profile]);

  // Redirect unsubmitted students directly to /institution-setup instead of showing a misleading "under review" screen
  useEffect(() => {
    if (!user || profile?.role !== "student") return;
    if (profile.admission_status === "approved") return;
    if (
      profile.admission_status === "rejected" ||
      profile.admission_status === "changes_requested"
    ) {
      return;
    }
    if (!profile.institution_id || !profile.admission_submitted_at) {
      void navigate({ to: "/institution-setup", replace: true });
    }
  }, [
    user,
    profile?.role,
    profile?.admission_status,
    profile?.institution_id,
    profile?.admission_submitted_at,
    navigate,
  ]);

  // Live real-time listener for student admission approval
  useEffect(() => {
    if (!user || profile?.role !== "student" || profile?.admission_status === "approved") return;
    const channel = supabase
      .channel(`student-dashboard-live-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          const notif = payload.new as { type?: string } | undefined;
          if (notif?.type === "admission_approved" || notif?.type === "admission_rejected") {
            window.location.reload();
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user, profile?.role, profile?.admission_status]);

  const handleStudentOnboardingComplete = async () => {
    const user = store.currentSessionUser;
    if (!user || user.role !== "student") return;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.rpc as any)("complete_student_onboarding", {
      selected_institution_id: store.selectedInstitution.name,
    });
    if (error) return;

    actions.setIsOnboarded(true);
    // Completing onboarding includes identity verification, so also mark
    // the current session as verified to avoid showing the gate immediately
    // after onboarding finishes.
    actions.setSessionVerified(true);
  };

  /** Mark the current login session as identity-verified */
  const handleSessionVerified = () => {
    actions.setSessionVerified(true);
  };

  const handleDemoAccountSwitch = async (accountId: string) => {
    const account = DEMO_ACCOUNTS.find((candidate) => candidate.id === accountId);
    const password = DEMO_ACCOUNT_PASSWORDS[accountId];
    if (!account || !password || account.role === "demo_controller") return;

    await queryClient.cancelQueries();
    queryClient.clear();
    actions.clearSessionUser();
    await supabase.auth.signOut();
    const { error } = await supabase.auth.signInWithPassword({ email: account.email, password });
    if (error)
      throw new Error(
        `Unable to start ${account.fullName}'s demo session. Provision this demo user in Supabase Auth first.`,
      );
    await navigate({ to: "/dashboard", search: {}, replace: true });
  };

  /** Handle user session sign out */
  const handleSignOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    actions.clearSessionUser();
    await navigate({ to: "/", replace: true });
  };

  const handleInvitationAccepted = () => {
    // Full page reload to pick up the new role from the DB
    window.location.reload();
  };

  if (!sessionHydrated) {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#FFF7E6",
          color: "#66564A",
        }}
      >
        Loading your institution account…
      </main>
    );
  }

  const gatePrimaryBtnStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: "11px 18px",
    border: "none",
    borderRadius: 10,
    background: "#D35400",
    color: "#FFFFFF",
    fontWeight: 600,
    fontSize: "0.92rem",
    cursor: "pointer",
    boxShadow: "0 1px 2px rgba(211, 84, 0, 0.28)",
  };

  const gateDestructiveBtnStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: "11px 18px",
    border: "1px solid rgba(220, 38, 38, 0.28)",
    borderRadius: 10,
    background: "rgba(220, 38, 38, 0.08)",
    color: "#B91C1C",
    fontWeight: 600,
    fontSize: "0.92rem",
    cursor: "pointer",
  };

  if (sessionHydrationFailed) {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "#FFF7E6",
        }}
      >
        <section
          style={{
            width: "min(100%, 480px)",
            padding: 28,
            borderRadius: 16,
            background: "#fff",
            color: "#241A14",
            border: "1px solid rgba(196,154,108,.35)",
            boxShadow: "0 18px 48px rgba(36,26,20,.08)",
          }}
        >
          <h1 style={{ margin: "0 0 10px", fontSize: "1.35rem", fontWeight: 700 }}>
            Could not load your institution account
          </h1>
          <p style={{ margin: "0 0 22px", color: "#4B5563", lineHeight: 1.6 }}>
            Sign out and retry. Your dashboard was not opened.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            style={gateDestructiveBtnStyle}
          >
            <LogOut size={15} />
            Sign out
          </button>
        </section>
      </main>
    );
  }

  if (!user || !profile) {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "#FFF7E6",
        }}
      >
        <section
          style={{
            width: "min(100%, 480px)",
            padding: 28,
            borderRadius: 16,
            background: "#fff",
            color: "#241A14",
            border: "1px solid rgba(196,154,108,.35)",
            boxShadow: "0 18px 48px rgba(36,26,20,.08)",
          }}
        >
          <h1 style={{ margin: "0 0 10px", fontSize: "1.35rem", fontWeight: 700 }}>
            Institution profile unavailable
          </h1>
          <p style={{ margin: "0 0 22px", color: "#4B5563", lineHeight: 1.6 }}>
            We could not load your account profile right now. Click retry to reload your session, or
            sign out if you want to switch accounts.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                padding: "10px 16px",
                borderRadius: 10,
                border: 0,
                background: "var(--theme-color-900, #D35400)",
                color: "#fff",
                fontWeight: 600,
                fontSize: "0.92rem",
                cursor: "pointer",
              }}
            >
              Retry loading profile
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              style={gateDestructiveBtnStyle}
            >
              <LogOut size={15} />
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (profile.role === "provisioner") {
    return <MasterControlPanel onSignOut={handleSignOut} />;
  }

  if (!["student", "admin", "head"].includes(profile.role)) {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "#FFF7E6",
        }}
      >
        <section
          style={{
            width: "min(100%, 480px)",
            padding: 28,
            borderRadius: 16,
            background: "#fff",
            color: "#241A14",
            border: "1px solid rgba(196,154,108,.35)",
            boxShadow: "0 18px 48px rgba(36,26,20,.08)",
          }}
        >
          <h1 style={{ margin: "0 0 10px", fontSize: "1.35rem", fontWeight: 700 }}>
            This account has no institution dashboard access
          </h1>
          <p style={{ margin: "0 0 22px", color: "#4B5563", lineHeight: 1.6 }}>
            Ask your institution administrator to provision the correct account role.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            style={gateDestructiveBtnStyle}
          >
            <LogOut size={15} />
            Sign out
          </button>
        </section>
      </main>
    );
  }

  if (profile.role === "student" && profile.admission_status !== "approved") {
    const needsReview =
      profile.admission_status === "rejected" || profile.admission_status === "changes_requested";
    const hasSubmittedAdmission = Boolean(profile.institution_id && profile.admission_submitted_at);
    const canSubmitAdmission = needsReview || !hasSubmittedAdmission;
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "#FFF7E6",
        }}
      >
        <section
          style={{
            width: "min(100%, 520px)",
            padding: "32px 32px",
            borderRadius: 18,
            background: "#FFFFFF",
            border: "1px solid rgba(196,154,108,.35)",
            boxShadow: "0 18px 48px rgba(36,26,20,.08)",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "5px 11px",
              borderRadius: 999,
              fontSize: "0.78rem",
              fontWeight: 600,
              marginBottom: 14,
              background: needsReview
                ? "rgba(220, 38, 38, 0.08)"
                : hasSubmittedAdmission
                  ? "rgba(217, 119, 6, 0.1)"
                  : "rgba(211, 84, 0, 0.1)",
              color: needsReview ? "#B91C1C" : hasSubmittedAdmission ? "#B45309" : "#D35400",
            }}
          >
            {needsReview ? <AlertTriangle size={14} /> : <Clock size={14} />}
            {needsReview
              ? "Action Required"
              : hasSubmittedAdmission
                ? "Pending Admin Approval"
                : "Verification Required"}
          </div>
          <h1
            style={{
              margin: "0 0 10px",
              color: "#241A14",
              fontSize: "1.4rem",
              fontWeight: 700,
              letterSpacing: "-0.01em",
            }}
          >
            {needsReview
              ? "Application needs attention"
              : hasSubmittedAdmission
                ? "Application under review"
                : "Complete student verification"}
          </h1>
          <p
            style={{ margin: "0 0 24px", color: "#4B5563", fontSize: "0.94rem", lineHeight: 1.65 }}
          >
            {profile.admission_status === "rejected"
              ? "Your institution did not approve this application. Review your information with the institution and submit it again."
              : hasSubmittedAdmission && profile.admission_status === "pending"
                ? "Your application has been sent to your institution administrator. After approval, choose your academic group to finish setup and open the dashboard."
                : "Select your institution and submit your student ID details before opening a student dashboard."}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            {canSubmitAdmission && (
              <button
                type="button"
                onClick={() =>
                  void navigate({
                    to: "/institution-setup",
                  })
                }
                style={gatePrimaryBtnStyle}
              >
                {needsReview ? "Review application" : "Continue verification"}
              </button>
            )}
            {hasSubmittedAdmission && profile.admission_status === "pending" && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={gatePrimaryBtnStyle}
              >
                <RefreshCw size={15} />
                Check approval status
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSignOut()}
              style={gateDestructiveBtnStyle}
            >
              <LogOut size={15} />
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (
    profile.role === "student" &&
    profile.admission_status === "approved" &&
    profile.onboarding_completed !== true
  ) {
    return (
      <StudentAcademicProfileEditor
        userId={profile.id}
        institutionId={profile.institution_id ?? ""}
        institutionName={store.currentSessionUser?.institutionName ?? profile.institution_id ?? ""}
        mode="required-placement"
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <>
      {profile?.role === "student" && (
        <StaffInvitationBanner onAccepted={handleInvitationAccepted} />
      )}
      <DashboardShell
        onSignOut={handleSignOut}
        onStudentOnboardingComplete={handleStudentOnboardingComplete}
        onDemoAccountSwitch={handleDemoAccountSwitch}
        showDemoController={false}
        {...(search.tab ? { initialTab: search.tab } : {})}
      />
    </>
  );
}
