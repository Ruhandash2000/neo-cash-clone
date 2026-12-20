/**
 * WebAuthn Biometric Authentication Module
 * Manages device passkey registration (enrollment) and biometric sign-in (TouchID / FaceID / PIN).
 */

import {
  startRegistration,
  startAuthentication,
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
} from "@simplewebauthn/browser";

import { supabase } from "@/integrations/supabase/client";
import {
  getAuthenticationOptions,
  getRegistrationOptions,
  verifyAuthentication,
  verifyRegistration,
} from "./webauthn.functions";

/** Return type for WebAuthn biometric operations */
export type BiometricResult = { ok: true } | { ok: false; error: string; cancelled?: boolean };

export type BiometricSignInResult =
  | { ok: true; userId: string; email: string }
  | { ok: false; error: string; cancelled?: boolean };

export type BiometricSupport = {
  webauthn: boolean;
  platform: boolean;
};

/**
 * Inspects both general WebAuthn/passkey support and built-in platform sensor availability.
 */
export async function biometricsSupport(): Promise<BiometricSupport> {
  if (typeof window === "undefined" || !browserSupportsWebAuthn()) {
    return { webauthn: false, platform: false };
  }
  try {
    const platform = await platformAuthenticatorIsAvailable();
    return { webauthn: true, platform };
  } catch {
    return { webauthn: true, platform: false };
  }
}

/**
 * Checks whether WebAuthn biometric authentication is supported by the current browser and device hardware.
 */
export async function biometricsAvailable(): Promise<boolean> {
  const support = await biometricsSupport();
  return support.webauthn;
}

/** Formats WebAuthn exception errors into user-friendly status responses */
function describe(
  error: unknown,
  mode: "enroll" | "signin",
): { ok: false; error: string; cancelled?: boolean } {
  const err = error as { name?: string; message?: string };
  const host = typeof window !== "undefined" ? window.location.hostname : "this site";
  if (err?.name === "NotAllowedError" || err?.name === "AbortError") {
    return {
      ok: false,
      cancelled: true,
      error:
        mode === "signin"
          ? `Verification was cancelled, or no passkey is saved for ${host} yet. Sign in with email or Google and register this device in Account & Profile.`
          : "Device registration was cancelled or timed out. Make sure your fingerprint, Face ID, or Windows Hello PIN is enabled.",
    };
  }
  if (err?.name === "SecurityError") {
    return {
      ok: false,
      error: "Biometric authentication requires a secure HTTPS connection (or localhost).",
    };
  }
  if (err?.name === "InvalidStateError" && mode === "enroll") {
    return { ok: false, error: "This device passkey is already registered for your account." };
  }
  if (err?.name === "NotSupportedError" || err?.name === "ConstraintError") {
    return {
      ok: false,
      error:
        mode === "enroll"
          ? "No built-in fingerprint/PIN authenticator was found on this device. Try 'Use Passkey / Other Device' or set up Windows Hello / screen lock."
          : "This device does not support the requested passkey verification method.",
    };
  }
  return { ok: false, error: err?.message ?? "Your device could not complete the request." };
}

/**
 * Registers the user's device authenticator (passkey / fingerprint) for biometric login.
 */
export async function enrollBiometric(
  attachment: "platform" | "any" = "platform",
): Promise<BiometricResult> {
  if (typeof window === "undefined" || !browserSupportsWebAuthn()) {
    return { ok: false, error: "This browser does not support device authentication." };
  }
  try {
    const { optionsJSON, error: optionsError } = await getRegistrationOptions({
      data: { attachment },
    });
    if (!optionsJSON) {
      return {
        ok: false,
        error:
          optionsError ??
          "Biometric sign-in is temporarily unavailable. Please use your email and password.",
      };
    }
    const options = JSON.parse(optionsJSON) as Parameters<
      typeof startRegistration
    >[0]["optionsJSON"];
    const attestation = await startRegistration({ optionsJSON: options });
    const result = await verifyRegistration({
      data: { response: attestation, challenge: options.challenge },
    });
    return result.verified
      ? { ok: true }
      : { ok: false, error: result.error ?? "Enrollment failed." };
  } catch (error) {
    return describe(error, "enroll");
  }
}

/**
 * Authenticates the user using a registered biometric device (Fingerprint / FaceID / Hardware PIN).
 */
export async function signInWithBiometric(): Promise<BiometricSignInResult> {
  if (typeof window === "undefined" || !browserSupportsWebAuthn()) {
    return { ok: false, error: "This browser does not support device authentication." };
  }
  try {
    const { optionsJSON, error: optionsError } = await getAuthenticationOptions();
    if (!optionsJSON) {
      return {
        ok: false,
        error:
          optionsError ??
          "Biometric sign-in is temporarily unavailable. Please use your email and password.",
      };
    }
    const options = JSON.parse(optionsJSON) as Parameters<
      typeof startAuthentication
    >[0]["optionsJSON"];
    const assertion = await startAuthentication({ optionsJSON: options });
    const result = await verifyAuthentication({
      data: { response: assertion, challenge: options.challenge },
    });
    if (!result.verified) return { ok: false, error: result.error ?? "Verification failed." };

    // Establish Supabase auth session using returned tokens
    const { data, error } = await supabase.auth.setSession({
      access_token: result.accessToken,
      refresh_token: result.refreshToken,
    });
    if (error || !data?.user) {
      return { ok: false, error: error?.message ?? "Could not finalize sign-in session." };
    }
    return {
      ok: true,
      userId: data.user.id,
      email: data.user.email ?? "",
    };
  } catch (error) {
    return describe(error, "signin");
  }
}
