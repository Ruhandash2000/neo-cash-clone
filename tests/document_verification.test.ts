import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import {
  uploadDocumentHandler,
  verifySignaturesHandler,
} from "@/lib/signature-verification.functions";
import { validateDocumentUpload } from "@/lib/security-validators";

const SUPABASE_URL =
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const isConfigured = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

const dbAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY ?? "missing-service-role-key");

describe.skipIf(!isConfigured)(
  "Integration Tests (requires local Supabase) - Document AI and Signature Verification",
  () => {
    const cleanupUsers = new Set<string>();
    const cleanupInsts = new Set<string>();
    const cleanupFees = new Set<string>();
    const cleanupApps = new Set<string>();
    const cleanupDocs = new Set<string>();
    const cleanupStoragePaths: string[] = [];

    const instId = `inst_doc_${Date.now()}`;
    let student1Id: string;
    let student2Id: string;
    let partialAppId: string;
    let feeId: string;

    beforeAll(async () => {
      // 1. Create Inst
      cleanupInsts.add(instId);
      await dbAdmin.from("institutions").upsert({ id: instId, name: "Test Inst" });

      // 2. Create Student 1
      const { data: auth1 } = await dbAdmin.auth.admin.createUser({
        email: `stu1_${Date.now()}@test.com`,
        password: "password123",
        email_confirm: true,
      });
      student1Id = auth1.user!.id;
      cleanupUsers.add(student1Id);

      // 3. Create Student 2
      const { data: auth2 } = await dbAdmin.auth.admin.createUser({
        email: `stu2_${Date.now()}@test.com`,
        password: "password123",
        email_confirm: true,
      });
      student2Id = auth2.user!.id;
      cleanupUsers.add(student2Id);

      // Wait for triggers
      await new Promise((r) => setTimeout(r, 500));

      await dbAdmin
        .from("profiles")
        .update({ role: "student", institution_id: instId })
        .in("id", [student1Id, student2Id]);

      // 4. Create Fee and App for Student 1
      const { data: fee } = await dbAdmin
        .from("fees")
        .insert({
          user_id: student1Id,
          institution_id: instId,
          title: "Test Fee",
          amount: 1000,
          original_amount: 1000,
          status: "due",
        })
        .select("id")
        .single();
      feeId = fee!.id;
      cleanupFees.add(feeId);

      const { data: app } = await dbAdmin
        .from("partial_payment_applications")
        .insert({
          fee_id: feeId,
          user_id: student1Id,
          institution_id: instId,
          student_name: "Test",
          student_college_id: "T1",
          fee_title: "Test",
          original_amount: 1000,
          requested_amount: 500,
          status: "draft",
        })
        .select("id")
        .single();

      partialAppId = app!.id;
      cleanupApps.add(partialAppId);
    });

    afterAll(async () => {
      // Teardown fail/assert if removal returns an error
      if (cleanupStoragePaths.length > 0) {
        const { error } = await dbAdmin.storage
          .from("partial-applications")
          .remove(cleanupStoragePaths);
        expect(error, "Storage cleanup failed").toBeNull();
      }

      // Explicit document removal
      for (const doc of cleanupDocs) {
        const { error } = await dbAdmin.from("document_uploads").delete().eq("id", doc);
        expect(error, `Document row cleanup failed for ${doc}`).toBeNull();
      }

      // Explicit app removal
      for (const app of cleanupApps) {
        const { error } = await dbAdmin.from("partial_payment_applications").delete().eq("id", app);
        expect(error, `Application cleanup failed for ${app}`).toBeNull();
      }

      // Explicit fee removal
      for (const fee of cleanupFees) {
        const { error } = await dbAdmin.from("fees").delete().eq("id", fee);
        expect(error, `Fee cleanup failed for ${fee}`).toBeNull();
      }

      // Profiles are cascade-deleted when auth users are deleted, but we can verify users deleted
      for (const uid of cleanupUsers) {
        const { error } = await dbAdmin.auth.admin.deleteUser(uid);
        expect(error, `User cleanup failed for ${uid}`).toBeNull();
      }

      for (const inst of cleanupInsts) {
        const { error } = await dbAdmin.from("institutions").delete().eq("id", inst);
        expect(error, `Institution cleanup failed for ${inst}`).toBeNull();
      }
    });

    describe("Validation", () => {
      it("should enforce validation rules without Vertex AI", () => {
        // Valid case
        expect(() =>
          validateDocumentUpload({
            base64Data:
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
            mimeType: "image/png",
            docType: "id_card",
            fileName: "test.png",
          }),
        ).not.toThrow();

        // Invalid MIME type
        expect(() =>
          validateDocumentUpload({
            base64Data: "aGVsbG8=",
            mimeType: "application/pdf",
            docType: "id_card",
            fileName: "test.pdf",
          }),
        ).toThrow("File content does not match the claimed MIME type");
      });
    });

    describe("uploadDocumentHandler", () => {
      it("should upload a valid document and record it in the DB", async () => {
        const result = await uploadDocumentHandler(dbAdmin, student1Id, {
          base64Data:
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          mimeType: "image/png",
          docType: "id_card",
          fileName: "id_card.png",
          fileSizeBytes: 100,
          studentId: student1Id,
          partialAppId,
        });

        expect(result.ok).toBe(true);
        expect(result.docId).toBeDefined();
        expect(result.storagePath).toBeDefined();
        cleanupStoragePaths.push(result.storagePath!);
        if (result.docId) cleanupDocs.add(result.docId);
      });

      it("should reject unauthorized ownership when uploading for an app that belongs to someone else", async () => {
        const result = await uploadDocumentHandler(dbAdmin, student2Id, {
          // Using student 2 but app belongs to student 1
          base64Data:
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          mimeType: "image/png",
          docType: "id_card",
          fileName: "id_card.png",
          fileSizeBytes: 100,
          studentId: student2Id,
          partialAppId,
        });

        expect(result.ok).toBe(false);
        expect(result.error).toContain(
          "Unauthorized: Application not found or belongs to another user.",
        );
      });
    });

    describe("verifySignaturesHandler", () => {
      let idCardDocId: string;
      let applicationDocId: string;

      const mockAI = {
        generateContent: async () => ({
          response: {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: '{"similarityScore": 95, "verdict": "verified", "reasoning": "Matches perfectly."}',
                    },
                  ],
                },
              },
            ],
          },
        }),
      };

      const mockFailedAI = {
        generateContent: async () => ({
          response: {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: "invalid json format",
                    },
                  ],
                },
              },
            ],
          },
        }),
      };

      beforeAll(async () => {
        // Upload 2 documents for testing
        const res1 = await uploadDocumentHandler(dbAdmin, student1Id, {
          base64Data:
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          mimeType: "image/png",
          docType: "id_card",
          fileName: "id.png",
          fileSizeBytes: 100,
          studentId: student1Id,
          partialAppId,
        });
        cleanupStoragePaths.push(res1.storagePath!);
        idCardDocId = res1.docId!;
        cleanupDocs.add(idCardDocId);

        const res2 = await uploadDocumentHandler(dbAdmin, student1Id, {
          base64Data:
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          mimeType: "image/png",
          docType: "application_form",
          fileName: "app.png",
          fileSizeBytes: 100,
          studentId: student1Id,
          partialAppId,
        });
        cleanupStoragePaths.push(res2.storagePath!);
        applicationDocId = res2.docId!;
        cleanupDocs.add(applicationDocId);
      });

      it("should reject duplicate document IDs", async () => {
        const result = await verifySignaturesHandler(
          dbAdmin,
          student1Id,
          {
            idCardBase64: "...",
            idCardMimeType: "image/png",
            applicationBase64: "...",
            applicationMimeType: "image/png",
            partialAppId,
            idCardDocId,
            applicationDocId: idCardDocId, // DUPLICATE
            studentId: student1Id,
          },
          mockAI,
        );

        expect(result.ok).toBe(false);
        expect(result.error).toContain("Duplicate document IDs");
      });

      it("should reject cross-user document verification", async () => {
        // Try to verify with Student 2
        const result = await verifySignaturesHandler(
          dbAdmin,
          student2Id,
          {
            idCardBase64: "...",
            idCardMimeType: "image/png",
            applicationBase64: "...",
            applicationMimeType: "image/png",
            partialAppId,
            idCardDocId,
            applicationDocId,
            studentId: student2Id,
          },
          mockAI,
        );

        expect(result.ok).toBe(false);
        expect(result.error).toContain("Unauthorized");
      });

      it("should handle Vertex AI failure/response parsing error", async () => {
        const result = await verifySignaturesHandler(
          dbAdmin,
          student1Id,
          {
            idCardBase64:
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
            idCardMimeType: "image/png",
            applicationBase64:
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
            applicationMimeType: "image/png",
            partialAppId,
            idCardDocId,
            applicationDocId,
            studentId: student1Id,
          },
          mockFailedAI,
        );

        expect(result.ok).toBe(false);
        expect(result.error).toContain("Invalid AI response format");
      });

      it("should successfully verify documents and update AI score", async () => {
        const result = await verifySignaturesHandler(
          dbAdmin,
          student1Id,
          {
            idCardBase64:
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
            idCardMimeType: "image/png",
            applicationBase64:
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
            applicationMimeType: "image/png",
            partialAppId,
            idCardDocId,
            applicationDocId,
            studentId: student1Id,
          },
          mockAI,
        );

        expect(result.ok).toBe(true);
        expect(result.similarityScore).toBe(95);

        const { data: updatedApp } = await dbAdmin
          .from("partial_payment_applications")
          .select("ai_match_score, ai_match_status")
          .eq("id", partialAppId)
          .single();

        expect(updatedApp.ai_match_score).toBe(95);
        expect(updatedApp.ai_match_status).toBe("eligible_for_review");
      });
    });
  },
);
