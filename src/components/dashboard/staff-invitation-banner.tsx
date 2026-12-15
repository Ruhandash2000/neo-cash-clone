/**
 * Neo Cash AI — Staff Invitation Acceptance Banner
 *
 * Shown in the dashboard when a logged-in user has role='student' but
 * a pending staff_invitation exists for their email. They click "Accept"
 * to call the trusted accept_staff_invitation() RPC, which atomically
 * upgrades their profile.
 */

import { useState, useEffect } from "react";
import { acceptStaffInvitation, checkPendingInvitation } from "@/lib/provisioning.functions";
import { ShieldCheck, Loader2, CheckCircle2, AlertCircle, RefreshCw } from "lucide-react";

type InviteCheckState = "loading" | "has_invite" | "no_invite" | "error";
type AcceptState = "idle" | "accepting" | "accepted" | "error";

export function StaffInvitationBanner({ onAccepted }: { onAccepted: () => void }) {
  const [checkState, setCheckState] = useState<InviteCheckState>("loading");
  const [acceptState, setAcceptState] = useState<AcceptState>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [inviteData, setInviteData] = useState<{
    role: string | null;
    institutionId: string | null;
    emailConfirmed: boolean;
  } | null>(null);

  const performCheck = async () => {
    setCheckState("loading");
    setErrorMsg(null);
    try {
      const result = await checkPendingInvitation();
      if (result.hasInvite) {
        setInviteData({
          role: result.role,
          institutionId: result.institutionId,
          emailConfirmed: result.emailConfirmed,
        });
        setCheckState("has_invite");
      } else {
        setCheckState("no_invite");
      }
    } catch (err: unknown) {
      setCheckState("error");
      setErrorMsg(err instanceof Error ? err.message : "Failed to check invitations.");
    }
  };

  useEffect(() => {
    void performCheck();
  }, []);

  const handleAccept = async () => {
    setAcceptState("accepting");
    setErrorMsg(null);
    try {
      await acceptStaffInvitation();
      setAcceptState("accepted");
      setTimeout(() => onAccepted(), 1200);
    } catch (err: unknown) {
      setAcceptState("error");
      setErrorMsg(err instanceof Error ? err.message : "Unknown error");
    }
  };

  if (checkState === "no_invite") return null;

  if (checkState === "loading") {
    return (
      <div className="mx-auto my-4 flex max-w-2xl items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-5 py-4 text-blue-800 shadow-sm dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200 animate-pulse">
        <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
        <span className="font-medium text-sm">Checking for pending invitations...</span>
      </div>
    );
  }

  if (checkState === "error") {
    return (
      <div className="mx-auto my-4 flex max-w-2xl items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-red-800 shadow-sm dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
        <AlertCircle className="h-5 w-5 shrink-0" />
        <span className="font-medium flex-1 text-sm">
          {errorMsg || "Failed to check invitations."}
        </span>
        <button
          onClick={performCheck}
          className="flex items-center gap-1 text-sm font-semibold underline hover:no-underline"
        >
          <RefreshCw className="h-4 w-4" /> Retry
        </button>
      </div>
    );
  }

  if (acceptState === "accepted") {
    return (
      <div className="mx-auto my-4 flex max-w-2xl items-center gap-3 rounded-xl border border-green-300 bg-green-50 px-5 py-4 text-green-800 shadow-sm dark:border-green-700 dark:bg-green-950/40 dark:text-green-200">
        <CheckCircle2 className="h-5 w-5 shrink-0" />
        <span className="font-medium text-sm">
          Invitation accepted! Your role has been upgraded. Refreshing…
        </span>
      </div>
    );
  }

  const isEmailUnconfirmed = inviteData?.emailConfirmed === false;

  return (
    <div className="mx-auto my-4 flex max-w-2xl flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-4 shadow-sm dark:border-amber-700 dark:bg-amber-950/40 sm:flex-row sm:items-center">
      <ShieldCheck className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
      <div className="flex-1">
        <p className="font-medium text-amber-800 dark:text-amber-200">
          You have a pending staff invitation
        </p>
        <p className="mt-0.5 text-sm text-amber-700 dark:text-amber-300">
          {isEmailUnconfirmed
            ? "You must confirm your email address before you can accept this invitation."
            : `Accept to activate your assigned ${inviteData?.role || "staff"} role and access the institution.`}
        </p>
        {acceptState === "error" && errorMsg && (
          <p className="mt-1 flex items-center gap-1 text-sm text-red-600 dark:text-red-400">
            <AlertCircle className="h-3.5 w-3.5" />
            {errorMsg}
          </p>
        )}
      </div>
      <button
        onClick={handleAccept}
        disabled={acceptState === "accepting" || isEmailUnconfirmed}
        className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-amber-700 disabled:opacity-60 disabled:cursor-not-allowed dark:bg-amber-500 dark:hover:bg-amber-600"
      >
        {acceptState === "accepting" ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> Accepting…
          </>
        ) : (
          "Accept Invitation"
        )}
      </button>
    </div>
  );
}
