import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

// Phase 11 Academic Setup & Fee Assignment Tests

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "http://127.0.0.1:54321";
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || "dummy_anon_key";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "dummy_service_key";

const isConfigured =
  SUPABASE_ANON_KEY !== "dummy_anon_key" && SUPABASE_SERVICE_ROLE_KEY !== "dummy_service_key";

describe.skipIf(!isConfigured)("Phase 11: Academic Setup, Roster Import & Bulk Fees", () => {
  const dbAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  let adminClient: ReturnType<typeof createClient>;
  let headClient: ReturnType<typeof createClient>;
  let teacherClient: ReturnType<typeof createClient>;
  let studentClient: ReturnType<typeof createClient>;

  const cleanupUsers = new Set<string>();
  const cleanupInsts = new Set<string>();

  const testRunId = randomUUID().replaceAll("-", "");
  const inst1 = `inst_${testRunId}`;
  const inst2 = `inst2_${testRunId}`;

  let stId: string;

  const adminEmail = `admin_${testRunId}@test.com`;
  const headEmail = `head_${testRunId}@test.com`;
  const teacherEmail = `teacher_${testRunId}@test.com`;
  const studentEmail = `student_${testRunId}@test.com`;

  beforeAll(async () => {
    adminClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    headClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    teacherClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    studentClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    // Create institutions
    const { error: instErr } = await dbAdmin.from("institutions").insert([
      { id: inst1, name: "Test Inst 1", email_domains: ["test1.edu"] },
      { id: inst2, name: "Test Inst 2", email_domains: ["test2.edu"] },
    ]);
    expect(instErr).toBeNull();
    cleanupInsts.add(inst1);
    cleanupInsts.add(inst2);

    // Create users
    const createU = async (email: string) => {
      const { data, error } = await dbAdmin.auth.admin.createUser({
        email,
        password: "password",
        email_confirm: true,
      });
      expect(error, `Auth fixture creation failed for ${email}`).toBeNull();
      expect(data?.user).toBeDefined();
      if (!data?.user) throw new Error("Auth fixture creation returned no user.");
      cleanupUsers.add(data.user.id);
      return data.user.id;
    };

    const adId = await createU(adminEmail);
    const hdId = await createU(headEmail);
    const tcId = await createU(teacherEmail);
    const createdStId = await createU(studentEmail);
    stId = createdStId;

    // Wait for triggers
    await new Promise((r) => setTimeout(r, 500));

    // Update roles and institutions
    await dbAdmin.from("profiles").update({ role: "admin", institution_id: inst1 }).eq("id", adId);
    await dbAdmin.from("profiles").update({ role: "head", institution_id: inst1 }).eq("id", hdId);
    await dbAdmin
      .from("profiles")
      .update({ role: "teacher", institution_id: inst1 })
      .eq("id", tcId);
    await dbAdmin
      .from("profiles")
      .update({ role: "student", institution_id: inst1 })
      .eq("id", stId);

    // Sign in
    await adminClient.auth.signInWithPassword({ email: adminEmail, password: "password" });
    await headClient.auth.signInWithPassword({ email: headEmail, password: "password" });
    await teacherClient.auth.signInWithPassword({ email: teacherEmail, password: "password" });
    await studentClient.auth.signInWithPassword({ email: studentEmail, password: "password" });
  });

  afterAll(async () => {
    for (const uid of cleanupUsers) {
      const { error } = await dbAdmin.auth.admin.deleteUser(uid);
      expect(error, `Could not delete fixture user ${uid}`).toBeNull();
    }
    for (const institutionId of cleanupInsts) {
      const { error: rosterError } = await dbAdmin
        .from("student_roster")
        .delete()
        .eq("institution_id", institutionId);
      expect(rosterError, `Could not delete roster fixtures for ${institutionId}`).toBeNull();
      const { error: sectionError } = await dbAdmin
        .from("sections")
        .delete()
        .eq("institution_id", institutionId);
      expect(sectionError, `Could not delete section fixtures for ${institutionId}`).toBeNull();
      const { error: classError } = await dbAdmin
        .from("classes")
        .delete()
        .eq("institution_id", institutionId);
      expect(classError, `Could not delete class fixtures for ${institutionId}`).toBeNull();
      const { error: departmentError } = await dbAdmin
        .from("departments")
        .delete()
        .eq("institution_id", institutionId);
      expect(
        departmentError,
        `Could not delete department fixtures for ${institutionId}`,
      ).toBeNull();
      const { error } = await dbAdmin.from("institutions").delete().eq("id", institutionId);
      expect(error, `Could not delete fixture institution ${institutionId}`).toBeNull();
    }
  });

  describe("Bulk Fee Assignment RPC (assign_bulk_fee)", () => {
    it("should reject unauthorized fee assignments (Student/Teacher)", async () => {
      const { error: studentErr } = await studentClient.rpc("assign_bulk_fee", {
        p_institution_id: inst1,
        p_department_id: null,
        p_class_id: null,
        p_section_id: null,
        p_student_id: null,
        p_title: "Exam Fee",
        p_amount: 500,
        p_due_date: "2026-12-31",
      });
      expect(studentErr).not.toBeNull();
      const { error: teacherErr } = await teacherClient.rpc("assign_bulk_fee", {
        p_institution_id: inst1,
        p_department_id: null,
        p_class_id: null,
        p_section_id: null,
        p_student_id: null,
        p_title: "Exam Fee",
        p_amount: 500,
        p_due_date: "2026-12-31",
      });
      expect(teacherErr).not.toBeNull();
    });

    it("should reject cross-tenant fee assignment", async () => {
      const { error } = await adminClient.rpc("assign_bulk_fee", {
        p_institution_id: inst2,
        p_department_id: null,
        p_class_id: null,
        p_section_id: null,
        p_student_id: null,
        p_title: "Cross Tenant Fee",
        p_amount: 1000,
        p_due_date: "2026-12-31",
      });
      expect(error).not.toBeNull();
    });

    it("should reject invalid negative amounts", async () => {
      const { error } = await adminClient.rpc("assign_bulk_fee", {
        p_institution_id: inst1,
        p_department_id: null,
        p_class_id: null,
        p_section_id: null,
        p_student_id: null,
        p_title: "Invalid Fee",
        p_amount: -50,
        p_due_date: "2026-12-31",
      });
      expect(error?.message).toMatch(/Invalid amount/i);
    });

    it("should not assign duplicates to the same student", async () => {
      const params = {
        p_institution_id: inst1,
        p_department_id: null,
        p_class_id: null,
        p_section_id: null,
        p_student_id: stId,
        p_title: "Yearly Fee",
        p_amount: 5000,
        p_due_date: "2026-12-31",
      };
      const { data: firstCall, error: firstErr } = await adminClient.rpc("assign_bulk_fee", params);
      const { data: secondCall, error: secondErr } = await adminClient.rpc(
        "assign_bulk_fee",
        params,
      );

      expect(firstErr).toBeNull();
      expect(secondCall?.assigned_count).toBe(0); // 0 rows assigned on duplicate
    });
  });

  describe("Roster Import Validations", () => {
    it("should detect duplicate student IDs in the same file", async () => {
      const { error } = await dbAdmin.from("student_roster").insert([
        {
          institution_id: inst1,
          student_id: "S002",
          full_name: "John Doe",
          email: "john@test.com",
        },
        {
          institution_id: inst1,
          student_id: "S002",
          full_name: "Jane Doe",
          email: "jane@test.com",
        },
      ]);
      expect(error?.code).toBe("23505"); // Unique violation
    });

    it("should block insert if student ID already exists in DB", async () => {
      const { error: err1 } = await dbAdmin.from("student_roster").insert({
        institution_id: inst1,
        student_id: "S003",
        full_name: "Original John",
        email: "ojohn@test.com",
      });
      if (err1) console.error("err1:", err1);

      const { error } = await dbAdmin.from("student_roster").insert({
        institution_id: inst1,
        student_id: "S003",
        full_name: "Duplicate John",
        email: "djohn@test.com",
      });
      expect(error?.code).toBe("23505");
    });
  });

  describe("Academic Structure (Departments & Classes)", () => {
    it("should prevent unauthorized users (Student/Teacher) from creating departments", async () => {
      const { error } = await studentClient.from("departments").insert({
        institution_id: inst1,
        name: "Computer Science",
      });
      expect(error).not.toBeNull();

      const { error: teacherErr } = await teacherClient.from("departments").insert({
        institution_id: inst1,
        name: "Physics",
      });
      expect(teacherErr).not.toBeNull();
    });

    it("should allow admin to create departments for their institution", async () => {
      const { error, data } = await adminClient
        .from("departments")
        .insert({
          institution_id: inst1,
          name: "Mathematics",
        })
        .select()
        .single();
      expect(error).toBeNull();
      expect(data).toHaveProperty("id");
      expect(data?.name).toBe("Mathematics");
    });
  });
});
