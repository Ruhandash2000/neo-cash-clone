// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function validateDocumentUpload(d: any) {
  if (!d.base64Data || typeof d.base64Data !== "string") throw new Error("File data is required");
  if (!d.mimeType || !["image/jpeg", "image/png", "application/pdf"].includes(d.mimeType)) {
    throw new Error("Invalid or unsupported file type");
  }
  if (
    !["id_card", "application_form", "student_identity", "guardian_id_card"].includes(d.docType)
  ) {
    throw new Error("Invalid document type");
  }
  if (
    d.docType === "student_identity" &&
    !["nid", "birth_registration"].includes(d.identityDocKind)
  ) {
    throw new Error("Select a valid student identity document type");
  }

  let base64String = d.base64Data;
  if (base64String.includes(",")) {
    const [prefix, data] = base64String.split(",");
    const declaredMimeMatch = prefix.match(/^data:([^;]+);base64$/);
    if (!declaredMimeMatch || declaredMimeMatch[1] !== d.mimeType) {
      throw new Error("Declared MIME type in data URI does not match requested MIME type");
    }
    base64String = data;
  }

  // Reject malformed base64 (must only contain base64 characters and padding)
  // Length must be a multiple of 4
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64String) || base64String.length % 4 !== 0) {
    throw new Error("Invalid base64 encoding");
  }

  // Decode once
  const buffer = Buffer.from(base64String, "base64");
  const actualByteSize = buffer.length;

  if (actualByteSize === 0 || actualByteSize > 5 * 1024 * 1024) {
    throw new Error("File size exceeds 5MB limit or is empty");
  }

  // Check magic bytes from the decoded buffer
  let validMagic = false;
  if (d.mimeType === "application/pdf" && buffer.subarray(0, 5).toString("latin1") === "%PDF-")
    validMagic = true;
  if (d.mimeType === "image/png" && buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a")
    validMagic = true;
  if (d.mimeType === "image/jpeg" && buffer.subarray(0, 3).toString("hex") === "ffd8ff")
    validMagic = true;

  if (!validMagic) {
    throw new Error("File content does not match the claimed MIME type");
  }

  return { ...d, buffer };
}

export function validateRosterMatch(
  authEmail: string | undefined | null,
  rosterRow: { is_claimed: boolean; email: string } | null,
) {
  if (!authEmail) {
    return { ok: false, reason: "Your account does not have a verified email." };
  }
  if (!rosterRow) {
    return {
      ok: false,
      reason:
        "Your student ID was not found in the roster for this institution. Ask your administrator to upload the student list, or contact support.",
    };
  }
  if (rosterRow.is_claimed) {
    return { ok: false, reason: "This student ID has already been claimed by another account." };
  }

  const rosterEmail = rosterRow.email?.toLowerCase();
  if (!rosterEmail || rosterEmail !== authEmail) {
    return { ok: true, method: "admin_manual", status: "pending" };
  }

  return { ok: true, method: "roster_match" };
}

/**
 * Ensures that insecure admission routes unconditionally return the proper disabled response.
 */
export function validateDisabledAdmissionRoute(routeName: "email_domain" | "oauth_sso"): {
  ok: false;
  reason: string;
} {
  if (routeName === "email_domain") {
    return {
      ok: false,
      reason:
        "Email domain verification has been disabled for security reasons. Please use Roster Lookup or Manual ID Upload.",
    };
  }

  return {
    ok: false,
    reason:
      "OAuth SSO auto-verification has been disabled. Please select your institution and use Roster Lookup.",
  };
}

/**
 * Pure helper for Phase 15 SQL deterministic roster conflict reconciliation.
 */
export function reconcileRosterConflict(
  existingRoster: { is_claimed: boolean; claimed_by: string | null },
  legacyRoster: { is_linked: boolean },
  profileMatchCount: number,
  matchingProfileId?: string | null,
) {
  let v_claimed_by: string | null = null;

  if (legacyRoster.is_linked) {
    if (profileMatchCount > 1) {
      throw new Error("Multiple distinct users found for linked roster row.");
    } else if (profileMatchCount === 1) {
      v_claimed_by = matchingProfileId || null;
    } else {
      v_claimed_by = null; // 0 matches: do not invent an owner
    }
  }

  // Conflict handling
  if (
    existingRoster.is_claimed &&
    legacyRoster.is_linked &&
    v_claimed_by !== null &&
    existingRoster.claimed_by !== null &&
    existingRoster.claimed_by !== v_claimed_by
  ) {
    throw new Error("Contradictory claims for student");
  }

  return {
    is_claimed: existingRoster.is_claimed || legacyRoster.is_linked,
    claimed_by: existingRoster.claimed_by ?? v_claimed_by,
  };
}
