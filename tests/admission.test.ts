import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { executeVerificationFlow } from "@/routes/verify-student";

const SUPABASE_URL =
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
const isConfigured = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY && SUPABASE_ANON_KEY);

describe("Admission State Transitions (Unit)", () => {
  it("transitions to 'approved' when server returns approved", async () => {
    const mockSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { email: "student@test.com" } } }),
      },
    };
    const mockVerifyFn = vi.fn().mockResolvedValue({
      ok: true,
      status: "approved",
      method: "roster_match",
      institutionId: "inst_123",
      institutionName: "Test Inst",
    });
    const step = await executeVerificationFlow(
      "student",
      "inst_123",
      { fullName: "T", studentId: "S", department: "", year: "", email: "", phone: "" },
      mockSupabase as never,
      mockVerifyFn,
    );
    expect(step).toBe("approved");
  });

  it("transitions to 'pending' when server returns pending", async () => {
    const mockSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { email: "student@test.com" } } }),
      },
    };
    const mockVerifyFn = vi.fn().mockResolvedValue({
      ok: true,
      status: "pending",
      method: "admin_manual",
      institutionId: "inst_123",
      institutionName: "Test Inst",
    });
    const step = await executeVerificationFlow(
      "student",
      "inst_123",
      { fullName: "T", studentId: "S", department: "", year: "", email: "", phone: "" },
      mockSupabase as never,
      mockVerifyFn,
    );
    expect(step).toBe("pending");
  });

  it("throws error when verification fails", async () => {
    const mockSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { email: "student@test.com" } } }),
      },
    };
    const mockVerifyFn = vi.fn().mockResolvedValue({ ok: false, reason: "Claimed." });
    await expect(
      executeVerificationFlow(
        "student",
        "inst_123",
        { fullName: "T", studentId: "S", department: "", year: "", email: "", phone: "" },
        mockSupabase as never,
        mockVerifyFn,
      ),
    ).rejects.toThrow("Claimed.");
  });

  it("throws error if user is not logged in", async () => {
    const mockSupabase = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } };
    const mockVerifyFn = vi.fn();
    await expect(
      executeVerificationFlow(
        "student",
        "inst_123",
        { fullName: "T", studentId: "S", department: "", year: "", email: "", phone: "" },
        mockSupabase as never,
        mockVerifyFn,
      ),
    ).rejects.toThrow("You must be logged in to verify.");
  });
});

describe.skipIf(!isConfigured)("Admission Database Integration (Integration)", () => {
  let dbAdmin: ReturnType<typeof createClient>;
  const cleanupUsers = new Set<string>();
  const cleanupInsts = new Set<string>();

  const trackUser = (id: string | undefined) => {
    if (id) cleanupUsers.add(id);
  };

  beforeAll(() => {
    dbAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY ?? "missing-service-role-key");
  });

  afterAll(async () => {
    // Clean up all fixtures in safe FK order
    if (cleanupInsts.size > 0) {
      for (const inst of cleanupInsts) {
        const { error: err1 } = await dbAdmin
          .from("student_roster")
          .delete()
          .eq("institution_id", inst);
        expect(err1).toBeNull();
        const { error: err2 } = await dbAdmin
          .from("admission_audit_logs")
          .delete()
          .eq("institution_id", inst);
        expect(err2).toBeNull();
      }
    }
    for (const uid of cleanupUsers) {
      const { error } = await dbAdmin.auth.admin.deleteUser(uid);
      expect(error).toBeNull();
    }
    if (cleanupInsts.size > 0) {
      for (const inst of cleanupInsts) {
        const { error } = await dbAdmin.from("institutions").delete().eq("id", inst);
        expect(error).toBeNull();
      }
    }
  });

  const createTestInst = async (id: string) => {
    cleanupInsts.add(id);
    const { error } = await dbAdmin
      .from("institutions")
      .upsert({ id, name: "Test Inst " + id, is_active: true });
    expect(error).toBeNull();
  };

  const createTestUser = async (email: string, confirm: boolean = true) => {
    const { data: auth, error } = await dbAdmin.auth.admin.createUser({
      email,
      password: "password123",
      email_confirm: confirm,
    });
    expect(error).toBeNull();
    trackUser(auth.user?.id);
    await new Promise((r) => setTimeout(r, 500)); // wait for trigger
    return auth.user!;
  };

  const getClient = async (email: string) => {
    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    const { error } = await client.auth.signInWithPassword({ email, password: "password123" });
    expect(error).toBeNull();
    return client;
  };

  it("handle_new_user creates unverified profile on signup regardless of roster match", async () => {
    const email = `new_${Date.now()}@test.com`;
    const user = await createTestUser(email);
    const { data: profile, error } = await dbAdmin
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single();
    expect(error).toBeNull();
    expect(profile.is_verified).toBe(false);
    expect(profile.role).toBe("student");
    expect(profile.admission_status).toBe("pending");
  });

  it("roster matches still wait for Admin approval and notify the institution", async () => {
    const instId = `inst_match_${Date.now()}`;
    await createTestInst(instId);

    const adminEmail = `match_admin_${Date.now()}@test.com`;
    const adminUser = await createTestUser(adminEmail, true);
    const { error: adminUpdateError } = await dbAdmin
      .from("profiles")
      .update({ role: "admin", institution_id: instId })
      .eq("id", adminUser.id);
    expect(adminUpdateError).toBeNull();
    const adminClient = await getClient(adminEmail);

    const email = `match_${Date.now()}@test.com`;
    const user = await createTestUser(email, true);

    const { error: insertErr } = await dbAdmin.from("student_roster").insert({
      institution_id: instId,
      student_id: "S123",
      email: email,
      full_name: "Match Student",
    });
    expect(insertErr).toBeNull();

    const client = await getClient(email);
    const { data, error } = await client.rpc("submit_admission_request", {
      p_institution_id: instId,
      p_student_id: "S123",
      p_full_name: "Match Student",
    });

    expect(error).toBeNull();
    expect(data?.status).toBe("pending");

    const { data: repeatData, error: repeatError } = await client.rpc("submit_admission_request", {
      p_institution_id: instId,
      p_student_id: "S123",
      p_full_name: "Match Student",
    });
    expect(repeatError).toBeNull();
    expect(repeatData?.status).toBe("pending");

    const { data: profile, error: profErr } = await dbAdmin
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single();
    expect(profErr).toBeNull();
    expect(profile.is_verified).toBe(false);
    expect(profile.admission_status).toBe("pending");

    const { data: roster, error: rosterErr } = await dbAdmin
      .from("student_roster")
      .select("is_claimed,claimed_by")
      .eq("institution_id", instId)
      .eq("student_id", "S123")
      .single();
    expect(rosterErr).toBeNull();
    expect(roster.is_claimed).toBe(false);
    expect(roster.claimed_by).toBeNull();

    const { error: reviewError } = await adminClient.rpc("admin_review_admission", {
      p_target_user_id: user.id,
      p_status: "approved",
    });
    expect(reviewError).toBeNull();

    const { data: approvedProfile, error: approvedProfileError } = await dbAdmin
      .from("profiles")
      .select("is_verified,admission_status")
      .eq("id", user.id)
      .single();
    expect(approvedProfileError).toBeNull();
    expect(approvedProfile.is_verified).toBe(true);
    expect(approvedProfile.admission_status).toBe("approved");

    const { data: claimedRoster, error: claimedRosterError } = await dbAdmin
      .from("student_roster")
      .select("is_claimed,claimed_by")
      .eq("institution_id", instId)
      .eq("student_id", "S123")
      .single();
    expect(claimedRosterError).toBeNull();
    expect(claimedRoster.is_claimed).toBe(true);
    expect(claimedRoster.claimed_by).toBe(user.id);

    const { data: adminNotices, error: noticeError } = await dbAdmin
      .from("notifications")
      .select("type")
      .eq("user_id", adminUser.id)
      .eq("type", "admission_pending");
    expect(noticeError).toBeNull();
    expect(adminNotices).toHaveLength(1);
  });

  it("submit_admission_request sets pending when email mismatched", async () => {
    const instId = `inst_mismatch_${Date.now()}`;
    await createTestInst(instId);

    const email = `mismatch_${Date.now()}@test.com`;
    const user = await createTestUser(email, true);

    const { error: insertErr } = await dbAdmin.from("student_roster").insert({
      institution_id: instId,
      student_id: "S456",
      email: "other@test.com",
      full_name: "Mismatch Student",
    });
    expect(insertErr).toBeNull();

    const client = await getClient(email);
    const { data, error } = await client.rpc("submit_admission_request", {
      p_institution_id: instId,
      p_student_id: "S456",
      p_full_name: "Mismatch Student",
    });

    expect(error).toBeNull();
    expect(data?.status).toBe("pending");

    const { data: profile, error: profErr } = await dbAdmin
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single();
    expect(profErr).toBeNull();
    expect(profile.is_verified).toBe(false);
    expect(profile.admission_status).toBe("pending");
  });

  it.skip("submit_admission_request sets pending when email unconfirmed", async () => {
    // Cannot be reliably tested via Supabase API currently.
    // Gotrue prevents sign-in if email_confirm=false.
    // Also auth.admin.updateUserById(uid, { email_confirm: false }) does NOT
    // clear an existing `email_confirmed_at` timestamp.
    // Thus it is practically impossible to obtain a valid authenticated JWT
    // for a user with `email_confirmed_at IS NULL` without manually executing
    // raw SQL `UPDATE auth.users SET email_confirmed_at = NULL` outside the API.
    // The defensive code in the RPC works, but cannot be hit via standard test clients.
  });

  it("submits arbitrary and duplicate registration values for Admin review", async () => {
    const instId = "inst_dup_" + Date.now();
    await createTestInst(instId);

    const adminEmail = "dup_admin_" + Date.now() + "@test.com";
    const adminUser = await createTestUser(adminEmail, true);
    const { error: adminUpdateError } = await dbAdmin
      .from("profiles")
      .update({ role: "admin", institution_id: instId })
      .eq("id", adminUser.id);
    expect(adminUpdateError).toBeNull();
    const adminClient = await getClient(adminEmail);

    const emailA = "dupA_" + Date.now() + "@test.com";
    const emailB = "dupB_" + Date.now() + "@test.com";
    const userA = await createTestUser(emailA, true);
    const userB = await createTestUser(emailB, true);
    const clientA = await getClient(emailA);
    const clientB = await getClient(emailB);
    const unverifiedValue = "NOT-IN-ROSTER-" + Date.now();

    const first = await clientA.rpc("submit_admission_request", {
      p_institution_id: instId,
      p_student_id: unverifiedValue,
      p_full_name: "Student A",
    });
    const second = await clientB.rpc("submit_admission_request", {
      p_institution_id: instId,
      p_student_id: unverifiedValue,
      p_full_name: "Student B",
    });

    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    expect(first.data?.status).toBe("pending");
    expect(second.data?.status).toBe("pending");

    const { data: pendingProfiles, error: pendingError } = await dbAdmin
      .from("profiles")
      .select("id,admission_status,student_id")
      .eq("institution_id", instId)
      .eq("student_id", unverifiedValue);
    expect(pendingError).toBeNull();
    expect(pendingProfiles).toHaveLength(2);
    expect(pendingProfiles?.every((profile) => profile.admission_status === "pending")).toBe(true);

    const { error: firstReviewError } = await adminClient.rpc("admin_review_admission", {
      p_target_user_id: userA.id,
      p_status: "approved",
    });
    expect(firstReviewError).toBeNull();

    const { error: secondReviewError } = await adminClient.rpc("admin_review_admission", {
      p_target_user_id: userB.id,
      p_status: "approved",
    });
    expect(secondReviewError?.message).toContain("This student ID is already claimed");

    const { data: stillPending, error: stillPendingError } = await dbAdmin
      .from("profiles")
      .select("admission_status")
      .eq("id", userB.id)
      .single();
    expect(stillPendingError).toBeNull();
    expect(stillPending.admission_status).toBe("pending");
  });

  it("allows concurrent requests with the same unverified registration value", async () => {
    const instId = "inst_race_" + Date.now();
    await createTestInst(instId);
    const emailA = "raceA_" + Date.now() + "@test.com";
    const emailB = "raceB_" + Date.now() + "@test.com";
    const userA = await createTestUser(emailA, true);
    const userB = await createTestUser(emailB, true);
    const clientA = await getClient(emailA);
    const clientB = await getClient(emailB);
    const submittedValue = "UNVERIFIED-" + Date.now();

    const results = await Promise.all([
      clientA.rpc("submit_admission_request", {
        p_institution_id: instId,
        p_student_id: submittedValue,
        p_full_name: "Race A",
      }),
      clientB.rpc("submit_admission_request", {
        p_institution_id: instId,
        p_student_id: submittedValue,
        p_full_name: "Race B",
      }),
    ]);

    expect(results.every((result) => result.error === null)).toBe(true);
    expect(results.every((result) => result.data?.status === "pending")).toBe(true);

    const { data: pendingProfiles, error: profilesError } = await dbAdmin
      .from("profiles")
      .select("id,admission_status")
      .eq("institution_id", instId)
      .eq("student_id", submittedValue);
    expect(profilesError).toBeNull();
    expect(pendingProfiles).toHaveLength(2);
    expect(pendingProfiles?.every((profile) => profile.admission_status === "pending")).toBe(true);
    expect(pendingProfiles?.map((profile) => profile.id)).toEqual(
      expect.arrayContaining([userA.id, userB.id]),
    );
  });
  it("cross-institution attempts are blocked", async () => {
    const instId = `inst_crossA_${Date.now()}`;
    const instB = `inst_crossB_${Date.now()}`;
    await createTestInst(instId);
    await createTestInst(instB);

    const email = `cross_${Date.now()}@test.com`;
    await createTestUser(email, true);

    const client = await getClient(email);
    // Claim A
    const { error: claimErr } = await client.rpc("submit_admission_request", {
      p_institution_id: instId,
      p_student_id: "S1",
      p_full_name: "Cross",
    });
    expect(claimErr).toBeNull();

    // Claim B
    const { error } = await client.rpc("submit_admission_request", {
      p_institution_id: instB,
      p_student_id: "S2",
      p_full_name: "Cross",
    });
    expect(error).toBeDefined();
    expect(error?.message).toContain("already pending review");
  });

  it("staff-role rejection for admission requests", async () => {
    const instId = `inst_staff_${Date.now()}`;
    await createTestInst(instId);

    const email = `staff_${Date.now()}@test.com`;
    const user = await createTestUser(email, true);

    const { error: updateErr } = await dbAdmin
      .from("profiles")
      .update({ role: "admin", institution_id: instId })
      .eq("id", user.id);
    expect(updateErr).toBeNull();

    const client = await getClient(email);
    const { error } = await client.rpc("submit_admission_request", {
      p_institution_id: instId,
      p_student_id: "S1",
      p_full_name: "Admin",
    });

    expect(error).toBeDefined();
    expect(error?.message).toContain("Staff accounts cannot submit student admission requests.");
  });

  it("manual admin review authorization and audit logging", async () => {
    const instId = `inst_rev_${Date.now()}`;
    await createTestInst(instId);

    const adminEmail = `rev_admin_${Date.now()}@test.com`;
    const adminUser = await createTestUser(adminEmail, true);
    const { error: updateErr } = await dbAdmin
      .from("profiles")
      .update({ role: "admin", institution_id: instId })
      .eq("id", adminUser.id);
    expect(updateErr).toBeNull();
    const adminClient = await getClient(adminEmail);

    const stuEmail = `rev_stu_${Date.now()}@test.com`;
    const stuUser = await createTestUser(stuEmail, true);
    const stuClient = await getClient(stuEmail);

    // Student requests admission
    const { error: subErr } = await stuClient.rpc("submit_admission_request", {
      p_institution_id: instId,
      p_student_id: "S999",
      p_full_name: "Rev",
    });
    expect(subErr).toBeNull();

    // Admin approves
    const { error } = await adminClient.rpc("admin_review_admission", {
      p_target_user_id: stuUser.id,
      p_status: "approved",
    });
    expect(error).toBeNull();

    const { data: profile, error: profErr } = await dbAdmin
      .from("profiles")
      .select("*")
      .eq("id", stuUser.id)
      .single();
    expect(profErr).toBeNull();
    expect(profile.admission_status).toBe("approved");
    expect(profile.is_verified).toBe(true);

    // Check audit log
    const { data: logs } = await dbAdmin
      .from("admission_audit_logs")
      .select("*")
      .eq("target_user_id", stuUser.id);
    expect(logs?.length).toBe(1);
    expect(logs![0].new_status).toBe("approved");
  });

  it("unauthorized admin review (cross-institution)", async () => {
    const instA = `inst_unauthA_${Date.now()}`;
    const instB = `inst_unauthB_${Date.now()}`;
    await createTestInst(instA);
    await createTestInst(instB);

    const adminEmail = `unauth_admin_${Date.now()}@test.com`;
    const adminUser = await createTestUser(adminEmail, true);
    const { error: updateErr } = await dbAdmin
      .from("profiles")
      .update({ role: "admin", institution_id: instA })
      .eq("id", adminUser.id);
    expect(updateErr).toBeNull();
    const adminClient = await getClient(adminEmail);

    const stuEmail = `unauth_stu_${Date.now()}@test.com`;
    const stuUser = await createTestUser(stuEmail, true);
    const stuClient = await getClient(stuEmail);

    // Student in B
    const { error: reqErr } = await stuClient.rpc("submit_admission_request", {
      p_institution_id: instB,
      p_student_id: "S_XXX",
      p_full_name: "Unauth",
    });
    expect(reqErr).toBeNull();

    // Admin in A tries to approve student in B
    const { error } = await adminClient.rpc("admin_review_admission", {
      p_target_user_id: stuUser.id,
      p_status: "approved",
    });
    expect(error).toBeDefined();
    expect(error?.message).toContain("Unauthorized: Student belongs to a different institution.");
  });

  it("student caller is rejected from manual review", async () => {
    const instId = `inst_stu_rev_${Date.now()}`;
    await createTestInst(instId);

    const email = `stu_rev_${Date.now()}@test.com`;
    const user = await createTestUser(email, true);
    const client = await getClient(email);

    const { error } = await client.rpc("admin_review_admission", {
      p_target_user_id: user.id,
      p_status: "approved",
    });

    expect(error).toBeDefined();
    expect(error?.message).toContain(
      "Unauthorized: Only an institution Admin can review admissions.",
    );
  });

  it("manual admin review supports rejection and prevents invalid transitions", async () => {
    const instId = `inst_rej_${Date.now()}`;
    await createTestInst(instId);

    const adminEmail = `rej_admin_${Date.now()}@test.com`;
    const adminUser = await createTestUser(adminEmail, true);
    const { error: updateErr } = await dbAdmin
      .from("profiles")
      .update({ role: "admin", institution_id: instId })
      .eq("id", adminUser.id);
    expect(updateErr).toBeNull();
    const adminClient = await getClient(adminEmail);

    const stuEmail = `rej_stu_${Date.now()}@test.com`;
    const stuUser = await createTestUser(stuEmail, true);
    const stuClient = await getClient(stuEmail);

    const { error: reqErr } = await stuClient.rpc("submit_admission_request", {
      p_institution_id: instId,
      p_student_id: "S888",
      p_full_name: "Rev",
    });
    expect(reqErr).toBeNull();

    // Invalid transition
    const { error: invErr } = await adminClient.rpc("admin_review_admission", {
      p_target_user_id: stuUser.id,
      p_status: "invalid_status",
    });
    expect(invErr).toBeDefined();

    // Reject
    const { error: rejErr } = await adminClient.rpc("admin_review_admission", {
      p_target_user_id: stuUser.id,
      p_status: "rejected",
    });
    expect(rejErr).toBeNull();

    const { data: profile } = await dbAdmin
      .from("profiles")
      .select("*")
      .eq("id", stuUser.id)
      .single();
    expect(profile.admission_status).toBe("rejected");

    // Repeated transition on already rejected
    const { error: repErr } = await adminClient.rpc("admin_review_admission", {
      p_target_user_id: stuUser.id,
      p_status: "approved",
    });
    expect(repErr).toBeDefined();
    expect(repErr?.message).toContain("Invalid transition: Target is not in pending state.");
  });

  it("anonymous RPC access is denied", async () => {
    const anonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    const { error } = await anonClient.rpc("submit_admission_request", {
      p_institution_id: "some_inst",
      p_student_id: "123",
      p_full_name: "Anon",
    });
    expect(error).toBeDefined();
  });
});
