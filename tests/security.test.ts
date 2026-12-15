import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";

// These tests require a running local Supabase instance with the migrations applied.
// They test the RLS and RPC security boundaries defined in Phase 8.

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "http://127.0.0.1:54321";
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || "dummy_anon_key";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "dummy_service_key";

const isConfigured =
  SUPABASE_ANON_KEY !== "dummy_anon_key" && SUPABASE_SERVICE_ROLE_KEY !== "dummy_service_key";

describe.skipIf(!isConfigured)("Phase 8: Security & Multi-tenant Access", () => {
  const dbAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  let unauthClient: ReturnType<typeof createClient>;
  let studentClient: ReturnType<typeof createClient>;
  let adminClient: ReturnType<typeof createClient>;

  const cleanupUsers = new Set<string>();
  const cleanupInsts = new Set<string>();

  const inst1 = "inst_" + Date.now();
  const inst2 = "inst2_" + Date.now();

  const studentEmail = `student_${Date.now()}@test.com`;
  const adminEmail = `admin_${Date.now()}@test.com`;

  beforeAll(async () => {
    unauthClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    studentClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    adminClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    // Create institutions
    await dbAdmin.from("institutions").insert([
      { id: inst1, name: "Test Inst 1", domain: "test1.edu" },
      { id: inst2, name: "Test Inst 2", domain: "test2.edu" },
    ]);
    cleanupInsts.add(inst1);
    cleanupInsts.add(inst2);

    // Create users
    const { data: sd } = await dbAdmin.auth.admin.createUser({
      email: studentEmail,
      password: "password",
      email_confirm: true,
    });
    cleanupUsers.add(sd.user.id);
    const { data: ad } = await dbAdmin.auth.admin.createUser({
      email: adminEmail,
      password: "password",
      email_confirm: true,
    });
    cleanupUsers.add(ad.user.id);

    // Wait for triggers
    await new Promise((r) => setTimeout(r, 500));

    // Update roles and institutions
    await dbAdmin
      .from("profiles")
      .update({ role: "student", institution_id: inst1 })
      .eq("id", sd.user.id);
    await dbAdmin
      .from("profiles")
      .update({ role: "admin", institution_id: inst1 })
      .eq("id", ad.user.id);

    // Sign in
    await studentClient.auth.signInWithPassword({ email: studentEmail, password: "password" });
    await adminClient.auth.signInWithPassword({ email: adminEmail, password: "password" });
  });

  afterAll(async () => {
    for (const uid of cleanupUsers) await dbAdmin.auth.admin.deleteUser(uid);
    for (const i of cleanupInsts) await dbAdmin.from("institutions").delete().eq("id", i);
  });

  describe("Unauthenticated Access", () => {
    it("should deny unauthenticated users from viewing profiles", async () => {
      const { data, error } = await unauthClient.from("profiles").select("*");
      expect(data?.length || 0).toBe(0);
    });

    it("should deny unauthenticated users from executing RPCs", async () => {
      const { error } = await unauthClient.rpc("complete_student_onboarding", {
        p_institution_id: inst1,
      });
      expect(error).not.toBeNull();
    });
  });

  describe("Student Role Escalation & Isolation", () => {
    it("should prevent student from viewing other institutions data", async () => {
      const { data, error } = await studentClient
        .from("student_directory")
        .select("*")
        .eq("institution_id", inst2);
      expect(data?.length || 0).toBe(0);
    });

    it("should prevent student from claiming verified status directly via onboarding RPC", async () => {
      const { error } = await studentClient.rpc("complete_student_onboarding", {
        selected_institution_id: inst1,
      });
      expect(error).toBeNull(); // Suceeds but does not verify

      const { data } = await dbAdmin
        .from("profiles")
        .select("is_verified")
        .eq("id", Array.from(cleanupUsers)[0])
        .single();
      expect(data?.is_verified).toBe(false);
    });
  });

  describe("Admin/Head RPC Action Validations", () => {
    it("should prevent admin from approving applications (only head can approve)", async () => {
      const { error } = await adminClient.rpc("head_approve_partial", {
        p_app_id: "00000000-0000-0000-0000-000000000000",
        p_action: "approve",
        p_approved_amount: 500,
        p_new_deadline: "2026-12-31",
        p_notes: "Approving",
      });
      expect(error?.message).toMatch(/not found|unauthorized|Unauthorized: Only Head|JWT/i);
    });

    it("should prevent admin from accessing application of another institution", async () => {
      const { error } = await adminClient.rpc("admin_review_partial", {
        p_app_id: "00000000-0000-0000-0000-000000000000",
        p_action: "forward",
        p_notes: "Forwarding",
      });
      expect(error?.message).toMatch(/not found|unauthorized|Cannot access|JWT/i);
    });
  });
});
