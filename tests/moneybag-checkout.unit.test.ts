import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mockFrom },
}));

import { createMoneybagCheckout } from "@/lib/moneybag-checkout.server";

describe("Moneybag checkout callbacks", () => {
  const previousApiKey = process.env["MONEYBAG_API_KEY"];
  const previousPublicAppUrl = process.env["PUBLIC_APP_URL"];
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env["MONEYBAG_API_KEY"] = "test-moneybag-key";
    process.env["PUBLIC_APP_URL"] = "https://neo-cash-clone.sp2khb.workers.dev";

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  full_name: "Test Student",
                  email: "student@example.test",
                  phone: "+8801700000000",
                  institution_id: "institution-1",
                },
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "sslcommerz_sessions") {
        return {
          insert: async () => ({ error: null }),
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: async () => ({ data: [{ tran_id: "saved" }], error: null }),
              }),
            }),
          }),
        };
      }

      throw new Error(`Unexpected table ${table}`);
    });

    mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          checkout_url: "https://checkout.moneybag.com.bd/session/test",
          session_id: "ps_test_session",
        },
      }),
    });
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousApiKey === undefined) delete process.env["MONEYBAG_API_KEY"];
    else process.env["MONEYBAG_API_KEY"] = previousApiKey;
    if (previousPublicAppUrl === undefined) delete process.env["PUBLIC_APP_URL"];
    else process.env["PUBLIC_APP_URL"] = previousPublicAppUrl;
  });

  it("keeps browser returns local while sending server callbacks to the public app", async () => {
    const result = await createMoneybagCheckout("user-1", {
      purpose: "wallet_topup",
      amount: 500,
      institutionId: "institution-1",
      returnOrigin: "http://localhost:3000",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const request = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body)) as {
      success_url: string;
      ipn_url: string;
    };
    const successUrl = new URL(request.success_url);
    const ipnUrl = new URL(request.ipn_url);

    expect(successUrl.pathname).toBe("/api/payment/success");
    expect(successUrl.origin).toBe("http://localhost:3000");
    expect(ipnUrl.pathname).toBe("/api/payment/ipn");
    expect(ipnUrl.origin).toBe("https://neo-cash-clone.sp2khb.workers.dev");
    expect(ipnUrl.searchParams.get("tran_id")).toBe(result.tranId);
  });
});
