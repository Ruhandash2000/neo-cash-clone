import { describe, it, expect, vi } from "vitest";
import {
  uploadDocumentHandler,
  verifySignaturesHandler,
} from "@/lib/signature-verification.functions";

describe("Unit Tests (Mocked DB) - Document Verification Handlers", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const createMockDb = (setup: any) => ({
    from: (table: string) => {
      if (table === "partial_payment_applications") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                single: vi
                  .fn()
                  .mockResolvedValue(
                    setup.appDataResponse || { data: { id: "app_1" }, error: null },
                  ),
              }),
            }),
          }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue(setup.appUpdateResponse || { error: null }),
          }),
        };
      }
      if (table === "document_uploads") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                in: vi.fn().mockResolvedValue(
                  setup.docsResponse || {
                    data: [
                      { id: "doc1", doc_type: "id_card" },
                      { id: "doc2", doc_type: "application_form" },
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
                  setup.docsInsertResponse || { data: { id: "new_doc" }, error: null },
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
          setup.storageUploadMock ||
          vi.fn().mockResolvedValue(setup.storageUploadResponse || { error: null }),
        remove: setup.storageRemoveMock || vi.fn().mockResolvedValue({ error: null }),
      }),
    },
  });

  const getValidVerifyData = () => ({
    idCardBase64:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    idCardMimeType: "image/png",
    applicationBase64:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    applicationMimeType: "image/png",
    partialAppId: "app_1",
    idCardDocId: "doc1",
    applicationDocId: "doc2",
    studentId: "student_1",
  });

  describe("verifySignaturesHandler", () => {
    it("should reject documents attached to another application (or unauthorized)", async () => {
      const mockAI = { generateContent: vi.fn() };
      const db = createMockDb({
        appDataResponse: { data: null, error: new Error("Not found") },
      });
      const result = await verifySignaturesHandler(db, "student_1", getValidVerifyData(), mockAI);
      expect(result.ok).toBe(false);
      expect(result.error).toContain("Unauthorized");
      expect(mockAI.generateContent).not.toHaveBeenCalled(); // Confirm Vertex AI is never called
    });

    it("should reject missing document IDs", async () => {
      const mockAI = { generateContent: vi.fn() };
      const db = createMockDb({
        docsResponse: { data: [{ id: "doc1", doc_type: "id_card" }], error: null }, // Only 1 doc returned
      });
      const result = await verifySignaturesHandler(db, "student_1", getValidVerifyData(), mockAI);
      expect(result.ok).toBe(false);
      expect(result.error).toContain("Documents not found or do not belong to this application");
      expect(mockAI.generateContent).not.toHaveBeenCalled();
    });

    it("should reject wrong document types", async () => {
      const mockAI = { generateContent: vi.fn() };
      const db = createMockDb({
        docsResponse: {
          data: [
            { id: "doc1", doc_type: "id_card" },
            { id: "doc2", doc_type: "other_type" },
          ],
          error: null,
        },
      });
      const result = await verifySignaturesHandler(db, "student_1", getValidVerifyData(), mockAI);
      expect(result.ok).toBe(false);
      expect(result.error).toContain("Missing required document types");
      expect(mockAI.generateContent).not.toHaveBeenCalled();
    });

    it("should reject malformed payloads", async () => {
      const mockAI = { generateContent: vi.fn() };
      const db = createMockDb({});
      const data = getValidVerifyData();
      data.idCardBase64 = "invalid_base64!";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await verifySignaturesHandler(db, "student_1", data as any, mockAI);
      expect(result.ok).toBe(false);
      expect(result.error).toContain("Invalid base64 encoding");
      expect(mockAI.generateContent).not.toHaveBeenCalled();
    });
  });

  describe("uploadDocumentHandler", () => {
    it("should reject invalid upload when partialAppId is unowned", async () => {
      const db = createMockDb({
        appDataResponse: { data: null, error: new Error("Not found") },
      });
      const result = await uploadDocumentHandler(db, "student_1", {
        base64Data: "valid",
        mimeType: "image/png",
        docType: "id_card",
        fileName: "a.png",
        studentId: "student_1",
        fileSizeBytes: 100,
        partialAppId: "app_1",
      });
      expect(result.ok).toBe(false);
      expect(result.error).toContain("Unauthorized");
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
        base64Data:
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        mimeType: "image/png",
        docType: "id_card",
        fileName: "a.png",
        studentId: "student_1",
        fileSizeBytes: 100,
        partialAppId: "app_1",
      });

      expect(result.ok).toBe(false);
      expect(result.error).toBe("DB Error");
      expect(storageUploadMock).toHaveBeenCalledTimes(1);
      expect(storageRemoveMock).toHaveBeenCalledTimes(1);

      // Ensure it's removing the exact path generated
      const uploadedPath = storageUploadMock.mock.calls[0][0];
      const removedPathArray = storageRemoveMock.mock.calls[0][0];
      expect(removedPathArray).toEqual([uploadedPath]);
    });
  });
});
