/**
 * Neo Cash AI — Phase 2: Provisioning & Staff Account Management
 * Server-side functions to safely manage institutions and staff via Supabase Admin API.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildInstitutionStaffOverview, normalizeStaffInvitation } from "@/lib/institution-staff";

// =============================================================================
// PURE BUSINESS LOGIC (Extracted for Unit Testing & Direct Invocation)
// =============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function _processGetInstitutions(db: any) {
  const { data, error } = await db.from("institutions").select("*").order("name");
  if (error) {
    console.error("[getInstitutions] DB error:", error.code || "UNKNOWN");
    throw new Error("Failed to load institutions. Please retry.");
  }
  return data;
}

export async function _processActivateInstitution(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: { from: (...args: any[]) => any; rpc: (...args: any[]) => any },
  userId: string,
  data: { institutionId: string },
) {
  const { data: userProfile, error: profileError } = await db
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .single();

  if (profileError || userProfile?.role !== "provisioner") {
    if (profileError) {
      console.error("[activateInstitution] Profile lookup error:", profileError.code || "UNKNOWN");
    }
    throw new Error("Unauthorized: Only provisioner can activate institutions.");
  }

  const { error } = await db.rpc("activate_institution", {
    p_inst_id: data.institutionId,
  });
  if (error) {
    console.error("[activateInstitution] RPC error:", error.code || "UNKNOWN");
    // Surface known safe business errors; hide internal DB details
    if (
      error.message.includes("Only provisioners") ||
      error.message.includes("must have exactly")
    ) {
      throw new Error(error.message);
    }
    throw new Error("Failed to activate institution. Please retry.");
  }

  return { success: true };
}

export async function processStaffInvite(
  context: { userId: string },
  data: { email: string; fullName: string; role: string; institutionId: string },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAuthClient: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
) {
  const invitation = normalizeStaffInvitation(data);

  // Verify the caller through their authenticated profile before any service-role query.
  const { data: callerProfile, error: callerError } = await supabaseAuthClient
    .from("profiles")
    .select("role, institution_id")
    .eq("id", context.userId)
    .maybeSingle();
  if (callerError || !callerProfile) {
    if (callerError) {
      console.error(
        "[processStaffInvite] Caller profile lookup error:",
        callerError.code || "UNKNOWN",
      );
    }
    throw new Error("You are not authorized to invite staff.");
  }

  if (callerProfile.role === "provisioner") {
    if (invitation.role === "teacher") {
      throw new Error("Provisioner should not create teachers directly.");
    }
  } else if (callerProfile.role === "admin") {
    if (
      invitation.role !== "teacher" ||
      callerProfile.institution_id !== invitation.institutionId
    ) {
      throw new Error("Admins can only invite teachers at their own institution.");
    }
  } else {
    throw new Error("You are not authorized to invite staff.");
  }

  const { data: pendingInvitation, error: pendingInvitationError } = await supabaseAdmin
    .from("staff_invitations")
    .select("id, role, institution_id, expires_at, auth_user_id")
    .eq("email", invitation.email)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (pendingInvitationError) {
    console.error(
      "[processStaffInvite] Pending invitation lookup error:",
      pendingInvitationError.code || "UNKNOWN",
    );
    throw new Error("We couldn't check this staff account right now. Please retry.");
  }
  if (
    pendingInvitation &&
    (pendingInvitation.role !== invitation.role ||
      pendingInvitation.institution_id !== invitation.institutionId)
  ) {
    throw new Error("This email already has an invitation for a different role or institution.");
  }

  // This service-role lookup is allowed only after the authenticated caller's role was checked.
  const { data: existingProfile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("id, role, institution_id")
    .ilike("email", invitation.email)
    .maybeSingle();

  if (profileError) {
    console.error(
      "[processStaffInvite] Existing profile lookup error:",
      profileError.code || "UNKNOWN",
    );
    throw new Error("We couldn't check this staff account right now. Please retry.");
  }

  if (existingProfile) {
    if (
      existingProfile.role === invitation.role &&
      existingProfile.institution_id === invitation.institutionId
    ) {
      return {
        success: true,
        userId: existingProfile.id,
        message: "User is already registered and provisioned.",
      };
    }

    // An existing student account can accept a matching, trusted staff invite;
    // link it so the dashboard banner can discover that invite after login.
    if (
      pendingInvitation &&
      existingProfile.role === "student" &&
      (existingProfile.institution_id === null ||
        existingProfile.institution_id === invitation.institutionId)
    ) {
      const { error: linkError } = await supabaseAdmin
        .from("staff_invitations")
        .update({ auth_user_id: existingProfile.id })
        .eq("id", pendingInvitation.id)
        .eq("status", "pending");
      if (linkError) {
        console.error(
          "[processStaffInvite] Existing account link error:",
          linkError.code || "UNKNOWN",
        );
        throw new Error("We couldn't link this staff invitation right now. Please retry.");
      }
      return {
        success: true,
        userId: existingProfile.id,
        message: "Invitation is ready to accept.",
      };
    }

    throw new Error("This email already belongs to a different role or institution.");
  }

  if (pendingInvitation?.auth_user_id) {
    return {
      success: true,
      userId: pendingInvitation.auth_user_id,
      message: "Invitation is already sent and waiting for acceptance.",
    };
  }

  // 1. Atomically create the trusted invitation (enforces limits, auth, and idempotency).
  const { data: inviteId, error: rpcError } = await supabaseAuthClient.rpc(
    "create_staff_invitation",
    {
      p_email: invitation.email,
      p_role: invitation.role,
      p_inst_id: invitation.institutionId,
    },
  );

  if (rpcError) {
    console.error("[processStaffInvite] RPC error:", rpcError.code || "UNKNOWN");
    // Surface known business errors; hide internal DB details
    if (rpcError.message.includes("A pending invitation for this email already exists")) {
      throw new Error("User already exists with a different role or institution.");
    }
    if (
      rpcError.message.includes("maximum 1 admin") ||
      rpcError.message.includes("maximum 1 head") ||
      rpcError.message.includes("Unauthorized actor") ||
      rpcError.message.includes("Admin can only create teachers") ||
      rpcError.message.includes("Cannot assign staff to another institution") ||
      rpcError.message.includes("Invalid role")
    ) {
      throw new Error(rpcError.message);
    }
    throw new Error("Failed to create staff invitation. Please retry.");
  }

  // 2. Send the Supabase Auth invitation email.
  const { data: authData, error: authError } = await supabaseAdmin.auth.admin.inviteUserByEmail(
    invitation.email,
    {
      data: {
        full_name: invitation.fullName,
      },
    },
  );

  const invitedUserId = authData?.user?.id;
  if (authError || !invitedUserId) {
    console.error(
      "[processStaffInvite] Auth invite error:",
      authError?.code || "AUTH_INVITE_ERROR",
    );

    // A concurrent retry may have created the Auth user after our initial lookup.
    // Reuse its profile and keep the trusted invitation instead of revoking it.
    const { data: concurrentProfile, error: concurrentLookupError } = await supabaseAdmin
      .from("profiles")
      .select("id, role, institution_id")
      .ilike("email", invitation.email)
      .maybeSingle();
    if (!concurrentLookupError && concurrentProfile?.role === "student") {
      const { error: concurrentLinkError } = await supabaseAdmin
        .from("staff_invitations")
        .update({ auth_user_id: concurrentProfile.id })
        .eq("id", inviteId)
        .eq("status", "pending");
      if (!concurrentLinkError) {
        return {
          success: true,
          userId: concurrentProfile.id,
          message: "Invitation is ready to accept.",
        };
      }
      console.error(
        "[processStaffInvite] Concurrent account link error:",
        concurrentLinkError.code || "UNKNOWN",
      );
    }

    const { error: revokeError } = await supabaseAdmin
      .from("staff_invitations")
      .update({ status: "revoked" })
      .eq("id", inviteId)
      .eq("status", "pending");
    if (revokeError) {
      console.error(
        "[processStaffInvite] Invitation cleanup error:",
        revokeError.code || "UNKNOWN",
      );
    }
    throw new Error("Failed to send staff invitation email. Please retry.");
  }

  const { error: linkError } = await supabaseAdmin
    .from("staff_invitations")
    .update({ auth_user_id: invitedUserId })
    .eq("id", inviteId)
    .eq("status", "pending");
  if (linkError) {
    console.error("[processStaffInvite] Invitation user link error:", linkError.code || "UNKNOWN");
    throw new Error(
      "The invitation was sent, but we couldn't link the account. Please contact support.",
    );
  }

  // 3. Audit Log
  const { error: auditError } = await supabaseAdmin.from("activity_history").insert({
    user_id: context.userId,
    institution_id: invitation.institutionId,
    actor_user_id: context.userId,
    action: "STAFF_INVITED",
    details: {
      invited_email: invitation.email,
      assigned_role: invitation.role,
      invite_id: inviteId,
    },
  });

  if (auditError) {
    console.error("[processStaffInvite] Audit log error:", auditError.code || "UNKNOWN");
  }

  return { success: true, userId: invitedUserId };
}

export async function _processGetInstitutionStaffOverview(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  authDb: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminDb: any,
  userId: string,
) {
  const { data: callerProfile, error: callerError } = await authDb
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();

  if (callerError || callerProfile?.role !== "provisioner") {
    if (callerError) {
      console.error(
        "[getInstitutionStaffOverview] Caller profile lookup error:",
        callerError.code || "UNKNOWN",
      );
    }
    throw new Error("Only the platform provisioner can view institution staff slots.");
  }

  const [institutionsResult, profilesResult, invitationsResult] = await Promise.all([
    adminDb.from("institutions").select("id, name, type, location, is_active").order("name"),
    adminDb
      .from("profiles")
      .select("id, institution_id, role, email, full_name")
      .in("role", ["admin", "head"]),
    adminDb
      .from("staff_invitations")
      .select("institution_id, email, role, status, expires_at, auth_user_id")
      .in("role", ["admin", "head"]),
  ]);

  const failedResult = [institutionsResult, profilesResult, invitationsResult].find(
    (result) => result.error,
  );
  if (failedResult?.error) {
    console.error(
      "[getInstitutionStaffOverview] Data lookup error:",
      failedResult.error.code || "UNKNOWN",
    );
    throw new Error("We couldn't load institution staff slots. Please retry.");
  }

  return buildInstitutionStaffOverview(
    institutionsResult.data ?? [],
    profilesResult.data ?? [],
    invitationsResult.data ?? [],
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function _processAcceptStaffInvitation(db: any) {
  const { error } = await db.rpc("accept_staff_invitation");

  if (error) {
    console.error("[acceptStaffInvitation] RPC error:", error.code || "UNKNOWN");
    // Surface known business errors; hide internal DB details
    if (
      error.message.includes("Email must be confirmed") ||
      error.message.includes("No valid pending invitation") ||
      error.message.includes("already bound to a staff role") ||
      error.message.includes("Not authenticated")
    ) {
      throw new Error(error.message);
    }
    throw new Error("Failed to accept invitation. Please retry.");
  }
  return { success: true, message: "Invitation accepted and role provisioned." };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function _processCheckPendingInvitation(db: any) {
  const { data, error } = await db.rpc("check_pending_staff_invitation");

  if (error) {
    console.error("[checkPendingInvitation] RPC error:", error.code || "UNKNOWN");
    throw new Error("We couldn't check your invitation right now. Please retry.");
  }

  return {
    hasInvite: data?.has_invite ?? false,
    role: data?.role ?? null,
    institutionId: data?.institution_id ?? null,
    emailConfirmed: data?.email_confirmed ?? false,
  };
}

// =============================================================================
// SERVER FUNCTIONS
// =============================================================================

export const getInstitutions = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return _processGetInstitutions(supabaseAdmin);
});

export const getInstitutionStaffOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return _processGetInstitutionStaffOverview(context.supabase, supabaseAdmin, context.userId);
  });

export const activateInstitution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { institutionId: string }) => {
    if (!data?.institutionId) throw new Error("Institution ID is required");
    return data;
  })
  .handler(async ({ context, data }) => {
    return _processActivateInstitution(context.supabase, context.userId, data);
  });

export const inviteStaffAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => normalizeStaffInvitation(data))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return processStaffInvite(context, data, context.supabase, supabaseAdmin);
  });

export const acceptStaffInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    return _processAcceptStaffInvitation(context.supabase);
  });

export const checkPendingInvitation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    return _processCheckPendingInvitation(context.supabase);
  });
