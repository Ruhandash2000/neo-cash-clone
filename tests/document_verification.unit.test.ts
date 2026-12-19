import { describe, it, expect, vi } from "vitest";
import {
  uploadDocumentHandler,
  verifySignaturesHandler,
} from "@/lib/signature-verification.functions";

const APP_ID = "11111111-1111-4111-8111-111111111111";
const STUDENT_DOC_ID = "22222222-2222-4222-8222-222222222222";
const GUARDIAN_DOC_ID = "33333333-3333-4333-8333-333333333333";
const FORM_DOC_ID = "44444444-4444-4444-8444-444444444444";
const VALID_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

describe("Unit Tests (Mocked DB) - Document Verification Handlers", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const createMockDb = (setup: any) => ({
    from: (table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue(
                setup.profileResponse ?? {
                  data: {
                    role: "student",
                    institution_id: "dhaka-city-college",
                    full_name: "Ruhan Dash",
                  },
                  error: null,
                },
              ),
            }),
          }),
        };
      }
      if (table === "partial_payment_applications") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue(
                  setup.appDataResponse ?? {
                    data: {
                      id: APP_ID,
                      status: "draft",
                      reason: "Family financial hardship",
                      requested_amount: 2500,
                      fee_title: "Tuition Fee",
                    },
                    error: null,
                  },
                ),
              }),
            }),
          }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue(setup.appUpdateResponse ?? { error: null }),
          }),
        };
      }
      if (table === "document_uploads") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                is: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue(
                    setup.identityDocResponse ?? {
                      data: {
                        id: STUDENT_DOC_ID,
                        doc_type: "student_identity",
                        identity_doc_kind: "nid",
                        storage_path: "student_1/dhaka-city-college/student_identity/id.png",
                        mime_type: "image/png",
                      },
                      error: null,
                    },
                  ),
                }),
                in: vi.fn().mockResolvedValue(
                  setup.docsResponse ?? {
                    data: [
                      {
                        id: GUARDIAN_DOC_ID,
                        doc_type: "guardian_id_card",
                        storage_path: "student_1/dhaka-city-college/guardian_id_card/g.png",
                        mime_type: "image/png",
                      },
                      {
                        id: FORM_DOC_ID,
                        doc_type: "application_form",
                        storage_path: "student_1/dhaka-city-college/application_form/f.png",
                        mime_type: "image/png",
                      },
                    ],
                    error: null,
                  },
                ),
              }),
            }),
          }),
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi
                .fn()
                .mockResolvedValue(
                  setup.docsInsertResponse ?? { data: { id: "new_doc" }, error: null },
                ),
            }),
          }),
        };
      }
      return {};
    },
    storage: {
      from: vi.fn().mockReturnValue({
        upload:
          setup.storageUploadMock ??
          vi.fn().mockResolvedValue(setup.storageUploadResponse ?? { error: null }),
        remove: setup.storageRemoveMock ?? vi.fn().mockResolvedValue({ error: null }),
      }),
    },
  });

  const getValidVerifyData = () => ({
    partialAppId: APP_ID,
    studentIdentityDocId: STUDENT_DOC_ID,
    guardianIdDocId: GUARDIAN_DOC_ID,
    applicationDocId: FORM_DOC_ID,
    guardianRelation: "father" as const,
    guardianName: "Kamal Dash",
  });

  describe("verifySignaturesHandler", () => {
    it("should reject documents attached to another application (or unauthorized)", async () => {
      const mockAI = { generateContent: vi.fn() };
      const db = createMockDb({
        appDataResponse: { data: null, error: new Error("Not found") },
      });
      const result = await verifySignaturesHandler(db, "student_1", getValidVerifyData(), mockAI);
      expect(result.ok).toBe(false);
      expect(result.error).toContain("access denied");
      expect(mockAI.generateContent).not.toHaveBeenCalled();
    });

    it("should reject missing document IDs", async () => {
      const mockAI = { generateContent: vi.fn() };
      const db = createMockDb({
        docsResponse: {
          data: [{ id: GUARDIAN_DOC_ID, doc_type: "guardian_id_card" }],
          error: null,
        },
      });
      const result = await verifySignaturesHandler(db, "student_1", getValidVerifyData(), mockAI);
      expect(result.ok).toBe(false);
      expect(result.error).toContain("Required identity and application documents were not found");
      expect(mockAI.generateContent).not.toHaveBeenCalled();
    });

    it("should reject wrong document types", async () => {
      const mockAI = { generateContent: vi.fn() };
      const db = createMockDb({
        docsResponse: {
          data: [
            { id: GUARDIAN_DOC_ID, doc_type: "guardian_id_card" },
            { id: FORM_DOC_ID, doc_type: "other_type" },
          ],
          error: null,
        },
      });
      const result = await verifySignaturesHandler(db, "student_1", getValidVerifyData(), mockAI);
      expect(result.ok).toBe(false);
      expect(result.error).toContain("Upload the guardian ID and signed application form");
      expect(mockAI.generateContent).not.toHaveBeenCalled();
    });

    it("should reject malformed verification payloads", async () => {
      const mockAI = { generateContent: vi.fn() };
      const db = createMockDb({});
      const data = { ...getValidVerifyData(), partialAppId: "not-a-uuid" };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await verifySignaturesHandler(db, "student_1", data as any, mockAI);
      expect(result.ok).toBe(false);
      expect(result.error).toContain("Application or document details are invalid");
      expect(mockAI.generateContent).not.toHaveBeenCalled();
    });
  });

  describe("uploadDocumentHandler", () => {
    it("should reject invalid upload when partialAppId is unowned", async () => {
      const db = createMockDb({
        appDataResponse: { data: null, error: new Error("Not found") },
      });
      const result = await uploadDocumentHandler(db, "student_1", {
        base64Data: VALID_PNG_BASE64,
        mimeType: "image/png",
        docType: "guardian_id_card",
        fileName: "a.png",
        partialAppId: APP_ID,
      });
      expect(result.ok).toBe(false);
      expect(result.error).toContain("access denied");
    });

    it("should cleanup storage exactly if DB insert fails", async () => {
      const storageUploadMock = vi.fn().mockResolvedValue({ error: null });
      const storageRemoveMock = vi.fn().mockResolvedValue({ error: null });
      const db = createMockDb({
        storageUploadMock,
        storageRemoveMock,
        docsInsertResponse: { data: null, error: new Error("DB Error") },
      });

      const result = await uploadDocumentHandler(db, "student_1", {
        base64Data: VALID_PNG_BASE64,
        mimeType: "image/png",
        docType: "guardian_id_card",
        fileName: "a.png",
        partialAppId: APP_ID,
      });

      expect(result.ok).toBe(false);
      expect(result.error).toContain("Could not save the document record");
      expect(storageUploadMock).toHaveBeenCalledTimes(1);
      expect(storageRemoveMock).toHaveBeenCalledTimes(1);

      const uploadedPath = storageUploadMock.mock.calls[0][0];
      const removedPathArray = storageRemoveMock.mock.calls[0][0];
      expect(removedPathArray).toEqual([uploadedPath]);
    });
  });
});
