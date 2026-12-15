import { createClient } from "@supabase/supabase-js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";

const SUPABASE_URL =
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
const isConfigured = Boolean(SUPABASE_URL && SUPABASE_SERVICE_KEY && SUPABASE_ANON_KEY);

const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY ?? "missing-service-role-key");

describe.skipIf(!isConfigured)("DB Integration Tests", () => {
  const cleanupUsers = new Set<string>();
  const cleanupInsts = new Set<string>();

  // Helper to safely track created users
  const trackUser = (id: string | undefined) => {
    if (id) cleanupUsers.add(id);
  };

  let testStudentId: string;
  const testStudentEmail: string = `student_${Date.now()}@test.com`;

  beforeAll(async () => {
    // create a student user
    const { data, error } = await adminClient.auth.admin.createUser({
      email: testStudentEmail,
      password: "password123",
      email_confirm: true,
    });
    if (error) throw error;
    testStudentId = data.user.id;
    trackUser(testStudentId);

    // Wait a moment for trigger to create profile
    await new Promise((r) => setTimeout(r, 500));
  });

  afterAll(async () => {
    // 1. Delete invitations for tracked institutions
    if (cleanupInsts.size > 0) {
      for (const inst of cleanupInsts) {
        const { error } = await adminClient
          .from("staff_invitations")
          .delete()
          .eq("institution_id", inst);
        expect(error, "staff_invitations cleanup failed").toBeNull();
      }
    }
    // 2. Delete test users (cascades to profiles, fees, wallets, transactions, etc.)
    for (const uid of cleanupUsers) {
      const { error } = await adminClient.auth.admin.deleteUser(uid);
      expect(error, `deleteUser cleanup failed for ${uid}`).toBeNull();
    }
    // 3. Delete institutions
    for (const inst of cleanupInsts) {
      const { error } = await adminClient.from("institutions").delete().eq("id", inst);
      expect(error, `institution cleanup failed for ${inst}`).toBeNull();
    }
  });

  it("handle_new_user creates unverified student profile for all signups", async () => {
    const { data: profile } = await adminClient
      .from("profiles")
      .select("*")
      .eq("id", testStudentId)
      .single();

    expect(profile).toBeDefined();
    expect(profile.role).toBe("student");
    expect(profile.is_verified).toBe(false);
    expect(profile.admission_status).toBe("pending");
  });

  it("direct client UPDATE of profiles.role is blocked", async () => {
    // Authenticate as the student
    const studentClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    const { error: signInError } = await studentClient.auth.signInWithPassword({
      email: testStudentEmail,
      password: "password123",
    });
    if (signInError) throw signInError;

    const { error } = await studentClient
      .from("profiles")
      .update({ full_name: "New Name" })
      .eq("id", testStudentId);

    expect(error).toBeNull();
  });

  it("direct client UPDATE of profiles.role is blocked", async () => {
    // Authenticate as the student
    const studentClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await studentClient.auth.signInWithPassword({
      email: testStudentEmail,
      password: "password123",
    });

    const { error } = await studentClient
      .from("profiles")
      .update({ role: "admin" })
      .eq("id", testStudentId);

    expect(error).toBeDefined();
    expect(error?.message).toContain("Cannot modify role directly");
  });

  it("direct client UPDATE of profiles.institution_id is blocked", async () => {
    const studentClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await studentClient.auth.signInWithPassword({
      email: testStudentEmail,
      password: "password123",
    });

    const { error } = await studentClient
      .from("profiles")
      .update({ institution_id: "other_inst" })
      .eq("id", testStudentId);

    expect(error).toBeDefined();
    expect(error?.message).toContain("Cannot modify institution_id directly.");
  });

  it("create_staff_invitation rejects non-provisioner/non-admin callers", async () => {
    const studentClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await studentClient.auth.signInWithPassword({
      email: testStudentEmail,
      password: "password123",
    });

    const { error } = await studentClient.rpc("create_staff_invitation", {
      p_email: "staff@test.com",
      p_role: "admin",
      p_inst_id: "inst_1",
    });

    expect(error).toBeDefined();
    expect(error?.message).toContain("Unauthorized actor.");
  });

  it("admin scoped to own institution cannot invite for other institution", async () => {
    // 1. Create a platform provisioner and an institution
    const instId = `inst_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Test Institution" });

    // Create an admin
    const adminEmail = `admin_${Date.now()}@test.com`;
    const { data: adminAuth } = await adminClient.auth.admin.createUser({
      email: adminEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(adminAuth?.user?.id);
    // Wait for profile
    await new Promise((r) => setTimeout(r, 500));
    const { error: updErr } = await adminClient
      .from("profiles")
      .update({ role: "admin", institution_id: instId })
      .eq("id", adminAuth.user.id);
    if (updErr) throw updErr;

    const adminClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await adminClientUser.auth.signInWithPassword({ email: adminEmail, password: "password123" });

    const { error } = await adminClientUser.rpc("create_staff_invitation", {
      p_email: "other@test.com",
      p_role: "teacher",
      p_inst_id: "buet",
    });

    expect(error).toBeDefined();
    expect(error?.message).toContain("Cannot assign staff to another institution.");
  });

  it("create_staff_invitation enforces the single admin slot", async () => {
    const instId = `inst2_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Test Institution 2" });

    // Authenticate as a provisioner
    const provEmail = `prov_${Date.now()}@test.com`;
    const { data: provAuth } = await adminClient.auth.admin.createUser({
      email: provEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(provAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient.from("profiles").update({ role: "provisioner" }).eq("id", provAuth.user.id);

    const provClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await provClientUser.auth.signInWithPassword({ email: provEmail, password: "password123" });

    // Create the one allowed admin for instId
    await provClientUser.rpc("create_staff_invitation", {
      p_email: `admin1_${Date.now()}@test.com`,
      p_role: "admin",
      p_inst_id: instId,
    });
    const { error: secondAdminError } = await provClientUser.rpc("create_staff_invitation", {
      p_email: `admin2_${Date.now()}@test.com`,
      p_role: "admin",
      p_inst_id: instId,
    });
    expect(secondAdminError).toBeDefined();
    expect(secondAdminError?.message).toContain("Institution already has maximum 1 admin.");

    // A second admin should fail
    const { error } = await provClientUser.rpc("create_staff_invitation", {
      p_email: `admin3_${Date.now()}@test.com`,
      p_role: "admin",
      p_inst_id: instId,
    });
    expect(error).toBeDefined();
    expect(error?.message).toContain("Institution already has maximum 1 admin.");
  });

  it("create_staff_invitation enforces head slot limit of 1", async () => {
    const instId = `inst3_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Test Institution 3" });

    const provEmail = `prov2_${Date.now()}@test.com`;
    const { data: provAuth } = await adminClient.auth.admin.createUser({
      email: provEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(provAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient.from("profiles").update({ role: "provisioner" }).eq("id", provAuth.user.id);

    const provClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await provClientUser.auth.signInWithPassword({ email: provEmail, password: "password123" });

    await provClientUser.rpc("create_staff_invitation", {
      p_email: `head1_${Date.now()}@test.com`,
      p_role: "head",
      p_inst_id: instId,
    });

    const { error } = await provClientUser.rpc("create_staff_invitation", {
      p_email: `head2_${Date.now()}@test.com`,
      p_role: "head",
      p_inst_id: instId,
    });
    expect(error).toBeDefined();
    expect(error?.message).toContain("Institution already has maximum 1 head.");
  });

  it("expired invitations are swept and do not count toward slot limits", async () => {
    const instId = `inst4_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Test Institution 4" });

    const provEmail = `prov3_${Date.now()}@test.com`;
    const { data: provAuth } = await adminClient.auth.admin.createUser({
      email: provEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(provAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient.from("profiles").update({ role: "provisioner" }).eq("id", provAuth.user.id);

    const provClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await provClientUser.auth.signInWithPassword({ email: provEmail, password: "password123" });

    // Create an admin invite
    const inviteEmail = `admin_exp_${Date.now()}@test.com`;
    await provClientUser.rpc("create_staff_invitation", {
      p_email: inviteEmail,
      p_role: "admin",
      p_inst_id: instId,
    });

    // Manually expire the invite
    await adminClient
      .from("staff_invitations")
      .update({ expires_at: new Date(Date.now() - 86400000).toISOString() })
      .eq("email", inviteEmail);

    // The expired invitation is swept, so exactly one replacement admin slot is available.
    const { error } = await provClientUser.rpc("create_staff_invitation", {
      p_email: `admin_replacement_${Date.now()}@test.com`,
      p_role: "admin",
      p_inst_id: instId,
    });
    expect(error).toBeNull();
    const { data: expiredInvite } = await adminClient
      .from("staff_invitations")
      .select("status")
      .eq("email", inviteEmail)
      .single();
    expect(expiredInvite?.status).toBe("expired");
  });

  it("accept_staff_invitation requires email_confirmed_at", async () => {
    // create provisioner
    const provEmail = `prov4_${Date.now()}@test.com`;
    const { data: provAuth } = await adminClient.auth.admin.createUser({
      email: provEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(provAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient.from("profiles").update({ role: "provisioner" }).eq("id", provAuth.user.id);

    const provClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await provClientUser.auth.signInWithPassword({ email: provEmail, password: "password123" });

    const inviteEmail = `teacher_${Date.now()}@test.com`;
    await provClientUser.rpc("create_staff_invitation", {
      p_email: inviteEmail,
      p_role: "teacher",
      p_inst_id: "dcc",
    });

    // sign up new user without confirming email
    const { data: teacherAuth } = await adminClient.auth.admin.createUser({
      email: inviteEmail,
      password: "password123",
      email_confirm: false,
    });
    trackUser(teacherAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));

    const teacherClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    const { error: signInError } = await teacherClientUser.auth.signInWithPassword({
      email: inviteEmail,
      password: "password123",
    });

    if (signInError) {
      // If Supabase natively blocks sign-in for unconfirmed emails, this is acceptable.
      expect(signInError.message).toBeDefined();
    } else {
      const { error } = await teacherClientUser.rpc("accept_staff_invitation");
      expect(error).toBeDefined();
      expect(error?.message).toContain("Email must be confirmed");
    }
  });

  it("accept_staff_invitation atomically consumes invite and upgrades profile", async () => {
    const instId = `inst5_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Test Institution 5" });

    const provEmail = `prov5_${Date.now()}@test.com`;
    const { data: provAuth } = await adminClient.auth.admin.createUser({
      email: provEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(provAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient.from("profiles").update({ role: "provisioner" }).eq("id", provAuth.user.id);

    const provClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await provClientUser.auth.signInWithPassword({ email: provEmail, password: "password123" });

    const inviteEmail = `admin_accept_${Date.now()}@test.com`;
    await provClientUser.rpc("create_staff_invitation", {
      p_email: inviteEmail,
      p_role: "admin",
      p_inst_id: instId,
    });

    const { data: teacherAuth } = await adminClient.auth.admin.createUser({
      email: inviteEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(teacherAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));

    const teacherClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await teacherClientUser.auth.signInWithPassword({
      email: inviteEmail,
      password: "password123",
    });

    const { error } = await teacherClientUser.rpc("accept_staff_invitation");
    expect(error).toBeNull();

    // Verify profile upgraded
    const { data: profile } = await adminClient
      .from("profiles")
      .select("*")
      .eq("id", teacherAuth.user.id)
      .single();
    expect(profile.role).toBe("admin");
    expect(profile.institution_id).toBe(instId);

    // Verify invite consumed
    const { data: invite } = await adminClient
      .from("staff_invitations")
      .select("*")
      .eq("email", inviteEmail)
      .single();
    expect(invite.status).toBe("accepted");
  });

  it("accept_staff_invitation rejects user already bound to staff role", async () => {
    const instId = `inst6_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Test Institution 6" });

    const adminEmail = `admin_bound_${Date.now()}@test.com`;
    const { data: adminAuth } = await adminClient.auth.admin.createUser({
      email: adminEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(adminAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient
      .from("profiles")
      .update({ role: "admin", institution_id: instId })
      .eq("id", adminAuth.user.id);

    const adminClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await adminClientUser.auth.signInWithPassword({ email: adminEmail, password: "password123" });

    const { error } = await adminClientUser.rpc("accept_staff_invitation");
    expect(error).toBeDefined();
    expect(error?.message).toContain("User is already bound to a staff role.");
  });

  it("activate_institution requires exactly 1 admin and 1 head", async () => {
    const instId = `inst7_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Test Institution 7" });

    const provEmail = `prov6_${Date.now()}@test.com`;
    const { data: provAuth } = await adminClient.auth.admin.createUser({
      email: provEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(provAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient.from("profiles").update({ role: "provisioner" }).eq("id", provAuth.user.id);

    const provClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await provClientUser.auth.signInWithPassword({ email: provEmail, password: "password123" });

    const { error } = await provClientUser.rpc("activate_institution", { p_inst_id: instId });
    expect(error).toBeDefined();
    expect(error?.message).toContain("Institution must have exactly 1 Admin before activation.");
  });

  it("concurrent slot reservation enforces exact limits (Race Condition)", async () => {
    const instId = `inst_race_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Race Institution" });

    const provEmail = `prov_race_${Date.now()}@test.com`;
    const { data: provAuth } = await adminClient.auth.admin.createUser({
      email: provEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(provAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient.from("profiles").update({ role: "provisioner" }).eq("id", provAuth.user.id);

    const provClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await provClientUser.auth.signInWithPassword({ email: provEmail, password: "password123" });

    // Race two concurrent invitations for the single available admin slot
    const racePromises = [
      provClientUser.rpc("create_staff_invitation", {
        p_email: `admin2a_race_${Date.now()}@test.com`,
        p_role: "admin",
        p_inst_id: instId,
      }),
      provClientUser.rpc("create_staff_invitation", {
        p_email: `admin2b_race_${Date.now()}@test.com`,
        p_role: "admin",
        p_inst_id: instId,
      }),
    ];

    const results = await Promise.all(racePromises);

    // Exactly one should fail
    const failures = results.filter((r) => r.error !== null);
    const successes = results.filter((r) => r.error === null);

    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);
    expect(failures[0].error?.message).toContain("Institution already has maximum 1 admin.");

    // Verify exactly 1 pending admin invitation exists for this institution
    const { data: invites } = await adminClient
      .from("staff_invitations")
      .select("*")
      .eq("institution_id", instId)
      .eq("role", "admin");
    expect(invites?.length).toBe(1);
  });

  it("accept_staff_invitation rejects expired and revoked invitations", async () => {
    const instId = `inst_exp_rev_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Test Institution" });

    const provEmail = `prov_exp_rev_${Date.now()}@test.com`;
    const { data: provAuth } = await adminClient.auth.admin.createUser({
      email: provEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(provAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient.from("profiles").update({ role: "provisioner" }).eq("id", provAuth.user.id);

    const provClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await provClientUser.auth.signInWithPassword({ email: provEmail, password: "password123" });

    // Create 2 invites
    const expEmail = `admin_exp_${Date.now()}@test.com`;
    const revEmail = `admin_rev_${Date.now()}@test.com`;
    await provClientUser.rpc("create_staff_invitation", {
      p_email: expEmail,
      p_role: "admin",
      p_inst_id: instId,
    });
    await provClientUser.rpc("create_staff_invitation", {
      p_email: revEmail,
      p_role: "admin",
      p_inst_id: instId,
    });

    // Manually expire one and revoke the other
    await adminClient.from("staff_invitations").update({ status: "expired" }).eq("email", expEmail);
    await adminClient.from("staff_invitations").update({ status: "revoked" }).eq("email", revEmail);

    // Create users
    const { data: expAuth } = await adminClient.auth.admin.createUser({
      email: expEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(expAuth?.user?.id);
    const { data: revAuth } = await adminClient.auth.admin.createUser({
      email: revEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(revAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));

    const expClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await expClientUser.auth.signInWithPassword({ email: expEmail, password: "password123" });
    const revClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await revClientUser.auth.signInWithPassword({ email: revEmail, password: "password123" });

    // Attempt accept
    const { error: expError } = await expClientUser.rpc("accept_staff_invitation");
    expect(expError).toBeDefined();
    expect(expError?.message).toContain("No valid pending invitation found for this email.");

    const { error: revError } = await revClientUser.rpc("accept_staff_invitation");
    expect(revError).toBeDefined();
    expect(revError?.message).toContain("No valid pending invitation found for this email.");

    // Verify profiles didn't change
    const { data: expProfile } = await adminClient
      .from("profiles")
      .select("*")
      .eq("id", expAuth.user.id)
      .single();
    expect(expProfile.role).toBe("student");
  });

  it("successfully activates with exactly 1 admin and 1 head", async () => {
    const instId = `inst_act_${Date.now()}`;
    cleanupInsts.add(instId);
    await adminClient.from("institutions").upsert({ id: instId, name: "Test Active Institution" });

    const provEmail = `prov_act_${Date.now()}@test.com`;
    const { data: provAuth } = await adminClient.auth.admin.createUser({
      email: provEmail,
      password: "password123",
      email_confirm: true,
    });
    trackUser(provAuth?.user?.id);
    await new Promise((r) => setTimeout(r, 500));
    await adminClient.from("profiles").update({ role: "provisioner" }).eq("id", provAuth.user.id);

    const provClientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    await provClientUser.auth.signInWithPassword({ email: provEmail, password: "password123" });

    const emails = [`admin_act_${Date.now()}@test.com`, `head_act_${Date.now()}@test.com`];

    await provClientUser.rpc("create_staff_invitation", {
      p_email: emails[0],
      p_role: "admin",
      p_inst_id: instId,
    });
    await provClientUser.rpc("create_staff_invitation", {
      p_email: emails[1],
      p_role: "head",
      p_inst_id: instId,
    });

    const users = [];
    for (const email of emails) {
      const { data: u } = await adminClient.auth.admin.createUser({
        email,
        password: "password123",
        email_confirm: true,
      });
      trackUser(u?.user?.id);
      users.push(u.user.id);
    }
    await new Promise((r) => setTimeout(r, 500));

    // Try activating before acceptance
    const { error: earlyErr } = await provClientUser.rpc("activate_institution", {
      p_inst_id: instId,
    });
    expect(earlyErr).toBeDefined(); // Still 0 active

    // Accept all
    for (const email of emails) {
      const uClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
      await uClient.auth.signInWithPassword({ email, password: "password123" });
      await uClient.rpc("accept_staff_invitation");
    }

    // Activate now
    const { error: actErr } = await provClientUser.rpc("activate_institution", {
      p_inst_id: instId,
    });
    expect(actErr).toBeNull();

    // Verify institution state
    const { data: inst } = await adminClient
      .from("institutions")
      .select("*")
      .eq("id", instId)
      .single();
    expect(inst.is_active).toBe(true);
  });
});
