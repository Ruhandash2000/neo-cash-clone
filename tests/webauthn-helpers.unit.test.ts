import { describe, expect, it } from "vitest";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  encodeUserHandle,
  isDuplicateCredentialError,
  resolveRelyingParty,
} from "../src/lib/webauthn-helpers";

describe("webauthn-helpers", () => {
  it("round-trips bytes through base64url without Buffer", () => {
    const sample = new Uint8Array([0, 1, 2, 62, 63, 250, 251, 254, 255]);
    const encoded = bytesToBase64Url(sample);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(Array.from(base64UrlToBytes(encoded))).toEqual(Array.from(sample));
  });

  it("encodes user handles within WebAuthn 64-byte limit", () => {
    const handle = encodeUserHandle("3af47cc6-06a1-436f-8bd8-1cbcda4f5427");
    expect(handle.byteLength).toBe(36);
    const longHandle = encodeUserHandle("x".repeat(120));
    expect(longHandle.byteLength).toBe(64);
  });

  it("resolves localhost origin and rpID accurately", () => {
    expect(
      resolveRelyingParty({
        requestUrl: "http://127.0.0.1:3000/_serverFn/abc",
        hostHeader: "localhost:3000",
        originHeader: "http://localhost:3000",
      }),
    ).toEqual({
      rpID: "localhost",
      origin: "http://localhost:3000",
    });
  });

  it("resolves Cloudflare Workers HTTPS behind proxy and handles comma-separated forwarded host", () => {
    expect(
      resolveRelyingParty({
        requestUrl: "http://neo-cash-clone.sp2khb.workers.dev/_serverFn/xyz",
        forwardedHostHeader: "neo-cash-clone.sp2khb.workers.dev, edge.internal",
        forwardedProtoHeader: "https, http",
        originHeader: "https://neo-cash-clone.sp2khb.workers.dev",
        publicAppUrl: "https://neo-cash-clone.sp2khb.workers.dev",
      }),
    ).toEqual({
      rpID: "neo-cash-clone.sp2khb.workers.dev",
      origin: "https://neo-cash-clone.sp2khb.workers.dev",
    });
  });

  it("ignores spoofed third-party Origin headers", () => {
    expect(
      resolveRelyingParty({
        requestUrl: "https://neo-cash-clone.sp2khb.workers.dev/_serverFn/xyz",
        hostHeader: "neo-cash-clone.sp2khb.workers.dev",
        originHeader: "https://evil.example.com",
      }),
    ).toEqual({
      rpID: "neo-cash-clone.sp2khb.workers.dev",
      origin: "https://neo-cash-clone.sp2khb.workers.dev",
    });
  });

  it("detects duplicate credential Postgres errors accurately", () => {
    expect(isDuplicateCredentialError({ code: "23505" })).toBe(true);
    expect(isDuplicateCredentialError({ message: "duplicate key value violates unique constraint" })).toBe(true);
    expect(isDuplicateCredentialError({ code: "42P01", message: "relation missing" })).toBe(false);
    expect(isDuplicateCredentialError(null)).toBe(false);
  });
});
