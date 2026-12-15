import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { validateDocumentUpload } from "@/lib/security-validators";
import { supabase } from "@/integrations/supabase/client";
import { partialApplicationMutations } from "@/lib/db";

// Phase 12 Partial Payment & Workflow Tests

const SUPABASE_URL =
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
const isConfigured = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY && SUPABASE_ANON_KEY);

const dbAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY ?? "missing-service-role-key");

describe.skipIf(!isConfigured)("Phase 12: Partial Payment Workflow", () => {
  let studentClientA: ReturnType<typeof createClient>;
  let studentClientB: ReturnType<typeof createClient>;
  let adminClientA: ReturnType<typeof createClient>;
  let headClientA: ReturnType<typeof createClient>;
  let adminClientB: ReturnType<typeof createClient>;

  const cleanupInsts = new Set<string>();
  const cleanupUsers = new Set<string>();
  const cleanupStoragePaths: string[] = [];

  const instA = `inst_part_a_${Date.now()}`;
  const instB = `inst_part_b_${Date.now()}`;

  let stuAId: string, stuBId: string;
  let feeAId: string, feeA2Id: string, feeBId: string;
  let partialAppId: string;

  const trackUser = (id?: string) => {
    if (id) cleanupUsers.add(id);
  };

  const createTestInst = async (id: string) => {
    cleanupInsts.add(id);
    const { error } = await dbAdmin.from("institutions").upsert({ id, name: "Test Inst " + id });
    expect(error).toBeNull();
  };

  const createTestUser = async (email: string, role: string, instId: string) => {
    const { data: auth, error } = await dbAdmin.auth.admin.createUser({
      email,
      password: "password123",
      email_confirm: true,
    });
    expect(error).toBeNull();
    trackUser(auth.user?.id);
    await new Promise((r) => setTimeout(r, 500)); // wait for trigger

    const { error: updErr } = await dbAdmin
      .from("profiles")
      .update({ role, institution_id: instId, full_name: "Test " + role })
      .eq("id", auth.user!.id);
    expect(updErr).toBeNull();

    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY ?? "missing-anon-key");
    const { error: signErr } = await client.auth.signInWithPassword({
      email,
      password: "password123",
    });
    expect(signErr).toBeNull();

    return { user: auth.user!, client };
  };

  const createFee = async (userId: string, instId: string, status: string = "due") => {
    const { data, error } = await dbAdmin
      .from("fees")
      .insert({
        user_id: userId,
        institution_id: instId,
        title: "Tuition",
        amount: 1000,
        original_amount: 1000,
        status,
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    return data.id;
  };

  beforeAll(async () => {
    await createTestInst(instA);
    await createTestInst(instB);

    const stuA = await createTestUser(`stu_part_a_${Date.now()}@test.com`, "student", instA);
    studentClientA = stuA.client;
    stuAId = stuA.user.id;

    const stuB = await createTestUser(`stu_part_b_${Date.now()}@test.com`, "student", instB);
    studentClientB = stuB.client;
    stuBId = stuB.user.id;

    const admA = await createTestUser(`adm_part_a_${Date.now()}@test.com`, "admin", instA);
    adminClientA = admA.client;

    const hdA = await createTestUser(`hd_part_a_${Date.now()}@test.com`, "head", instA);
    headClientA = hdA.client;

    const admB = await createTestUser(`adm_part_b_${Date.now()}@test.com`, "admin", instB);
    adminClientB = admB.client;

    feeAId = await createFee(stuAId, instA, "due");
    feeA2Id = await createFee(stuAId, instA, "paid");
    feeBId = await createFee(stuBId, instB, "due");
  });

  afterAll(async () => {
    for (const uid of cleanupUsers) {
      const { error } = await dbAdmin.auth.admin.deleteUser(uid);
      if (error && error.code !== "user_not_found" && error.message !== "User not found") {
        console.error(`[deleteUser] Failed for ${uid}:`, error);
        expect(error).toBeNull();
      }
      // Verify absence
      const { data: checkUser } = await dbAdmin.auth.admin.getUserById(uid);
      expect(checkUser.user).toBeNull();
    }
    if (cleanupInsts.size > 0) {
      for (const inst of cleanupInsts) {
        const { error } = await dbAdmin.from("institutions").delete().eq("id", inst);
        expect(error).toBeNull();
      }
    }
    if (cleanupStoragePaths.length > 0) {
      const { error } = await dbAdmin.storage
        .from("partial-applications")
        .remove(cleanupStoragePaths);
      if (error) console.error("Storage cleanup error:", error);
    }
  });

  describe("Student Application Draft & Upload", () => {
    it("should reject draft if fee is already paid", async () => {
      const { error } = await studentClientA.rpc("create_partial_application_draft", {
        p_fee_id: feeA2Id,
        p_requested_amount: 500,
        p_reason: "Test",
        p_hardship_statement: "Test",
        p_guardian_name: "Guardian",
        p_guardian_phone: "01712345678",
      });
      expect(error).toBeDefined();
      expect(error?.message).toContain("Fee is already paid.");
    });

    it("should reject draft if requested amount is invalid", async () => {
      const { error } = await studentClientA.rpc("create_partial_application_draft", {
        p_fee_id: feeAId,
        p_requested_amount: 1500, // greater than fee amount 1000
        p_reason: "Test",
        p_hardship_statement: "Test",
        p_guardian_name: "Guardian",
        p_guardian_phone: "01712345678",
      });
      expect(error).toBeDefined();
      expect(error?.message).toContain(
        "Requested amount must be between 0 and the original fee amount.",
      );
    });

    it("should create a draft successfully", async () => {
      const { data, error } = await studentClientA.rpc("create_partial_application_draft", {
        p_fee_id: feeAId,
        p_requested_amount: 500,
        p_reason: "Test",
        p_hardship_statement: "Test",
        p_guardian_name: "Guardian",
        p_guardian_phone: "01712345678",
      });
      expect(error).toBeNull();
      expect(data.success).toBe(true);
      expect(data.application_id).toBeDefined();
      partialAppId = data.application_id;
    });

    it("should enforce RLS on storage upload (allow own, block others)", async () => {
      const fakeFile = new Blob(["dummy content"], { type: "image/png" });
      const myPath = `${stuAId}/application_form/test.png`;
      const otherPath = `${stuBId}/application_form/test.png`;

      // Student A can upload to their own folder
      const { error: err1 } = await studentClientA.storage
        .from("partial-applications")
        .upload(myPath, fakeFile);
      expect(err1).toBeNull();
      cleanupStoragePaths.push(myPath);

      // Student A cannot upload to Student B's folder
      const { error: err2 } = await studentClientA.storage
        .from("partial-applications")
        .upload(otherPath, fakeFile);
      expect(err2).toBeDefined();
    });
  });

  describe("Application Submission", () => {
    it("should reject submission from a user who does not own the draft", async () => {
      const { error } = await studentClientB.rpc("submit_partial_application", {
        p_app_id: partialAppId,
      });
      expect(error).toBeDefined();
      expect(error?.message).toContain("Application not found or unauthorized.");
    });

    it("should submit the application and transition to pending_admin", async () => {
      const { data, error } = await studentClientA.rpc("submit_partial_application", {
        p_app_id: partialAppId,
      });
      expect(error).toBeNull();
      expect(data.status).toBe("pending_admin");

      const { data: app } = await dbAdmin
        .from("partial_payment_applications")
        .select("status")
        .eq("id", partialAppId)
        .single();
      expect(app.status).toBe("pending_admin");
    });

    it("should reject duplicate transitions (e.g., submitting twice)", async () => {
      const { error } = await studentClientA.rpc("submit_partial_application", {
        p_app_id: partialAppId,
      });
      expect(error).toBeDefined();
      expect(error?.message).toContain(
        "Invalid state transition: Can only submit from draft or changes_requested.",
      );
    });
  });

  describe("Admin Review Queue (via DB Module)", () => {
    it("should reject admin from reviewing application outside their institution", async () => {
      // Use the actual production path partialApplicationMutations.adminReview
      // But we must first mock the session context
      await expect(
        partialApplicationMutations.adminReview(
          {
            applicationId: partialAppId,
            action: "forward",
            notes: "Looks good",
          },
          adminClientB,
        ),
      ).rejects.toThrow("Application not found in your institution.");
    });

    it("should allow authorized admin to forward to head", async () => {
      await expect(
        partialApplicationMutations.adminReview(
          {
            applicationId: partialAppId,
            action: "forward",
            notes: "Forwarded",
          },
          adminClientA,
        ),
      ).resolves.toBeUndefined();

      const { data: app } = await dbAdmin
        .from("partial_payment_applications")
        .select("status")
        .eq("id", partialAppId)
        .single();
      expect(app.status).toBe("forwarded_head");
    });

    it("should reject review if application is not pending_admin", async () => {
      await expect(
        partialApplicationMutations.adminReview(
          {
            applicationId: partialAppId,
            action: "forward",
            notes: "Again",
          },
          adminClientA,
        ),
      ).rejects.toThrow("Invalid state: Application is not pending admin review.");
    });
  });

  describe("Document Validation (Unit)", () => {
    it("should validate a correct image base64 shape and size", () => {
      // 10 bytes dummy png base64
      const validPngBase64 = "data:image/png;base64,iVBORw0KGgo=";
      const result = validateDocumentUpload({
        base64Data: validPngBase64,
        mimeType: "image/png",
        docType: "id_card",
        fileName: "test.png",
      });
      expect(result.buffer).toBeDefined();
    });

    it("should throw on mismatched data URI mime type", () => {
      expect(() =>
        validateDocumentUpload({
          base64Data: "data:image/jpeg;base64,iVBORw0KGgo=",
          mimeType: "image/png",
          docType: "id_card",
          fileName: "test.png",
        }),
      ).toThrow("Declared MIME type in data URI does not match requested MIME type");
    });

    it("should throw on invalid base64 characters", () => {
      expect(() =>
        validateDocumentUpload({
          base64Data: "invalid base64!@#",
          mimeType: "image/png",
          docType: "id_card",
          fileName: "test.png",
        }),
      ).toThrow("Invalid base64 encoding");
    });

    it("should throw on unsupported mime types", () => {
      expect(() =>
        validateDocumentUpload({
          base64Data: "iVBORw0KGgo=",
          mimeType: "application/json",
          docType: "id_card",
          fileName: "test.json",
        }),
      ).toThrow("Invalid or unsupported file type");
    });
  });

  describe("Head Final Approval Transaction", () => {
    it("should reject admin role trying to act as head", async () => {
      const { error } = await adminClientA.rpc("head_approve_partial", {
        p_app_id: partialAppId,
        p_action: "approve",
        p_approved_amount: 500,
        p_new_deadline: "2026-12-31",
        p_notes: "Approved",
      });
      expect(error).toBeDefined();
      expect(error?.message).toContain("Unauthorized: Only Head can do final review.");
    });

    it("should reject head action from outside institution", async () => {
      // Create Head in Inst B temporarily using adminClientB's token replaced by head
      const hdB = await createTestUser(`hd_part_b_${Date.now()}@test.com`, "head", instB);
      const { error } = await hdB.client.rpc("head_approve_partial", {
        p_app_id: partialAppId,
        p_action: "approve",
        p_approved_amount: 500,
        p_new_deadline: "2026-12-31",
        p_notes: "Approved",
      });
      expect(error).toBeDefined();
      expect(error?.message).toContain("Application not found in your institution.");
    });

    it("should reject head action if approved amount exceeds requested amount", async () => {
      await expect(
        partialApplicationMutations.headReview(
          {
            applicationId: partialAppId,
            action: "approve",
            approvedAmount: 1500, // Requested was 500
            newDeadline: "2026-12-31",
          },
          headClientA,
        ),
      ).rejects.toThrow("Invalid approved amount: Cannot exceed requested amount.");
    });

    it("should reject head action if approved amount is zero or negative", async () => {
      await expect(
        partialApplicationMutations.headReview(
          {
            applicationId: partialAppId,
            action: "approve",
            approvedAmount: 0,
            newDeadline: "2026-12-31",
          },
          headClientA,
        ),
      ).rejects.toThrow("Invalid approved amount: Must be greater than zero.");
    });

    it("should update fee status on final approval", async () => {
      await expect(
        partialApplicationMutations.headReview(
          {
            applicationId: partialAppId,
            action: "approve",
            approvedAmount: 500,
            newDeadline: "2026-12-31",
            notes: "Approved by Head",
          },
          headClientA,
        ),
      ).resolves.toBeUndefined();

      const { data: fee } = await dbAdmin
        .from("fees")
        .select("status, approved_partial_amt")
        .eq("id", feeAId)
        .single();
      expect(fee.status).toBe("partial_approved");
      expect(fee.approved_partial_amt).toBe(500);
    });
  });

  describe("AI Signature Score Regression", () => {
    it("should ensure a high AI score does not auto-approve or change application status", async () => {
      const feeA3Id = await createFee(stuAId, instA, "due");
      const { data: draftData, error: draftErr } = await studentClientA.rpc(
        "create_partial_application_draft",
        {
          p_fee_id: feeA3Id,
          p_requested_amount: 400,
          p_reason: "Need time",
          p_hardship_statement: "none",
          p_guardian_name: "none",
          p_guardian_phone: "none",
        },
      );
      expect(draftErr).toBeNull();
      const newAppId = draftData.application_id;

      // Submit the application normally
      await studentClientA.rpc("submit_partial_application", {
        p_app_id: newAppId,
      });

      // Simulate a high AI score updating the database
      const { error: updErr } = await dbAdmin
        .from("partial_payment_applications")
        .update({
          ai_match_score: 98,
          ai_match_status: "eligible_for_review",
        })
        .eq("id", newAppId);
      expect(updErr).toBeNull();

      // Ensure the status remains 'pending_admin'
      const { data: appData } = await dbAdmin
        .from("partial_payment_applications")
        .select("status")
        .eq("id", newAppId)
        .single();
      expect(appData.status).toBe("pending_admin");

      // Ensure the fee is NOT partial_approved
      const { data: feeData } = await dbAdmin
        .from("fees")
        .select("status")
        .eq("id", feeA3Id)
        .single();
      expect(feeData.status).toBe("due");
    });
  });
});
