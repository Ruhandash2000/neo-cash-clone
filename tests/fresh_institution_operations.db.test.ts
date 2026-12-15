import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const anonKey = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? "";
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const isConfigured = Boolean(supabaseUrl && anonKey && serviceRoleKey);

describe.skipIf(!isConfigured)("Fresh institution operations (local Supabase integration)", () => {
  const dbAdmin = createClient(
    supabaseUrl || "http://127.0.0.1:54321",
    serviceRoleKey || "local-test-key-unconfigured",
  );
  const institutionA = "phase30-a-" + Date.now();
  const institutionB = "phase30-b-" + Date.now();
  const cleanupUsers = new Set<string>();
  const users: Record<string, { id: string; email: string }> = {};
  let adminClient: ReturnType<typeof createClient>;
  let headClient: ReturnType<typeof createClient>;
  let studentClient: ReturnType<typeof createClient>;
  let pendingClient: ReturnType<typeof createClient>;
  let departmentA: string;
  let departmentB: string;
  let classA: string;
  let classB: string;
  let sectionA: string;
  let sectionB: string;

  const createUser = async (label: string) => {
    const email =
      label + "_" + Date.now() + "_" + Math.random().toString(36).slice(2) + "@test.invalid";
    const { data, error } = await dbAdmin.auth.admin.createUser({
      email,
      password: "phase30-test-password",
      email_confirm: true,
    });
    expect(error).toBeNull();
    expect(data.user).not.toBeNull();
    const created = { id: data.user!.id, email };
    cleanupUsers.add(created.id);
    return created;
  };

  const updateProfile = async (userId: string, fields: Record<string, unknown>) => {
    const { error } = await dbAdmin.from("profiles").update(fields).eq("id", userId);
    expect(error).toBeNull();
  };

  const login = async (email: string) => {
    const client = createClient(supabaseUrl, anonKey);
    const { error } = await client.auth.signInWithPassword({
      email,
      password: "phase30-test-password",
    });
    expect(error).toBeNull();
    return client;
  };

  beforeAll(async () => {
    const { error: institutionError } = await dbAdmin.from("institutions").upsert([
      { id: institutionA, name: "Phase 30 Institution A" },
      { id: institutionB, name: "Phase 30 Institution B" },
    ]);
    expect(institutionError).toBeNull();

    const [
      admin,
      secondAdmin,
      head,
      secondHead,
      approvedStudent,
      secondApprovedStudent,
      pendingStudent,
      approvalStudent,
    ] = await Promise.all([
      createUser("admin"),
      createUser("second_admin"),
      createUser("head"),
      createUser("second_head"),
      createUser("approved"),
      createUser("approved_other"),
      createUser("pending"),
      createUser("pending_approval"),
    ]);
    Object.assign(users, {
      admin,
      secondAdmin,
      head,
      secondHead,
      approvedStudent,
      secondApprovedStudent,
      pendingStudent,
      approvalStudent,
    });

    await updateProfile(admin.id, { role: "admin", institution_id: institutionA });
    await updateProfile(head.id, { role: "head", institution_id: institutionA });

    adminClient = await login(admin.email);
    headClient = await login(head.email);

    const { data: deptA, error: deptAError } = await adminClient
      .from("departments")
      .insert({ institution_id: institutionA, name: "Phase 30 CSE" })
      .select("id")
      .single();
    expect(deptAError).toBeNull();
    departmentA = deptA!.id;

    const { data: classResultA, error: classErrorA } = await adminClient
      .from("classes")
      .insert({
        institution_id: institutionA,
        department_id: departmentA,
        name: "Year 1",
        semester: "Semester 1",
        session_year: "2026-2027",
      })
      .select("id")
      .single();
    expect(classErrorA).toBeNull();
    classA = classResultA!.id;

    const { data: sectionResultA, error: sectionErrorA } = await adminClient
      .from("sections")
      .insert({
        institution_id: institutionA,
        class_id: classA,
        name: "Section A",
      })
      .select("id")
      .single();
    expect(sectionErrorA).toBeNull();
    sectionA = sectionResultA!.id;

    const { data: sectionResultB, error: secondSectionError } = await adminClient
      .from("sections")
      .insert({
        institution_id: institutionA,
        class_id: classA,
        name: "Section B",
      })
      .select("id")
      .single();
    expect(secondSectionError).toBeNull();
    sectionB = sectionResultB!.id;

    const { data: deptB, error: deptBError } = await dbAdmin
      .from("departments")
      .insert({ institution_id: institutionB, name: "Phase 30 EEE" })
      .select("id")
      .single();
    expect(deptBError).toBeNull();
    departmentB = deptB!.id;

    const { data: classResultB, error: classErrorB } = await dbAdmin
      .from("classes")
      .insert({
        institution_id: institutionB,
        department_id: departmentB,
        name: "Year 1",
        semester: "Semester 1",
        session_year: "2026-2027",
      })
      .select("id")
      .single();
    expect(classErrorB).toBeNull();
    classB = classResultB!.id;

    await Promise.all([
      updateProfile(approvedStudent.id, {
        institution_id: institutionA,
        admission_status: "approved",
        is_verified: true,
        department_id: departmentA,
        class_id: classA,
        section_id: sectionA,
      }),
      updateProfile(secondApprovedStudent.id, {
        institution_id: institutionA,
        admission_status: "approved",
        is_verified: true,
        department_id: departmentA,
        class_id: classA,
        section_id: sectionB,
      }),
      updateProfile(pendingStudent.id, {
        institution_id: institutionA,
        admission_status: "pending",
      }),
      updateProfile(approvalStudent.id, {
        institution_id: institutionA,
        admission_status: "pending",
      }),
    ]);

    studentClient = await login(approvedStudent.email);
    pendingClient = await login(pendingStudent.email);
  });

  afterAll(async () => {
    for (const institutionId of [institutionA, institutionB]) {
      const { error: announcementsError } = await dbAdmin
        .from("institution_announcements")
        .delete()
        .eq("institution_id", institutionId);
      expect(announcementsError).toBeNull();

      const { error: admissionAuditError } = await dbAdmin
        .from("admission_audit_logs")
        .delete()
        .eq("institution_id", institutionId);
      expect(admissionAuditError).toBeNull();

      const { error: activityError } = await dbAdmin
        .from("activity_history")
        .delete()
        .eq("institution_id", institutionId);
      expect(activityError).toBeNull();
    }

    for (const userId of cleanupUsers) {
      const { error } = await dbAdmin.auth.admin.deleteUser(userId);
      expect(error).toBeNull();
    }

    for (const institutionId of [institutionA, institutionB]) {
      const { error: sectionsError } = await dbAdmin
        .from("sections")
        .delete()
        .eq("institution_id", institutionId);
      expect(sectionsError).toBeNull();

      const { error: classesError } = await dbAdmin
        .from("classes")
        .delete()
        .eq("institution_id", institutionId);
      expect(classesError).toBeNull();

      const { error: departmentsError } = await dbAdmin
        .from("departments")
        .delete()
        .eq("institution_id", institutionId);
      expect(departmentsError).toBeNull();
    }

    for (const institutionId of [institutionA, institutionB]) {
      const { error } = await dbAdmin.from("institutions").delete().eq("id", institutionId);
      expect(error).toBeNull();
    }
  });

  it("keeps one active admin and one head per institution", async () => {
    const secondAdmin = users.secondAdmin!;
    const secondHead = users.secondHead!;

    const { error: adminError } = await dbAdmin
      .from("profiles")
      .update({ role: "admin", institution_id: institutionA })
      .eq("id", secondAdmin.id);
    expect(adminError).not.toBeNull();

    const { error: headError } = await dbAdmin
      .from("profiles")
      .update({ role: "head", institution_id: institutionA })
      .eq("id", secondHead.id);
    expect(headError).not.toBeNull();

    const { data: adminProfile, error: readError } = await dbAdmin
      .from("profiles")
      .select("role")
      .eq("id", secondAdmin.id)
      .single();
    expect(readError).toBeNull();
    expect(adminProfile.role).toBe("student");
  });

  it("rejects a cohort or section whose parent belongs to another institution", async () => {
    const { error: classError } = await adminClient.from("classes").insert({
      institution_id: institutionA,
      department_id: departmentB,
      name: "Foreign Department Class",
      semester: "Semester 1",
      session_year: "2026-2027",
    });
    expect(classError).not.toBeNull();

    const { error: sectionError } = await adminClient.from("sections").insert({
      institution_id: institutionA,
      class_id: classB,
      name: "Foreign Class Section",
    });
    expect(sectionError).not.toBeNull();
  });

  it("lets the institution head read only their institution's academic structure", async () => {
    const { data: ownDepartments, error: ownError } = await headClient
      .from("departments")
      .select("id")
      .eq("institution_id", institutionA);
    expect(ownError).toBeNull();
    expect(ownDepartments?.map((item) => item.id)).toContain(departmentA);

    const { data: foreignDepartments, error: foreignError } = await headClient
      .from("departments")
      .select("id")
      .eq("institution_id", institutionB);
    expect(foreignError).toBeNull();
    expect(foreignDepartments).toEqual([]);

    const { data: updateRows, error: updateError } = await headClient
      .from("departments")
      .update({ name: "Head must not edit this" })
      .eq("id", departmentA)
      .select("id");
    expect(updateError).toBeNull();
    expect(updateRows).toEqual([]);
  });
  it("allows only approved students to update placement through the guarded RPC", async () => {
    const { error: updateError } = await studentClient.rpc("update_student_academic_profile", {
      p_full_name: "Approved Student",
      p_student_id: "PH30-001",
      p_phone: null,
      p_department_id: departmentA,
      p_class_id: classA,
      p_section_id: sectionA,
      p_semester: "untrusted semester",
      p_session_year: "untrusted session",
    });
    expect(updateError).toBeNull();

    const { data: profile, error: profileError } = await dbAdmin
      .from("profiles")
      .select("semester,session_year")
      .eq("id", users.approvedStudent!.id)
      .single();
    expect(profileError).toBeNull();
    expect(profile.semester).toBe("Semester 1");
    expect(profile.session_year).toBe("2026-2027");

    const { error: directUpdateError } = await studentClient
      .from("profiles")
      .update({ class_id: classB, department_id: departmentB })
      .eq("id", users.approvedStudent!.id);
    expect(directUpdateError).not.toBeNull();

    const { error: pendingUpdateError } = await pendingClient.rpc(
      "update_student_academic_profile",
      {
        p_full_name: "Pending Student",
        p_student_id: "PH30-PENDING",
        p_department_id: departmentA,
        p_class_id: classA,
        p_section_id: sectionA,
      },
    );
    expect(pendingUpdateError).not.toBeNull();
  });

  it("creates one wallet when admin approves a pending student", async () => {
    const { error: approvalError } = await adminClient.rpc("admin_review_admission", {
      p_target_user_id: users.approvalStudent!.id,
      p_status: "approved",
    });
    expect(approvalError).toBeNull();

    const { data: wallets, error: walletError } = await dbAdmin
      .from("wallets")
      .select("user_id,available_balance,wallet_balance")
      .eq("user_id", users.approvalStudent!.id);
    expect(walletError).toBeNull();
    expect(wallets).toHaveLength(1);
    expect(wallets[0]).toMatchObject({
      available_balance: 0,
      wallet_balance: 0,
    });
  });

  it("assigns fees and announcements only to the selected approved cohort", async () => {
    const { data: feeResult, error: feeError } = await adminClient.rpc("assign_cohort_fee", {
      p_institution_id: institutionA,
      p_title: "Phase 30 section fee",
      p_amount: 1250,
      p_due_date: "2026-12-30",
      p_category: "Exam",
      p_department_id: departmentA,
      p_class_id: classA,
      p_section_id: sectionA,
      p_session_year: "2026-2027",
      p_semester: "Semester 1",
    });
    expect(feeError).toBeNull();
    expect(feeResult).toMatchObject({ assigned_count: 1 });

    const { data: fees, error: feesError } = await dbAdmin
      .from("fees")
      .select("user_id")
      .eq("institution_id", institutionA)
      .eq("title", "Phase 30 section fee");
    expect(feesError).toBeNull();
    expect(fees).toEqual([{ user_id: users.approvedStudent!.id }]);

    const { data: announcement, error: announcementError } = await adminClient.rpc(
      "send_cohort_announcement",
      {
        p_title: "Section A notice",
        p_body: "This notice is for Section A only.",
        p_department_id: departmentA,
        p_class_id: classA,
        p_section_id: sectionA,
        p_session_year: "2026-2027",
        p_semester: "Semester 1",
      },
    );
    expect(announcementError).toBeNull();
    expect(announcement).toMatchObject({ recipient_count: 1 });

    const { data: noticeRows, error: noticeError } = await dbAdmin
      .from("notifications")
      .select("user_id,title")
      .eq("title", "Section A notice");
    expect(noticeError).toBeNull();
    expect(noticeRows).toEqual([{ user_id: users.approvedStudent!.id, title: "Section A notice" }]);
  });
});
