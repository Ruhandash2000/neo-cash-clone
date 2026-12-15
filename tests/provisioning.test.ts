import { describe, it, expect, vi } from "vitest";
import {
  processStaffInvite,
  _processGetInstitutions,
  _processActivateInstitution,
  _processAcceptStaffInvitation,
  _processCheckPendingInvitation,
} from "../src/lib/provisioning.functions";

describe("Provisioning & Staff Account Server Logic (Unit)", () => {
  const mockContext = { userId: "mock-actor-id" };

  const createMockDb = (
    rpcError: unknown = null,
    existingProfile: unknown = null,
    inviteError: unknown = null,
    inviteData: unknown = { user: { id: "new-user-id" } },
    pendingInvitation: unknown = null,
    auditError: unknown = null,
    callerProfile: unknown = { role: "provisioner", institution_id: null },
  ) => {
    const supabaseAuthClient = {
      rpc: async (fnName: string, _args: unknown) => {
        if (fnName === "create_staff_invitation") {
          if (rpcError) return { data: null, error: rpcError };
          return { data: "mock-invite-id", error: null };
        }
        return { data: null, error: null };
      },
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (table === "profiles") {
                return { data: callerProfile, error: null };
              }
              return { data: null, error: null };
            },
            single: async () => ({ data: { role: "provisioner" }, error: null }),
          }),
        }),
      }),
    };

    const supabaseAdmin = {
      auth: {
        admin: {
          inviteUserByEmail: async () => {
            if (inviteError) return { data: null, error: inviteError };
            return { data: inviteData, error: null };
          },
        },
      },
      from: (table: string) => {
        const query = {
          select: () => query,
          eq: () => query,
          gt: () => query,
          ilike: () => query,
          maybeSingle: async () => ({
            data: table === "staff_invitations" ? pendingInvitation : existingProfile,
            error: null,
          }),
          update: () => query,
          insert: async () => ({ error: table === "activity_history" ? auditError : null }),
          then: (resolve: (value: { error: null }) => unknown) =>
            Promise.resolve({ error: null }).then(resolve),
        };
        return query;
      },
    };

    return { supabaseAuthClient, supabaseAdmin };
  };

  describe("getInstitutions Server Logic", () => {
    it("returns list of institutions ordered by name", async () => {
      const mockDb = {
        from: (table: string) => {
          expect(table).toBe("institutions");
          return {
            select: () => ({
              order: () => Promise.resolve({ data: [{ id: "inst-1", name: "DCC" }], error: null }),
            }),
          };
        },
      };
      const res = await _processGetInstitutions(mockDb);
      expect(res).toEqual([{ id: "inst-1", name: "DCC" }]);
    });

    it("sanitizes raw DB error and logs diagnostic code server-side", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const mockDb = {
        from: () => ({
          select: () => ({
            order: () =>
              Promise.resolve({
                data: null,
                error: { message: "Internal Postgres query failure", code: "50000" },
              }),
          }),
        }),
      };

      await expect(_processGetInstitutions(mockDb)).rejects.toThrow(
        "Failed to load institutions. Please retry.",
      );
      expect(consoleSpy).toHaveBeenCalledWith("[getInstitutions] DB error:", "50000");
      consoleSpy.mockRestore();
    });
  });

  describe("activateInstitution Server Logic", () => {
    it("succeeds when actor is provisioner and RPC passes", async () => {
      const mockDb = {
        from: (table: string) => {
          expect(table).toBe("profiles");
          return {
            select: () => ({
              eq: () => ({
                single: () => Promise.resolve({ data: { role: "provisioner" }, error: null }),
              }),
            }),
          };
        },
        rpc: (fnName: string, args: unknown) => {
          expect(fnName).toBe("activate_institution");
          expect(args).toEqual({ p_inst_id: "inst-1" });
          return Promise.resolve({ data: null, error: null });
        },
      };

      const res = await _processActivateInstitution(mockDb, "provisioner-id", {
        institutionId: "inst-1",
      });
      expect(res).toEqual({ success: true });
    });

    it("throws unauthorized error if user profile is not provisioner", async () => {
      const mockDb = {
        from: () => ({
          select: () => ({
            eq: () => ({
              single: () => Promise.resolve({ data: { role: "student" }, error: null }),
            }),
          }),
        }),
      };

      await expect(
        _processActivateInstitution(mockDb, "student-id", { institutionId: "inst-1" }),
      ).rejects.toThrow("Unauthorized: Only provisioner can activate institutions.");
    });

    it("surfaces known business validation errors from activation RPC", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const mockDb = {
        from: () => ({
          select: () => ({
            eq: () => ({
              single: () => Promise.resolve({ data: { role: "provisioner" }, error: null }),
            }),
          }),
        }),
        rpc: () =>
          Promise.resolve({
            data: null,
            error: {
              message: "Institution must have exactly 1 Admin before activation.",
              code: "P0001",
            },
          }),
      };

      await expect(
        _processActivateInstitution(mockDb, "provisioner-id", { institutionId: "inst-1" }),
      ).rejects.toThrow("Institution must have exactly 1 Admin before activation.");
      expect(consoleSpy).toHaveBeenCalledWith("[activateInstitution] RPC error:", "P0001");
      consoleSpy.mockRestore();
    });

    it("sanitizes unknown DB errors from activation RPC", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const mockDb = {
        from: () => ({
          select: () => ({
            eq: () => ({
              single: () => Promise.resolve({ data: { role: "provisioner" }, error: null }),
            }),
          }),
        }),
        rpc: () =>
          Promise.resolve({
            data: null,
            error: {
              message: "relation 'institution_activations' does not exist",
              code: "42P01",
            },
          }),
      };

      await expect(
        _processActivateInstitution(mockDb, "provisioner-id", { institutionId: "inst-1" }),
      ).rejects.toThrow("Failed to activate institution. Please retry.");
      expect(consoleSpy).toHaveBeenCalledWith("[activateInstitution] RPC error:", "42P01");
      consoleSpy.mockRestore();
    });
  });

  describe("processStaffInvite RPC & Logic", () => {
    it("should succeed when RPC creates invite and auth invite succeeds", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb();
      const res = await processStaffInvite(
        mockContext,
        { email: "a@test.com", fullName: "Admin Person", role: "admin", institutionId: "dcc" },
        supabaseAuthClient,
        supabaseAdmin,
      );
      expect(res.success).toBe(true);
      expect(res.userId).toBe("new-user-id");
    });

    it("should throw when RPC returns slot limit error", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb({
        message: "Institution already has maximum 1 admin.",
      });
      await expect(
        processStaffInvite(
          mockContext,
          { email: "a@test.com", fullName: "Admin Person", role: "admin", institutionId: "dcc" },
          supabaseAuthClient,
          supabaseAdmin,
        ),
      ).rejects.toThrow("Institution already has maximum 1 admin.");
    });

    it("should throw when RPC returns unauthorized error", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb({
        message: "Unauthorized actor.",
      });
      await expect(
        processStaffInvite(
          mockContext,
          { email: "a@test.com", fullName: "Admin Person", role: "admin", institutionId: "dcc" },
          supabaseAuthClient,
          supabaseAdmin,
        ),
      ).rejects.toThrow("Unauthorized actor.");
    });

    it("should return idempotent success when user already has matching profile", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb(null, {
        id: "existing-id",
        role: "admin",
        institution_id: "dcc",
      });
      const res = await processStaffInvite(
        mockContext,
        { email: "a@test.com", fullName: "Admin Person", role: "admin", institutionId: "dcc" },
        supabaseAuthClient,
        supabaseAdmin,
      );
      expect(res.success).toBe(true);
      expect(res.userId).toBe("existing-id");
      expect(res.message).toContain("User is already registered");
    });

    it("reuses a linked pending invite without sending another Auth email", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb(
        null,
        null,
        null,
        { user: { id: "should-not-be-used" } },
        {
          id: "pending-invite-id",
          role: "admin",
          institution_id: "dcc",
          expires_at: "2026-12-01T00:00:00.000Z",
          auth_user_id: "existing-auth-user",
        },
      );
      const inviteSpy = vi.spyOn(supabaseAdmin.auth.admin, "inviteUserByEmail");

      const result = await processStaffInvite(
        mockContext,
        { email: "admin@dcc.edu.bd", fullName: "Amina Admin", role: "admin", institutionId: "dcc" },
        supabaseAuthClient,
        supabaseAdmin,
      );

      expect(result.userId).toBe("existing-auth-user");
      expect(inviteSpy).not.toHaveBeenCalled();
    });

    it("links an existing student account to a matching pending staff invite", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb(
        null,
        { id: "existing-student", role: "student", institution_id: null },
        null,
        undefined,
        {
          id: "pending-invite-id",
          role: "head",
          institution_id: "dcc",
          expires_at: "2026-12-01T00:00:00.000Z",
          auth_user_id: null,
        },
      );

      const result = await processStaffInvite(
        mockContext,
        { email: "head@dcc.edu.bd", fullName: "Amina Head", role: "head", institutionId: "dcc" },
        supabaseAuthClient,
        supabaseAdmin,
      );

      expect(result.userId).toBe("existing-student");
      expect(result.message).toContain("ready to accept");
    });

    it("should throw on duplicate pending invite for different role/institution", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb({
        message:
          "A pending invitation for this email already exists with a different role or institution.",
      });
      await expect(
        processStaffInvite(
          mockContext,
          { email: "a@test.com", fullName: "Admin Person", role: "admin", institutionId: "dcc" },
          supabaseAuthClient,
          supabaseAdmin,
        ),
      ).rejects.toThrow("User already exists with a different role or institution.");
    });

    it("should sanitize Supabase Auth Admin invite error without leaking internal provider details", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const { supabaseAuthClient, supabaseAdmin } = createMockDb(null, null, {
        message: "Database timeout in internal auth system: connection pool exhausted",
        code: "AUTH_DB_TIMEOUT",
      });

      await expect(
        processStaffInvite(
          mockContext,
          { email: "a@test.com", fullName: "Admin Person", role: "admin", institutionId: "dcc" },
          supabaseAuthClient,
          supabaseAdmin,
        ),
      ).rejects.toThrow("Failed to send staff invitation email. Please retry.");

      expect(consoleSpy).toHaveBeenCalledWith(
        "[processStaffInvite] Auth invite error:",
        "AUTH_DB_TIMEOUT",
      );
      consoleSpy.mockRestore();
    });

    it("should normalize email to lowercase before RPC call", async () => {
      let capturedEmail = "";
      const supabaseAuthClient = {
        rpc: async (_fn: string, args: Record<string, string>) => {
          capturedEmail = args.p_email;
          return { data: "mock-invite-id", error: null };
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { role: "provisioner", institution_id: null },
                error: null,
              }),
            }),
          }),
        }),
      };
      const { supabaseAdmin } = createMockDb();

      await processStaffInvite(
        mockContext,
        { email: "Admin@Test.COM", fullName: "Admin Person", role: "admin", institutionId: "dcc" },
        supabaseAuthClient,
        supabaseAdmin,
      );
      expect(capturedEmail).toBe("admin@test.com");
    });

    it("should pass role to RPC correctly", async () => {
      let capturedRole = "";
      const supabaseAuthClient = {
        rpc: async (_fn: string, args: Record<string, string>) => {
          capturedRole = args.p_role;
          return { data: "mock-invite-id", error: null };
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { role: "provisioner", institution_id: null },
                error: null,
              }),
            }),
          }),
        }),
      };
      const { supabaseAdmin } = createMockDb();

      await processStaffInvite(
        mockContext,
        { email: "h@test.com", fullName: "Head Person", role: "head", institutionId: "dcc" },
        supabaseAuthClient,
        supabaseAdmin,
      );
      expect(capturedRole).toBe("head");
    });

    it("should NOT expose raw DB errors to the client for unknown RPC failures", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const { supabaseAuthClient, supabaseAdmin } = createMockDb({
        message: 'relation "staff_invitations" does not exist',
        code: "42P01",
      });
      await expect(
        processStaffInvite(
          mockContext,
          { email: "a@test.com", fullName: "Admin Person", role: "admin", institutionId: "dcc" },
          supabaseAuthClient,
          supabaseAdmin,
        ),
      ).rejects.toThrow("Failed to create staff invitation. Please retry.");
      expect(consoleSpy).toHaveBeenCalledWith("[processStaffInvite] RPC error:", "42P01");
      consoleSpy.mockRestore();
    });

    it("should surface maximum head limit error", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb({
        message: "Institution already has maximum 1 head.",
      });
      await expect(
        processStaffInvite(
          mockContext,
          { email: "h@test.com", fullName: "Head Person", role: "head", institutionId: "dcc" },
          supabaseAuthClient,
          supabaseAdmin,
        ),
      ).rejects.toThrow("Institution already has maximum 1 head.");
    });

    it("blocks provisioners from creating teacher accounts directly", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb();
      await expect(
        processStaffInvite(
          mockContext,
          {
            email: "t@test.com",
            fullName: "Teacher Person",
            role: "teacher",
            institutionId: "dcc",
          },
          supabaseAuthClient,
          supabaseAdmin,
        ),
      ).rejects.toThrow("Provisioner should not create teachers directly.");
    });

    it("blocks an admin from inviting a teacher into another institution", async () => {
      const { supabaseAuthClient, supabaseAdmin } = createMockDb(
        null,
        null,
        null,
        undefined,
        null,
        null,
        { role: "admin", institution_id: "dcc" },
      );
      await expect(
        processStaffInvite(
          mockContext,
          {
            email: "t@test.com",
            fullName: "Teacher Person",
            role: "teacher",
            institutionId: "other",
          },
          supabaseAuthClient,
          supabaseAdmin,
        ),
      ).rejects.toThrow("Admins can only invite teachers at their own institution.");
    });

    it("safely logs audit log insert error server-side without failing the invite operation", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const { supabaseAuthClient, supabaseAdmin } = createMockDb(
        null,
        null,
        null,
        { user: { id: "invited-user-id" } },
        null,
        { message: "Audit DB write error", code: "50001" },
        { role: "admin", institution_id: "dcc" },
      );

      const res = await processStaffInvite(
        mockContext,
        { email: "t@test.com", fullName: "Teacher Person", role: "teacher", institutionId: "dcc" },
        supabaseAuthClient,
        supabaseAdmin,
      );

      expect(res.success).toBe(true);
      expect(res.userId).toBe("invited-user-id");
      expect(consoleSpy).toHaveBeenCalledWith("[processStaffInvite] Audit log error:", "50001");
      consoleSpy.mockRestore();
    });
  });

  describe("acceptStaffInvitation Server Logic (Unit)", () => {
    it("succeeds when accept_staff_invitation RPC executes", async () => {
      const mockDb = {
        rpc: async (fnName: string) => {
          expect(fnName).toBe("accept_staff_invitation");
          return { data: null, error: null };
        },
      };

      const res = await _processAcceptStaffInvitation(mockDb);
      expect(res.success).toBe(true);
      expect(res.message).toContain("Invitation accepted");
    });

    it("surfaces known business validation error", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const mockDb = {
        rpc: async () => ({
          data: null,
          error: { message: "Email must be confirmed before accepting invitation.", code: "P0001" },
        }),
      };

      await expect(_processAcceptStaffInvitation(mockDb)).rejects.toThrow(
        "Email must be confirmed before accepting invitation.",
      );
      expect(consoleSpy).toHaveBeenCalledWith("[acceptStaffInvitation] RPC error:", "P0001");
      consoleSpy.mockRestore();
    });

    it("sanitizes unknown DB error from accept_staff_invitation RPC", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const mockDb = {
        rpc: async () => ({
          data: null,
          error: { message: "deadlock detected in table profiles", code: "40P01" },
        }),
      };

      await expect(_processAcceptStaffInvitation(mockDb)).rejects.toThrow(
        "Failed to accept invitation. Please retry.",
      );
      expect(consoleSpy).toHaveBeenCalledWith("[acceptStaffInvitation] RPC error:", "40P01");
      consoleSpy.mockRestore();
    });
  });

  describe("checkPendingInvitation Server Logic (Unit)", () => {
    it("throws a generic, user-safe error on RPC failure without exposing DB internals", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const mockDb = {
        rpc: async (fnName: string) => {
          if (fnName === "check_pending_staff_invitation") {
            return {
              data: null,
              error: { message: "Internal DB Error: syntax error at or near xyz", code: "42601" },
            };
          }
          return { data: null, error: null };
        },
      };

      await expect(_processCheckPendingInvitation(mockDb)).rejects.toThrow(
        "We couldn't check your invitation right now. Please retry.",
      );
      expect(consoleSpy).toHaveBeenCalledWith("[checkPendingInvitation] RPC error:", "42601");
      consoleSpy.mockRestore();
    });

    it("returns hasInvite=true with role and institution when invite exists", async () => {
      const mockDb = {
        rpc: async () => ({
          data: {
            has_invite: true,
            role: "admin",
            institution_id: "dcc",
            email_confirmed: true,
            expires_at: "2026-10-13T00:00:00Z",
          },
          error: null,
        }),
      };

      const result = await _processCheckPendingInvitation(mockDb);
      expect(result.hasInvite).toBe(true);
      expect(result.role).toBe("admin");
      expect(result.institutionId).toBe("dcc");
      expect(result.emailConfirmed).toBe(true);
    });

    it("returns hasInvite=false when no invite exists", async () => {
      const mockDb = {
        rpc: async () => ({
          data: { has_invite: false },
          error: null,
        }),
      };

      const result = await _processCheckPendingInvitation(mockDb);
      expect(result.hasInvite).toBe(false);
      expect(result.role).toBeNull();
      expect(result.institutionId).toBeNull();
    });

    it("defaults to safe values when RPC returns null data", async () => {
      const mockDb = {
        rpc: async () => ({
          data: null,
          error: null,
        }),
      };

      const result = await _processCheckPendingInvitation(mockDb);
      expect(result.hasInvite).toBe(false);
      expect(result.role).toBeNull();
      expect(result.institutionId).toBeNull();
      expect(result.emailConfirmed).toBe(false);
    });
  });
});
