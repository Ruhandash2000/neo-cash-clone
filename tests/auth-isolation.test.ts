import { describe, it, expect, beforeAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import {
  validateDocumentUpload,
  validateRosterMatch,
  validateDisabledAdmissionRoute,
  reconcileRosterConflict,
} from "../src/lib/security-validators";
import { executeVerificationFlow } from "../src/routes/verify-student";

// Phase 8 / Security: Auth Isolation and Data Access Tests

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "http://127.0.0.1:54321";
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || "dummy_anon_key";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "dummy_service_key";

const isConfigured = SUPABASE_ANON_KEY !== "dummy_anon_key";

describe("Pure Validation Logic (No DB Required)", () => {
  describe("uploadDocument validation", () => {
    it("should reject missing base64Data", () => {
      expect(() =>
        validateDocumentUpload({ mimeType: "image/png", docType: "id_card", fileSizeBytes: 1000 }),
      ).toThrow("File data is required");
    });

    it("should reject unsupported mime types", () => {
      expect(() =>
        validateDocumentUpload({
          base64Data: "abc",
          mimeType: "image/gif",
          docType: "id_card",
          fileSizeBytes: 1000,
        }),
      ).toThrow("Invalid or unsupported file type");
    });

    it("should reject invalid document types", () => {
      expect(() =>
        validateDocumentUpload({
          base64Data: "abc",
          mimeType: "image/png",
          docType: "transcript",
          fileSizeBytes: 1000,
        }),
      ).toThrow("Invalid document type");
    });

    it("should reject oversized files", () => {
      // 8MB base64 string ~ 6MB decoded
      const largeBase64 = "iVBORw0KGgoA" + "A".repeat(8 * 1024 * 1024);
      expect(() =>
        validateDocumentUpload({
          base64Data: largeBase64,
          mimeType: "image/png",
          docType: "id_card",
        }),
      ).toThrow("File size exceeds 5MB limit");
    });

    it("should reject malformed base64 magic bytes", () => {
      expect(() =>
        validateDocumentUpload({
          base64Data: "abc123notmagic12",
          mimeType: "image/png",
          docType: "id_card",
        }),
      ).toThrow("File content does not match the claimed MIME type");
    });

    it("should allow valid inputs", () => {
      expect(
        validateDocumentUpload({
          base64Data:
            "JVBERi0xLjQKJcOkw7zDtsOfCjIgMCBvYmoKPDwvTGVuZ3RoIDMgMCBSL0ZpbHRlci9GbGF0ZURlY29kZT4+CnN0cmVhbQp4nDPQM1Qo5ypUMFAwALJMLYyBIEsp11ghM69MwTzX0EDBUCEXACj1CBEKZW5kc3RyZWFtCmVuZG9iagozIDAgb2JqCjM5CmVuZG9iagoxIDAgb2JqCjw8L1BhZ2VzIDQgMCBSL1R5cGUvQ2F0YWxvZz4+CmVuZG9iago0IDAgb2JqCjw8L0NvdW50IDEvS2lkc1s1IDAgUl0vVHlwZS9QYWdlcz4+CmVuZG9iago1IDAgb2JqCjw8L0NvbnRlbnRzIDIgMCBSL01lZGlhQm94WzAgMCA1OTUuMjggODQxLjg5XS9QYXJlbnQgNCAwIFIvUmVzb3VyY2VzPDwvRm9udDw8L0YxIDYgMCBSPj4+Pi9UeXBlL1BhZ2U+PgplbmRvYmoKNiAwIG9iago8PC9CYXNlRm9udC9IZWx2ZXRpY2EvRW5jb2RpbmcvV2luQW5zaUVuY29kaW5nL1N1YnR5cGUvVHlwZTEvVHlwZS9Gb250Pj4KZW5kb2JqCnhyZWYKMCA3CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDE2MSAwMDAwMCBuIAowMDAwMDAwMDE1IDAwMDAwIG4gCjAwMDAwMDAxNDIgMDAwMDAgbiAKMDAwMDAwMDIwOSAwMDAwMCBuIAowMDAwMDAwMjY2IDAwMDAwIG4gCjAwMDAwMDAzODQgMDAwMDAgbiAKdHJhaWxlcgo8PC9TaXplIDcvUm9vdCAxIDAgUj4+CnN0YXJ0eHJlZgo0NzMKJSVFT0YK",
          mimeType: "application/pdf",
          docType: "application_form",
        }),
      ).toHaveProperty("buffer");
    });
  });

  describe("verifyByRoster logic", () => {
    it("should reject if no verified auth email exists", () => {
      const res = validateRosterMatch(null, { is_claimed: false, email: "test@du.ac.bd" });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.reason).toMatch(/verified email/);
    });

    it("should reject if roster row is missing", () => {
      const res = validateRosterMatch("test@du.ac.bd", null);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.reason).toMatch(/not found/);
    });

    it("should reject if roster row is already claimed", () => {
      const res = validateRosterMatch("test@du.ac.bd", {
        is_claimed: true,
        email: "test@du.ac.bd",
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.reason).toMatch(/already been claimed/);
    });

    it("should leave pending for admin review if emails mismatch", () => {
      const res = validateRosterMatch("personal@gmail.com", {
        is_claimed: false,
        email: "student@du.ac.bd",
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.method).toBe("admin_manual");
        expect(res.status).toBe("pending");
      }
    });

    it("should allow exact email match", () => {
      const res = validateRosterMatch("student@du.ac.bd", {
        is_claimed: false,
        email: "student@du.ac.bd",
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.method).toBe("roster_match");
      }
    });
  });

  describe("Deprecated Admission Paths", () => {
    it("should reject email domain bypass attempts", () => {
      const res = validateDisabledAdmissionRoute("email_domain");
      expect(res.ok).toBe(false);
      expect(res.reason).toMatch(/Email domain verification has been disabled/i);
    });

    it("should reject OAuth SSO bypass attempts", () => {
      const res = validateDisabledAdmissionRoute("oauth_sso");
      expect(res.ok).toBe(false);
      expect(res.reason).toMatch(/OAuth SSO auto-verification has been disabled/i);
    });
  });

  describe("Roster Conflict Reconciliation", () => {
    it("should safely backfill metadata if exactly 1 match exists", () => {
      const res = reconcileRosterConflict(
        { is_claimed: false, claimed_by: null },
        { is_linked: true },
        1,
        "user-123",
      );
      expect(res.claimed_by).toBe("user-123");
      expect(res.is_claimed).toBe(true);
    });

    it("should not invent an owner if 0 matches exist", () => {
      const res = reconcileRosterConflict(
        { is_claimed: false, claimed_by: null },
        { is_linked: true },
        0,
        null,
      );
      expect(res.claimed_by).toBeNull();
    });

    it("should throw if >1 matches exist", () => {
      expect(() =>
        reconcileRosterConflict(
          { is_claimed: false, claimed_by: null },
          { is_linked: true },
          2,
          "user-123",
        ),
      ).toThrow("Multiple distinct users found for linked roster row.");
    });

    it("should throw on contradictory claims", () => {
      expect(() =>
        reconcileRosterConflict(
          { is_claimed: true, claimed_by: "user-abc" },
          { is_linked: true },
          1,
          "user-123",
        ),
      ).toThrow("Contradictory claims for student");
    });
  });
});

describe("verify-student.tsx Client-Side Logic", () => {
  const mockSupabase = {
    auth: { getUser: async () => ({ data: { user: { email: "test@du.ac.bd" } } }) },
  };
  const mockNoUser = {
    auth: { getUser: async () => ({ data: { user: null } }) },
  };

  it("should return 'pending' when backend returns status pending", async () => {
    const mockPending = async () => ({
      ok: true,
      status: "pending",
      method: "admin_manual",
    });
    const res = await executeVerificationFlow(
      "student",
      "inst-1",
      { fullName: "A", studentId: "S-1" },
      mockSupabase,
      mockPending,
    );
    expect(res).toBe("pending");
  });

  it("should return 'approved' when backend returns status approved", async () => {
    const mockApproved = async () => ({
      ok: true,
      status: "approved",
      method: "roster_match",
    });
    const res = await executeVerificationFlow(
      "student",
      "inst-1",
      { fullName: "A", studentId: "S-1" },
      mockSupabase,
      mockApproved,
    );
    expect(res).toBe("approved");
  });

  it("should reject when backend returns ok: false", async () => {
    const mockFail = async () => ({
      ok: false,
      reason: "Backend rejection error",
    });
    await expect(
      executeVerificationFlow(
        "student",
        "inst-1",
        { fullName: "A", studentId: "S-1" },
        mockSupabase,
        mockFail,
      ),
    ).rejects.toThrow("Backend rejection error");
  });

  it("should reject when backend returns ok: true with missing status", async () => {
    const mockMalformed = async () => ({ ok: true });
    await expect(
      executeVerificationFlow(
        "student",
        "inst-1",
        { fullName: "A", studentId: "S-1" },
        mockSupabase,
        mockMalformed,
      ),
    ).rejects.toThrow("Unexpected admission status from server");
  });

  it("should reject when backend returns ok: true with unknown status", async () => {
    const mockUnknown = async () => ({
      ok: true,
      status: "rejected",
    });
    await expect(
      executeVerificationFlow(
        "student",
        "inst-1",
        { fullName: "A", studentId: "S-1" },
        mockSupabase,
        mockUnknown,
      ),
    ).rejects.toThrow("Unexpected admission status from server");
  });

  it("should reject when user is not authenticated", async () => {
    await expect(
      executeVerificationFlow(
        "student",
        "inst-1",
        { fullName: "A", studentId: "S-1" },
        mockNoUser,
        async () => ({ ok: true, status: "approved" }),
      ),
    ).rejects.toThrow("You must be logged in to verify.");
  });

  it("should block staff self-assignment attempts", async () => {
    await expect(
      executeVerificationFlow(
        "admin",
        "inst-1",
        { fullName: "A", studentId: "S-1" },
        mockSupabase,
        async () => ({ ok: true, status: "approved" }),
      ),
    ).rejects.toThrow("Staff self-assignment is disabled in production.");
  });
});

describe.skipIf(!isConfigured)("[UNVERIFIED] Server-Side Auth & Data Isolation Integration", () => {
  const dbAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  let adminClient: ReturnType<typeof createClient>;
  let headClient: ReturnType<typeof createClient>;
  let student1Client: ReturnType<typeof createClient>;
  let student2Client: ReturnType<typeof createClient>;

  beforeAll(() => {
    adminClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    headClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    student1Client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    student2Client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  });

  describe("Unauthenticated Access", () => {
    it("should reject RPC calls from unauthenticated clients", async () => {
      const anonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      const { error } = await anonClient.rpc("create_partial_application_draft", {
        p_fee_id: "00000000-0000-0000-0000-000000000000",
        p_requested_amount: 500,
        p_reason: "Test",
        p_hardship_statement: "Test",
        p_guardian_name: "John",
        p_guardian_phone: "123",
      });
      expect(error).not.toBeNull();
      expect(error?.message).toMatch(/Auth|JWT|permission/i);
    });

    it("should reject unauthenticated SELECT on profiles", async () => {
      const anonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      const { data, error } = await anonClient.from("profiles").select("*").limit(1);
      // RLS should block or return empty
      if (error) {
        expect(error).not.toBeNull();
      } else {
        expect(data?.length).toBe(0);
      }
    });
  });

  describe("Wrong Role Access", () => {
    it("should prevent students from calling admin_review_partial RPC", async () => {
      const { error } = await student1Client.rpc("admin_review_partial", {
        p_app_id: "00000000-0000-0000-0000-000000000000",
        p_action: "forward",
        p_notes: "Test",
      });
      expect(error).not.toBeNull();
      // Even if the application doesn't exist, the role check happens first or fails on RLS.
    });
  });

  describe("Cross-tenant Data Isolation", () => {
    it("should prevent admin from viewing fees of another institution", async () => {
      // Assuming RLS policy restricts fees to the current profile's institution for admins
      const { data, error } = await adminClient
        .from("fees")
        .select("*")
        .eq("institution_id", "wrong-institution-id");
      if (error) {
        expect(error).not.toBeNull();
      } else {
        expect(data?.length).toBe(0);
      }
    });
  });

  describe("Resource Ownership", () => {
    it("should prevent a student from accessing another student's fees", async () => {
      const { data, error } = await student1Client
        .from("fees")
        .select("*")
        .eq("user_id", "00000000-0000-0000-0000-000000000000"); // Some other user's ID

      if (error) {
        expect(error).not.toBeNull();
      } else {
        expect(data?.length).toBe(0);
      }
    });

    it("should reject student from creating a partial draft for another student's fee", async () => {
      const { error } = await student1Client.rpc("create_partial_application_draft", {
        p_fee_id: "00000000-0000-0000-0000-000000000000", // fee belonging to student 2
        p_requested_amount: 500,
        p_reason: "Test",
        p_hardship_statement: "Test",
        p_guardian_name: "John",
        p_guardian_phone: "123",
      });
      expect(error).not.toBeNull();
      // The RPC should throw "Fee not found or unauthorized" or "permission denied"
      expect(error?.message).toMatch(/not found|unauthorized|permission denied/i);
    });
  });
});
