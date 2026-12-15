import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleIPNValidation } from "../src/lib/sslcommerz-ipn.server";

// Mock the Supabase client
vi.mock("@/integrations/supabase/client.server", () => {
  const mockDb = {
    from: vi.fn(),
    rpc: vi.fn(),
  };
  return { supabaseAdmin: mockDb };
});

describe("Phase 7: SSLCommerz IPN Unit Tests (Mocked DB)", () => {
  let mockFetch: ReturnType<typeof vi.fn>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let supabaseAdmin: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockFetch = vi.fn();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    global.fetch = mockFetch as any;

    // get access to the mocked db to setup return values
    const mod = await import("@/integrations/supabase/client.server");
    supabaseAdmin = mod.supabaseAdmin;
  });

  it("should reject missing val_id or tran_id", async () => {
    const res = await handleIPNValidation({ status: "VALID" });
    expect(res.settled).toBe(false);
    expect(res.error).toBe("Missing val_id or tran_id in IPN");
  });

  it("should reject mismatched amounts from gateway", async () => {
    const tranId = "TXN_IPN_MISMATCH_AMT";

    // Mock the session fetch
    const mockUpdate = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({}) });
    const mockSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: {
            tran_id: tranId,
            user_id: "user-1",
            institution_id: "inst-1",
            purpose: "wallet_topup",
            amount: 500, // Session amount
            status: "pending",
          },
        }),
      }),
    });

    supabaseAdmin.from.mockImplementation((table: string) => {
      if (table === "sslcommerz_sessions") {
        return { update: mockUpdate, select: mockSelect };
      }
      return {};
    });

    // Mock gateway returning 400 instead of 500
    mockFetch.mockResolvedValueOnce({
      json: async () => ({
        status: "VALID",
        currency_amount: "400.00",
        card_type: "VISA",
        tran_id: tranId,
      }),
    });

    const res = await handleIPNValidation({ val_id: "VAL_1", tran_id: tranId, status: "VALID" });
    expect(res.settled).toBe(false);
    expect(res.error).toContain("Gateway amount does not match session amount");

    // Check that DB update was called to fail the session
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });

  it("should reject transaction ID mismatch from gateway", async () => {
    const tranId = "TXN_IPN_TRAN";

    // Mock the session fetch
    const mockUpdate = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({}) });
    const mockSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: {
            tran_id: tranId,
            user_id: "user-1",
            institution_id: "inst-1",
            purpose: "wallet_topup",
            amount: 500,
            status: "pending",
          },
        }),
      }),
    });

    supabaseAdmin.from.mockImplementation((table: string) => {
      if (table === "sslcommerz_sessions") {
        return { update: mockUpdate, select: mockSelect };
      }
      return {};
    });

    mockFetch.mockResolvedValueOnce({
      json: async () => ({
        status: "VALID",
        currency_amount: "500.00",
        card_type: "VISA",
        tran_id: "DIFFERENT_TRAN_ID", // Mismatch
      }),
    });

    const res = await handleIPNValidation({ val_id: "VAL_1", tran_id: tranId, status: "VALID" });
    expect(res.settled).toBe(false);
    expect(res.error).toContain("Transaction ID mismatch from gateway");

    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });

  it("should fail validation if settlement RPC fails", async () => {
    const tranId = "TXN_IPN_RPC_FAIL";

    const mockUpdate = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({}) });
    const mockSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: {
            tran_id: tranId,
            user_id: "user-1",
            institution_id: "inst-1",
            purpose: "wallet_topup",
            amount: 500,
            status: "pending",
          },
        }),
      }),
    });

    supabaseAdmin.from.mockImplementation((table: string) => {
      if (table === "sslcommerz_sessions") {
        return { update: mockUpdate, select: mockSelect };
      }
      return {};
    });

    // Mock RPC returning an error
    supabaseAdmin.rpc.mockResolvedValueOnce({ data: null, error: new Error("DB Lock Failed") });

    mockFetch.mockResolvedValueOnce({
      json: async () => ({
        status: "VALID",
        currency_amount: "500.00",
        card_type: "VISA",
        tran_id: tranId,
      }),
    });

    const res = await handleIPNValidation({ val_id: "VAL_1", tran_id: tranId, status: "VALID" });
    expect(res.settled).toBe(false);
    expect(res.error).toContain("Failed to settle payment");

    // Make sure we didn't update to "validated"
    expect(mockUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ status: "validated" }));
  });

  it("should successfully ignore duplicate IPN calls (idempotent at session layer)", async () => {
    const tranId = "TXN_IPN_DUP";

    const mockSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: {
            tran_id: tranId,
            status: "validated", // Already validated
          },
        }),
      }),
    });

    supabaseAdmin.from.mockImplementation((table: string) => {
      if (table === "sslcommerz_sessions") {
        return { select: mockSelect };
      }
      return {};
    });

    mockFetch.mockResolvedValueOnce({
      json: async () => ({
        status: "VALID",
        currency_amount: "500.00",
        card_type: "VISA",
        tran_id: tranId,
      }),
    });

    const res = await handleIPNValidation({ val_id: "VAL_DUP", tran_id: tranId, status: "VALID" });
    expect(res.settled).toBe(true);

    // Verify RPC was NEVER called
    expect(supabaseAdmin.rpc).not.toHaveBeenCalled();
  });

  it("should correctly settle wallet top-up on valid IPN and create a notification", async () => {
    const tranId = "TXN_IPN_OK";

    const mockUpdate = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({}) });
    const mockInsert = vi.fn().mockResolvedValue({});
    const mockSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: {
            tran_id: tranId,
            user_id: "user-1",
            institution_id: "inst-1",
            purpose: "wallet_topup",
            amount: 500,
            status: "pending",
          },
        }),
      }),
    });

    supabaseAdmin.from.mockImplementation((table: string) => {
      if (table === "sslcommerz_sessions") {
        return { update: mockUpdate, select: mockSelect };
      }
      if (table === "notifications") {
        return { insert: mockInsert };
      }
      return {};
    });

    // Mock successful RPC settlement
    supabaseAdmin.rpc.mockResolvedValueOnce({ data: "TXN_123", error: null });

    mockFetch.mockResolvedValueOnce({
      json: async () => ({
        status: "VALID",
        currency_amount: "500.00",
        currency_type: "BDT",
        card_type: "VISA",
        tran_id: tranId,
      }),
    });

    const res = await handleIPNValidation({ val_id: "VAL_OK", tran_id: tranId, status: "VALID" });
    expect(res.settled).toBe(true);

    // Verify session updated to validated
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "validated", transaction_id: "TXN_123" }),
    );

    // Verify notification was sent correctly
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        title: "Wallet Top-up Confirmed",
        entity_type: "transaction",
        entity_id: "TXN_123",
      }),
    );
  });

  it("should fail validation if notification insertion fails", async () => {
    const tranId = "TXN_IPN_NOTIF_FAIL";

    const mockUpdate = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({}) });
    const mockInsert = vi.fn().mockResolvedValue({ error: new Error("Notification DB Error") });
    const mockSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: {
            tran_id: tranId,
            user_id: "user-1",
            institution_id: "inst-1",
            purpose: "wallet_topup",
            amount: 500,
            status: "pending",
          },
        }),
      }),
    });

    supabaseAdmin.from.mockImplementation((table: string) => {
      if (table === "sslcommerz_sessions") {
        return { update: mockUpdate, select: mockSelect };
      }
      if (table === "notifications") {
        return { insert: mockInsert };
      }
      return {};
    });

    // Mock successful RPC settlement
    supabaseAdmin.rpc.mockResolvedValueOnce({ data: "TXN_123", error: null });

    mockFetch.mockResolvedValueOnce({
      json: async () => ({
        status: "VALID",
        currency_amount: "500.00",
        currency_type: "BDT",
        card_type: "VISA",
        tran_id: tranId,
      }),
    });

    const res = await handleIPNValidation({
      val_id: "VAL_NOTIF",
      tran_id: tranId,
      status: "VALID",
    });

    expect(res.settled).toBe(false);
    expect(res.error).toContain("Failed to create settlement notification");

    // Important: Verify the session was NOT marked as validated
    expect(mockUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ status: "validated" }));
  });

  it("should reject currency mismatch from gateway", async () => {
    const tranId = "TXN_IPN_CURR";

    const mockUpdate = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({}) });
    const mockSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: {
            tran_id: tranId,
            user_id: "user-1",
            institution_id: "inst-1",
            purpose: "wallet_topup",
            amount: 500,
            status: "pending",
          },
        }),
      }),
    });

    supabaseAdmin.from.mockImplementation((table: string) => {
      if (table === "sslcommerz_sessions") {
        return { update: mockUpdate, select: mockSelect };
      }
      return {};
    });

    mockFetch.mockResolvedValueOnce({
      json: async () => ({
        status: "VALID",
        currency_amount: "500.00",
        currency_type: "USD", // Mismatch
        card_type: "VISA",
        tran_id: tranId,
      }),
    });

    const res = await handleIPNValidation({ val_id: "VAL_CURR", tran_id: tranId, status: "VALID" });
    expect(res.settled).toBe(false);
    expect(res.error).toContain("Currency mismatch from gateway");

    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });
});
