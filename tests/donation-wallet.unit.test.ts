import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRpc } = vi.hoisted(() => ({ mockRpc: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mockRpc },
}));

import { donationMutations } from "@/lib/db";

describe("donationMutations.donate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls donate_to_welfare RPC and returns points, receipt, and new_available_balance", async () => {
    mockRpc.mockResolvedValue({
      data: {
        points_awarded: 5,
        receipt: "RC-D-20261219-abcdef",
        transaction_id: "txn-don-1",
        new_available_balance: 4500,
      },
      error: null,
    });

    const result = await donationMutations.donate(500, "For peers");

    expect(mockRpc).toHaveBeenCalledWith("donate_to_welfare", {
      p_amount: 500,
      p_message: "For peers",
    });
    expect(result).toEqual({
      points_awarded: 5,
      receipt: "RC-D-20261219-abcdef",
      transaction_id: "txn-don-1",
      new_available_balance: 4500,
    });
  });

  it("throws when the RPC reports insufficient wallet balance", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: new Error("Insufficient wallet balance. Please top up your wallet first."),
    });

    await expect(donationMutations.donate(500)).rejects.toThrow(
      "Insufficient wallet balance. Please top up your wallet first.",
    );
  });
});
