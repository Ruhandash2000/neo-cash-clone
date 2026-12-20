import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  encodeUserHandle,
  isDuplicateCredentialError,
  resolveRelyingParty,
} from "./webauthn-helpers";

/**
 * WebAuthn (passkey / fingerprint) server endpoints.
 *
 * The server never sees or stores a fingerprint image or biometric template.
 * It only stores the public key + credential id produced by the device's
 * authenticator, and verifies signatures with @simplewebauthn/server.
 */

const RP_NAME = "Neo Cashless";
const BIOMETRIC_UNAVAILABLE =
  "Biometric sign-in is temporarily unavailable. Please use your email and password.";

function getRelyingParty() {
  const request = getRequest();
  return resolveRelyingParty({
    requestUrl: request.url,
    hostHeader: request.headers.get("host"),
    forwardedHostHeader: request.headers.get("x-forwarded-host"),
    forwardedProtoHeader: request.headers.get("x-forwarded-proto"),
    originHeader: request.headers.get("origin"),
    publicAppUrl:
      typeof process !== "undefined" ? (process.env["PUBLIC_APP_URL"] ?? null) : null,
  });
}

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createPublicSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }
    if (
      isNewSupabaseApiKey(supabaseKey) &&
      headers.get("Authorization") === `Bearer ${supabaseKey}`
    ) {
      headers.delete("Authorization");
    }
    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

function getPublicSupabaseConfig() {
  const env = typeof process !== "undefined" ? process.env : {};
  const supabaseUrl = env["SUPABASE_URL"] ?? env["VITE_SUPABASE_URL"];
  const supabaseKey =
    env["SUPABASE_PUBLISHABLE_KEY"] ??
    env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
    env["SUPABASE_ANON_KEY"] ??
    env["VITE_SUPABASE_ANON_KEY"];
  return { supabaseUrl, supabaseKey };
}

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabaseAdmin as any;
}

async function storeChallenge(input: {
  challenge: string;
  purpose: "registration" | "authentication";
  userId?: string | null;
}) {
  const db = await admin();
  const { error } = await db.from("webauthn_challenges").insert({
    challenge: input.challenge,
    purpose: input.purpose,
    user_id: input.userId ?? null,
  });
  if (error) {
    console.error("Unable to persist WebAuthn challenge", error.code ?? error.message);
    throw new Error("Could not initialize biometric verification. Please try again.");
  }
}

async function consumeChallenge(
  challenge: string,
  purpose: "registration" | "authentication",
  expectedUserId?: string,
) {
  const db = await admin();
  const nowIso = new Date().toISOString();
  let query = db
    .from("webauthn_challenges")
    .update({ consumed: true })
    .eq("challenge", challenge)
    .eq("purpose", purpose)
    .eq("consumed", false)
    .gt("expires_at", nowIso);

  if (expectedUserId) {
    query = query.eq("user_id", expectedUserId);
  }

  const { data, error } = await query.select("id, user_id, expires_at").maybeSingle();
  if (error || !data) return null;
  return data as { id: string; user_id: string | null; expires_at: string };
}

/* ------------------------------ registration ----------------------------- */

export const getRegistrationOptions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input?: { attachment?: "platform" | "any" }) => ({
    attachment: input?.attachment === "any" ? ("any" as const) : ("platform" as const),
  }))
  .handler(async ({ context, data }) => {
    try {
      const { generateRegistrationOptions } = await import("@simplewebauthn/server");
      const { rpID } = getRelyingParty();
      const db = await admin();

      const { data: existing, error: existingErr } = await db
        .from("webauthn_credentials")
        .select("credential_id, transports")
        .eq("user_id", context.userId);
      if (existingErr) {
        console.error("Unable to load existing passkeys", existingErr.code ?? existingErr.message);
      }

      const email = (context.claims as { email?: string })?.email ?? "neo user";
      const excludeCredentials = (existing ?? [])
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .filter((credential: any) => typeof credential?.credential_id === "string" && credential.credential_id.length > 0)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((credential: any) => ({
          id: credential.credential_id as string,
          ...(Array.isArray(credential.transports) && credential.transports.length > 0
            ? { transports: credential.transports as never }
            : {}),
        }));

      const options = await generateRegistrationOptions({
        rpName: RP_NAME,
        rpID,
        userID: encodeUserHandle(context.userId),
        userName: email,
        userDisplayName: email,
        attestationType: "none",
        excludeCredentials,
        authenticatorSelection: {
          ...(data.attachment === "platform" ? { authenticatorAttachment: "platform" } : {}),
          residentKey: "required",
          requireResidentKey: true,
          userVerification: "preferred",
        },
      });

      await storeChallenge({
        challenge: options.challenge,
        purpose: "registration",
        userId: context.userId,
      });

      return { optionsJSON: JSON.stringify(options), error: null };
    } catch (error) {
      console.error("Unable to create biometric registration options", error);
      return { optionsJSON: null, error: BIOMETRIC_UNAVAILABLE };
    }
  });

export const verifyRegistration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { response: unknown; challenge: string }) => {
    if (!data || typeof data.challenge !== "string" || data.challenge.trim().length < 8) {
      throw new Error("Invalid registration challenge.");
    }
    if (!data.response || typeof data.response !== "object") {
      throw new Error("Invalid registration response.");
    }
    return { response: data.response, challenge: data.challenge.trim() };
  })
  .handler(async ({ data, context }) => {
    const { verifyRegistrationResponse } = await import("@simplewebauthn/server");
    const { rpID, origin } = getRelyingParty();

    const stored = await consumeChallenge(data.challenge, "registration", context.userId);
    if (!stored) {
      return { verified: false, error: "This enrollment request expired. Please try again." };
    }

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: data.response as never,
        expectedChallenge: data.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: false,
      });
    } catch (error) {
      console.error("WebAuthn registration verification failed", error);
      return {
        verified: false,
        error: "Could not verify your device for this site. Please try again.",
      };
    }

    if (!verification.verified || !verification.registrationInfo) {
      return { verified: false, error: "The device response could not be verified." };
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const db = await admin();
    const { error } = await db.from("webauthn_credentials").insert({
      user_id: context.userId,
      credential_id: credential.id,
      public_key: bytesToBase64Url(credential.publicKey),
      counter: credential.counter,
      transports: credential.transports ?? [],
      device_type: credentialDeviceType,
      backed_up: credentialBackedUp,
    });
    if (error) {
      if (isDuplicateCredentialError(error)) {
        return { verified: false, error: "This device passkey is already registered." };
      }
      console.error("Failed to save WebAuthn credential", error.code ?? error.message);
      return { verified: false, error: "Could not save this device passkey. Please retry." };
    }

    return { verified: true as const };
  });

/* ---------------------------- authentication ----------------------------- */

export const getAuthenticationOptions = createServerFn({ method: "POST" }).handler(async () => {
  try {
    const { generateAuthenticationOptions } = await import("@simplewebauthn/server");
    const { rpID } = getRelyingParty();

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "preferred",
    });

    await storeChallenge({ challenge: options.challenge, purpose: "authentication" });
    return { optionsJSON: JSON.stringify(options), error: null };
  } catch (error) {
    console.error("Unable to create biometric authentication options", error);
    return { optionsJSON: null, error: BIOMETRIC_UNAVAILABLE };
  }
});

export const verifyAuthentication = createServerFn({ method: "POST" })
  .validator((data: { response: unknown; challenge: string }) => {
    if (!data || typeof data.challenge !== "string" || data.challenge.trim().length < 8) {
      throw new Error("Invalid sign-in challenge.");
    }
    const resp = data.response as { id?: unknown };
    if (!resp || typeof resp !== "object" || typeof resp.id !== "string" || !resp.id.trim()) {
      throw new Error("Invalid authenticator response.");
    }
    return { response: data.response, challenge: data.challenge.trim() };
  })
  .handler(async ({ data }) => {
    const { verifyAuthenticationResponse } = await import("@simplewebauthn/server");
    const { rpID, origin } = getRelyingParty();

    const stored = await consumeChallenge(data.challenge, "authentication");
    if (!stored) {
      return { verified: false as const, error: "This sign-in request expired. Please try again." };
    }

    const assertion = data.response as { id: string };
    const db = await admin();
    const { data: credential, error: credErr } = await db
      .from("webauthn_credentials")
      .select("id, user_id, credential_id, public_key, counter, transports")
      .eq("credential_id", assertion.id)
      .maybeSingle();

    if (credErr) {
      console.error("WebAuthn credential lookup failed", credErr.code ?? credErr.message);
      return { verified: false as const, error: BIOMETRIC_UNAVAILABLE };
    }

    if (!credential) {
      return {
        verified: false as const,
        error:
          "This passkey is not registered with Neo on this site. Sign in with email or Google and register this device in Account & Profile.",
      };
    }

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: data.response as never,
        expectedChallenge: data.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: false,
        credential: {
          id: credential.credential_id,
          publicKey: base64UrlToBytes(credential.public_key),
          counter: Number(credential.counter ?? 0),
          transports: (Array.isArray(credential.transports) ? credential.transports : []) as never,
        },
      });
    } catch (error) {
      console.error("WebAuthn authentication verification failed", error);
      return {
        verified: false as const,
        error: "Could not verify your fingerprint on this site. Please try again.",
      };
    }

    if (!verification.verified) {
      return { verified: false as const, error: "Device verification failed." };
    }

    const newCounter = verification.authenticationInfo.newCounter;
    // Authenticators that report a counter must be strictly increasing; a
    // counter that stays at 0 means the authenticator does not implement it.
    if (Number(credential.counter) > 0 && newCounter <= Number(credential.counter)) {
      return { verified: false as const, error: "Possible cloned authenticator detected." };
    }

    await db
      .from("webauthn_credentials")
      .update({ counter: newCounter, last_used_at: new Date().toISOString() })
      .eq("id", credential.id);

    // Mint a real Supabase session for the verified account.
    const { data: userData, error: userErr } = await db.auth.admin.getUserById(credential.user_id);
    const email = userData?.user?.email;
    if (userErr || !email) {
      return { verified: false as const, error: "Account is missing an email address." };
    }

    const { data: link, error: linkError } = await db.auth.admin.generateLink({
      type: "magiclink",
      email,
    });
    if (linkError || !link?.properties?.hashed_token) {
      console.error("WebAuthn magiclink generation failed", linkError?.message);
      return { verified: false as const, error: "Could not start a session. Please try again." };
    }

    const { createClient } = await import("@supabase/supabase-js");
    const { supabaseUrl, supabaseKey } = getPublicSupabaseConfig();
    if (!supabaseUrl || !supabaseKey) {
      return {
        verified: false as const,
        error: "Server authentication configuration is incomplete.",
      };
    }
    const publicClient = createClient(supabaseUrl, supabaseKey, {
      global: { fetch: createPublicSupabaseFetch(supabaseKey) },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: session, error: otpError } = await publicClient.auth.verifyOtp({
      type: "magiclink",
      token_hash: link.properties.hashed_token,
    });
    if (otpError || !session?.session) {
      console.error("WebAuthn verifyOtp failed", otpError?.message);
      return { verified: false as const, error: "Could not start a session. Please try again." };
    }

    return {
      verified: true as const,
      accessToken: session.session.access_token,
      refreshToken: session.session.refresh_token,
    };
  });

export const listMyCredentials = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("webauthn_credentials")
      .select("id, created_at, last_used_at, device_type, backed_up, transports")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("Unable to list WebAuthn credentials", error.code ?? error.message);
      return [];
    }
    return data ?? [];
  });

export const deleteMyCredential = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id?: unknown }) => {
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (!id) throw new Error("Credential ID is required.");
    return { id };
  })
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("webauthn_credentials")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) {
      console.error("Unable to delete WebAuthn credential", error.code ?? error.message);
      return { ok: false as const, error: "Could not remove this device. Please try again." };
    }
    return { ok: true as const };
  });
