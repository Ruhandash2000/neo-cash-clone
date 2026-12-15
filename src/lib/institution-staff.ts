export type StaffInvitationRole = "admin" | "head" | "teacher";
export type StaffSlotRole = "admin" | "head";

export interface NormalizedStaffInvitation {
  email: string;
  fullName: string;
  role: StaffInvitationRole;
  institutionId: string;
}

export interface InstitutionStaffSlot {
  role: StaffSlotRole;
  status: "open" | "invited" | "assigned" | "conflict";
  email: string | null;
  userId: string | null;
  fullName: string | null;
  expiresAt: string | null;
}

export interface InstitutionStaffOverviewRow {
  id: string;
  name: string;
  type: string;
  location: string | null;
  isActive: boolean;
  admin: InstitutionStaffSlot;
  head: InstitutionStaffSlot;
}

export interface InstitutionRowInput {
  id: string;
  name: string;
  type: string;
  location: string | null;
  is_active: boolean;
}

export interface StaffProfileInput {
  id: string;
  institution_id: string;
  role: string;
  email: string | null;
  full_name: string | null;
}

export interface StaffInvitationInput {
  institution_id: string;
  email: string;
  role: string;
  status: string;
  expires_at: string;
  auth_user_id: string | null;
}

export function normalizeStaffInvitation(input: unknown): NormalizedStaffInvitation {
  if (typeof input !== "object" || input === null) {
    throw new Error("Invitation details are invalid.");
  }

  const data = input as Record<string, unknown>;
  const email = typeof data["email"] === "string" ? data["email"].trim().toLowerCase() : "";
  const fullName = typeof data["fullName"] === "string" ? data["fullName"].trim() : "";
  const role = data["role"];
  const institutionId =
    typeof data["institutionId"] === "string" ? data["institutionId"].trim() : "";

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid staff email address.");
  }
  if (fullName.length < 2 || fullName.length > 120) {
    throw new Error("Enter the staff member's full name.");
  }
  if (role !== "admin" && role !== "head" && role !== "teacher") {
    throw new Error("Choose a valid staff role.");
  }
  if (institutionId.length < 1 || institutionId.length > 128) {
    throw new Error("Choose a valid institution.");
  }

  return { email, fullName, role, institutionId };
}

function emptySlot(role: StaffSlotRole): InstitutionStaffSlot {
  return { role, status: "open", email: null, userId: null, fullName: null, expiresAt: null };
}

export function buildInstitutionStaffOverview(
  institutions: InstitutionRowInput[],
  profiles: StaffProfileInput[],
  invitations: StaffInvitationInput[],
  now = new Date(),
): InstitutionStaffOverviewRow[] {
  return institutions.map((institution) => {
    const getSlot = (role: StaffSlotRole): InstitutionStaffSlot => {
      const assigned = profiles.filter(
        (profile) => profile.institution_id === institution.id && profile.role === role,
      );
      if (assigned.length > 1) {
        return { ...emptySlot(role), status: "conflict" };
      }
      if (assigned.length === 1) {
        const profile = assigned[0]!;
        return {
          role,
          status: "assigned",
          email: profile.email,
          userId: profile.id,
          fullName: profile.full_name,
          expiresAt: null,
        };
      }

      const pending = invitations.filter(
        (invitation) =>
          invitation.institution_id === institution.id &&
          invitation.role === role &&
          invitation.status === "pending" &&
          new Date(invitation.expires_at).getTime() > now.getTime(),
      );
      if (pending.length > 1) {
        return { ...emptySlot(role), status: "conflict" };
      }
      if (pending.length === 1) {
        const invitation = pending[0]!;
        return {
          role,
          status: "invited",
          email: invitation.email,
          userId: invitation.auth_user_id,
          fullName: null,
          expiresAt: invitation.expires_at,
        };
      }
      return emptySlot(role);
    };

    return {
      id: institution.id,
      name: institution.name,
      type: institution.type,
      location: institution.location,
      isActive: institution.is_active,
      admin: getSlot("admin"),
      head: getSlot("head"),
    };
  });
}
