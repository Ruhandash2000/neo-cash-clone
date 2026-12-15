import { describe, expect, it } from "vitest";
import {
  buildInstitutionStaffOverview,
  normalizeStaffInvitation,
  type InstitutionRowInput,
  type StaffInvitationInput,
  type StaffProfileInput,
} from "../src/lib/institution-staff";

describe("institution staff slots", () => {
  it("normalizes a real invitation email and name", () => {
    expect(
      normalizeStaffInvitation({
        email: "  Admin@Example.edu.bd ",
        fullName: "  Amina Rahman  ",
        role: "admin",
        institutionId: "dcc",
      }),
    ).toEqual({
      email: "admin@example.edu.bd",
      fullName: "Amina Rahman",
      role: "admin",
      institutionId: "dcc",
    });
  });

  it.each([
    [{ email: "bad", fullName: "Amina", role: "admin", institutionId: "dcc" }],
    [{ email: "a@example.edu", fullName: "Amina", role: "provisioner", institutionId: "dcc" }],
    [{ email: "a@example.edu", fullName: "A", role: "head", institutionId: "dcc" }],
    [{ email: "a@example.edu", fullName: "Amina", role: "head", institutionId: "" }],
  ])("rejects malformed or privileged invitation input: %j", (input) => {
    expect(() => normalizeStaffInvitation(input)).toThrow();
  });

  it("shows real Admin and Head accounts and pending invites per institution", () => {
    const institutions: InstitutionRowInput[] = [
      {
        id: "dcc",
        name: "Dhaka City College",
        type: "College",
        location: "Dhaka",
        is_active: false,
      },
    ];
    const profiles: StaffProfileInput[] = [
      {
        id: "admin-user",
        institution_id: "dcc",
        role: "admin",
        email: "admin@dcc.edu.bd",
        full_name: "College Admin",
      },
    ];
    const invitations: StaffInvitationInput[] = [
      {
        institution_id: "dcc",
        email: "head@dcc.edu.bd",
        role: "head",
        status: "pending",
        expires_at: "2026-11-10T00:00:00.000Z",
        auth_user_id: "head-auth-user",
      },
    ];

    expect(
      buildInstitutionStaffOverview(
        institutions,
        profiles,
        invitations,
        new Date("2026-11-03T00:00:00.000Z"),
      ),
    ).toEqual([
      {
        id: "dcc",
        name: "Dhaka City College",
        type: "College",
        location: "Dhaka",
        isActive: false,
        admin: {
          role: "admin",
          status: "assigned",
          email: "admin@dcc.edu.bd",
          userId: "admin-user",
          fullName: "College Admin",
          expiresAt: null,
        },
        head: {
          role: "head",
          status: "invited",
          email: "head@dcc.edu.bd",
          userId: "head-auth-user",
          fullName: null,
          expiresAt: "2026-11-10T00:00:00.000Z",
        },
      },
    ]);
  });

  it("ignores expired invitations and returns open slots", () => {
    const invitation: StaffInvitationInput = {
      institution_id: "dcc",
      email: "head@dcc.edu.bd",
      role: "head",
      status: "pending",
      expires_at: "2026-10-01T00:00:00.000Z",
      auth_user_id: null,
    };

    const [row] = buildInstitutionStaffOverview(
      [{ id: "dcc", name: "DCC", type: "College", location: null, is_active: false }],
      [],
      [invitation],
      new Date("2026-11-03T00:00:00.000Z"),
    );
    expect(row?.admin.status).toBe("open");
    expect(row?.head.status).toBe("open");
  });

  it("surfaces duplicate assigned accounts as a conflict", () => {
    const profiles: StaffProfileInput[] = ["one", "two"].map((id) => ({
      id,
      institution_id: "dcc",
      role: "admin",
      email: `${id}@dcc.edu.bd`,
      full_name: id,
    }));
    const [row] = buildInstitutionStaffOverview(
      [{ id: "dcc", name: "DCC", type: "College", location: null, is_active: true }],
      profiles,
      [],
    );
    expect(row?.admin.status).toBe("conflict");
  });
});
