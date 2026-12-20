/**
 * Pure Web-Standard helpers for WebAuthn (passkey / fingerprint) server & test code.
 * Uses only TextEncoder / btoa / atob / URL so behavior is identical in Node and Cloudflare Workers.
 */

export interface RelyingPartyInput {
  requestUrl: string;
  hostHeader?: string | null;
  forwardedHostHeader?: string | null;
  forwardedProtoHeader?: string | null;
  originHeader?: string | null;
  publicAppUrl?: string | null;
}

export interface RelyingParty {
  rpID: string;
  origin: string;
}

function firstHeaderValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const first = value.split(",")[0]?.trim();
  return first ? first : null;
}

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "[::1]";
}

/**
 * Encodes raw bytes to unpadded base64url string without Node Buffer.
 */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Decodes a base64url string into an ArrayBuffer-backed Uint8Array without Node Buffer.
 */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + padding);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes a user UUID/ID into a WebAuthn user handle byte array (<= 64 bytes).
 */
export function encodeUserHandle(userId: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(userId);
  const sliced = encoded.slice(0, 64);
  const buffer = new ArrayBuffer(sliced.byteLength);
  const out = new Uint8Array(buffer);
  out.set(sliced);
  return out;
}

/**
 * Safely derives WebAuthn rpID and expected origin from request headers while
 * rejecting spoofed third-party Origin headers.
 */
export function resolveRelyingParty(input: RelyingPartyInput): RelyingParty {
  const reqUrl = new URL(input.requestUrl);
  const forwardedHost = firstHeaderValue(input.forwardedHostHeader);
  const rawHost = forwardedHost ?? firstHeaderValue(input.hostHeader) ?? reqUrl.host;
  const forwardedProto = firstHeaderValue(input.forwardedProtoHeader)?.replace(/:$/, "");
  const fallbackProto = (forwardedProto || reqUrl.protocol.replace(/:$/, "") || "https").toLowerCase();

  const fallbackUrl = new URL(`${fallbackProto}://${rawHost}`);
  const allowedHostnames = new Set<string>([
    fallbackUrl.hostname.toLowerCase(),
    reqUrl.hostname.toLowerCase(),
  ]);

  if (input.publicAppUrl) {
    try {
      allowedHostnames.add(new URL(input.publicAppUrl).hostname.toLowerCase());
    } catch {
      // Ignore malformed env URL
    }
  }

  const originHeader = firstHeaderValue(input.originHeader);
  if (originHeader) {
    try {
      const originUrl = new URL(originHeader);
      const originProto = originUrl.protocol.toLowerCase();
      const originHost = originUrl.hostname.toLowerCase();
      const validScheme =
        originProto === "https:" || (originProto === "http:" && isLoopbackHost(originHost));
      const sameAllowedHost = allowedHostnames.has(originHost);
      const bothLoopback =
        isLoopbackHost(originHost) && isLoopbackHost(fallbackUrl.hostname.toLowerCase());

      if (validScheme && (sameAllowedHost || bothLoopback)) {
        return {
          rpID: originUrl.hostname,
          origin: originUrl.origin,
        };
      }
    } catch {
      // Fall back to server-derived host/proto below
    }
  }

  return {
    rpID: fallbackUrl.hostname,
    origin: fallbackUrl.origin,
  };
}

/**
 * Distinguishes unique-constraint duplicate passkey errors from generic DB failures.
 */
export function isDuplicateCredentialError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.code === "23505") return true;
  return (error.message ?? "").toLowerCase().includes("duplicate key");
}
