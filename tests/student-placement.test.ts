import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const SUPABASE_URL =
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const isLocalSupabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "::1"].includes(new URL(SUPABASE_URL).hostname);
  } catch {
    return false;
  }
})();
const isConfigured = Boolean(isLocalSupabase && SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY);

describe.skipIf(!isConfigured)("Required student academic placement (local DB)", () => {
  const runId = randomUUID().replaceAll("-", "");
  const institutionId = `placement_${runId}`;
  const otherInstitutionId = `placement_other_${runId}`;
  const studentEmail = `placement_student_${runId}@test.com`;
  const pendingEmail = `placement_pending_${runId}@test.com`;
  const password = "placement-test-password";
  const cleanupUserIds: string[] = [];
  const cleanupInstitutionIds = [institutionId, otherInstitutionId];
  const dbAdmin = createClient(
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY ?? "missing-local-service-role-key",
  );
  const studentClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const pendingClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key", {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let departmentId = "";
  let classId = "";
  let secondClassId = "";
  let sectionId = "";
  let otherClassId = "";
  let studentId = "";
  let pendingStudentId = "";

  beforeAll(async () => {
    const { error: institutionError } = await dbAdmin.from("institutions").insert([
      { id: institutionId, name: `Placement Test ${runId}`, is_active: true },
      { id: otherInstitutionId, name: `Placement Test Other ${runId}`, is_active: true },
    ]);
    expect(institutionError).toBeNull();

    const { data: department, error: departmentError } = await dbAdmin
      .from("departments")
      .insert({ institution_id: institutionId, name: `Department ${runId}` })
      .select("id")
      .single();
    expect(departmentError).toBeNull();
    expect(department).toBeDefined();
    departmentId = department!.id;

    const { data: cohort, error: cohortError } = await dbAdmin
      .from("classes")
      .insert({
        institution_id: institutionId,
        department_id: departmentId,
        name: `Cohort ${runId}`,
        semester: "First semester",
        session_year: "2026-2027",
      })
      .select("id")
      .single();
    expect(cohortError).toBeNull();
    expect(cohort).toBeDefined();
    classId = cohort!.id;

    const { data: secondCohort, error: secondCohortError } = await dbAdmin
      .from("classes")
      .insert({
        institution_id: institutionId,
        department_id: departmentId,
        name: `Second Cohort ${runId}`,
        semester: "Second semester",
        session_year: "2026-2027",
      })
      .select("id")
      .single();
    expect(secondCohortError).toBeNull();
    expect(secondCohort).toBeDefined();
    secondClassId = secondCohort!.id;

    const { data: otherCohort, error: otherCohortError } = await dbAdmin
      .from("classes")
      .insert({ institution_id: otherInstitutionId, name: `Other Cohort ${runId}` })
      .select("id")
      .single();
    expect(otherCohortError).toBeNull();
    expect(otherCohort).toBeDefined();
    otherClassId = otherCohort!.id;

    const { data: section, error: sectionError } = await dbAdmin
      .from("sections")
      .insert({ institution_id: institutionId, class_id: classId, name: `Section ${runId}` })
      .select("id")
      .single();
    expect(sectionError).toBeNull();
    expect(section).toBeDefined();
    sectionId = section!.id;

    const createStudent = async (email: string, admissionStatus: "approved" | "pending") => {
      const { data, error } = await dbAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      expect(error).toBeNull();
      expect(data.user).toBeDefined();
      const id = data.user!.id;
      cleanupUserIds.push(id);
      await new Promise((resolve) => setTimeout(resolve, 400));
      const { error: profileError } = await dbAdmin
        .from("profiles")
        .update({
          role: "student",
          institution_id: institutionId,
          full_name: "Placement Test Student",
          student_id: `S-${runId}-${admissionStatus}`,
          admission_status: admissionStatus,
          is_verified: admissionStatus === "approved",
          onboarding_completed: false,
          onboarding_completed_at: null,
        })
        .eq("id", id);
      expect(profileError).toBeNull();
      return id;
    };

    studentId = await createStudent(studentEmail, "approved");
    pendingStudentId = await createStudent(pendingEmail, "pending");

    const { error: studentSignInError } = await studentClient.auth.signInWithPassword({
      email: studentEmail,
      password,
    });
    expect(studentSignInError).toBeNull();
    const { error: pendingSignInError } = await pendingClient.auth.signInWithPassword({
      email: pendingEmail,
      password,
    });
    expect(pendingSignInError).toBeNull();
  });

  afterAll(async () => {
    await studentClient.auth.signOut();
    await pendingClient.auth.signOut();
    for (const id of cleanupUserIds) {
      const { error } = await dbAdmin.auth.admin.deleteUser(id);
      expect(error, `Could not clean up local Auth fixture ${id}`).toBeNull();
    }
    for (const id of cleanupInstitutionIds) {
      const { error: sectionsError } = await dbAdmin
        .from("sections")
        .delete()
        .eq("institution_id", id);
      expect(sectionsError, `Could not clean up local sections for ${id}`).toBeNull();
      const { error: classesError } = await dbAdmin
        .from("classes")
        .delete()
        .eq("institution_id", id);
      expect(classesError, `Could not clean up local classes for ${id}`).toBeNull();
      const { error: departmentsError } = await dbAdmin
        .from("departments")
        .delete()
        .eq("institution_id", id);
      expect(departmentsError, `Could not clean up local departments for ${id}`).toBeNull();
      const { error: institutionError } = await dbAdmin.from("institutions").delete().eq("id", id);
      expect(institutionError, `Could not clean up local institution ${id}`).toBeNull();
    }
  });

  it("rejects placement until the selected student has Admin approval", async () => {
    const { error } = await pendingClient.rpc("complete_student_academic_placement", {
      p_department_id: departmentId,
      p_class_id: classId,
      p_section_id: sectionId,
    });
    expect(error).toBeDefined();
    expect(error?.message).toContain("Only an approved student can complete academic placement.");
  });

  it("blocks direct client updates to the onboarding completion marker", async () => {
    const { error } = await pendingClient
      .from("profiles")
      .update({ onboarding_completed: true })
      .eq("id", pendingStudentId);
    expect(error).toBeDefined();
    expect(error?.message).toContain("Use the approved academic placement workflow");

    const { data: profile, error: profileError } = await dbAdmin
      .from("profiles")
      .select("onboarding_completed")
      .eq("id", pendingStudentId)
      .single();
    expect(profileError).toBeNull();
    expect(profile?.onboarding_completed).toBe(false);
  });

  it("requires a configured section and leaves onboarding incomplete on failure", async () => {
    const { error } = await studentClient.rpc("complete_student_academic_placement", {
      p_department_id: departmentId,
      p_class_id: classId,
      p_section_id: null,
    });
    expect(error).toBeDefined();
    expect(error?.message).toContain("Select a section for the chosen class.");

    const { data: profile, error: profileError } = await dbAdmin
      .from("profiles")
      .select("onboarding_completed,class_id,section_id")
      .eq("id", studentId)
      .single();
    expect(profileError).toBeNull();
    expect(profile).toMatchObject({
      onboarding_completed: false,
      class_id: null,
      section_id: null,
    });
  });

  it("blocks cross-institution cohorts without changing the student profile", async () => {
    const { error } = await studentClient.rpc("complete_student_academic_placement", {
      p_department_id: null,
      p_class_id: otherClassId,
      p_section_id: null,
    });
    expect(error).toBeDefined();

    const { data: profile, error: profileError } = await dbAdmin
      .from("profiles")
      .select("onboarding_completed,class_id")
      .eq("id", studentId)
      .single();
    expect(profileError).toBeNull();
    expect(profile).toMatchObject({ onboarding_completed: false, class_id: null });
  });

  it("confirms a valid placement once, retries idempotently, and rejects later changes", async () => {
    const { data, error } = await studentClient.rpc("complete_student_academic_placement", {
      p_department_id: departmentId,
      p_class_id: classId,
      p_section_id: sectionId,
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ completed: true, already_completed: false });

    const { data: profile, error: profileError } = await dbAdmin
      .from("profiles")
      .select(
        "onboarding_completed,onboarding_completed_at,department_id,class_id,section_id,semester,session_year",
      )
      .eq("id", studentId)
      .single();
    expect(profileError).toBeNull();
    expect(profile).toMatchObject({
      onboarding_completed: true,
      department_id: departmentId,
      class_id: classId,
      section_id: sectionId,
      semester: "First semester",
      session_year: "2026-2027",
    });
    expect(profile.onboarding_completed_at).toBeTruthy();

    const { data: retryData, error: retryError } = await studentClient.rpc(
      "complete_student_academic_placement",
      { p_department_id: departmentId, p_class_id: classId, p_section_id: sectionId },
    );
    expect(retryError).toBeNull();
    expect(retryData).toMatchObject({ completed: true, already_completed: true });

    const { error: changeError } = await studentClient.rpc("complete_student_academic_placement", {
      p_department_id: departmentId,
      p_class_id: secondClassId,
      p_section_id: null,
    });
    expect(changeError).toBeDefined();
    expect(changeError?.message).toContain("Academic placement has already been completed.");
  });
});
