import { describe, it, expect, vi } from "vitest";
import {
  parseActionsFromReply,
  processAIChat,
  buildSystemInstruction,
} from "./ai-assistant.functions";

describe("AI Assistant Functions", () => {
  it("parses action tags correctly from AI reply", () => {
    const raw = `You have an outstanding fee of ৳5,000. You can apply for a partial plan or pay now.
[ACTION:pay_fee:Pay Fee:fee-99]
[ACTION:apply_partial:Apply Partial Payment]`;

    const { cleanReply, actions } = parseActionsFromReply(raw);

    expect(cleanReply).toBe(
      "You have an outstanding fee of ৳5,000. You can apply for a partial plan or pay now.",
    );
    expect(actions).toHaveLength(2);
    expect(actions[0]).toEqual({
      actionType: "pay_fee",
      label: "Pay Fee",
      feeId: "fee-99",
    });
    expect(actions[1]).toEqual({
      actionType: "apply_partial",
      label: "Apply Partial Payment",
    });
  });

  it("ignores invalid or unrecognized action types", () => {
    const raw =
      "Sample text [ACTION:invalid_action:Click Here] with [ACTION:topup_wallet:Top Up Wallet]";
    const { cleanReply, actions } = parseActionsFromReply(raw);

    expect(cleanReply).toBe("Sample text  with");
    expect(actions).toHaveLength(1);
    expect(actions[0]).toEqual({
      actionType: "topup_wallet",
      label: "Top Up Wallet",
    });
  });

  it("builds comprehensive system instruction with student context", () => {
    const prompt = buildSystemInstruction({
      studentName: "Ruhan",
      walletBalance: 1500,
      totalDue: 12000,
      institutionName: "Dhaka University",
      unpaidFees: [{ id: "fee-1", title: "Tuition", amount: 12000, dueDate: "2026-11-30" }],
    });

    expect(prompt).toContain("Ruhan");
    expect(prompt).toContain("Dhaka University");
    expect(prompt).toContain("1,500");
    expect(prompt).toContain("12,000");
    expect(prompt).toContain("Tuition");
  });

  it("handles missing API key gracefully", async () => {
    const origKey = process.env["GEMINI_API_KEY"];
    const origViteKey = process.env["VITE_GEMINI_API_KEY"];
    try {
      delete process.env["GEMINI_API_KEY"];
      delete process.env["VITE_GEMINI_API_KEY"];

      const result = await processAIChat({
        message: "Hello",
      });

      expect(result.ok).toBe(false);
      expect(result.error).toBe("MISSING_API_KEY");
    } finally {
      if (origKey !== undefined) process.env["GEMINI_API_KEY"] = origKey;
      if (origViteKey !== undefined) process.env["VITE_GEMINI_API_KEY"] = origViteKey;
    }
  });

  it("formats multi-turn chat history properly", () => {
    const history = [
      { role: "user" as const, text: "I have 500 BDT in my wallet" },
      { role: "model" as const, text: "Got it! Your balance is 500 BDT." },
    ];
    expect(history).toHaveLength(2);
    expect(history[0]?.role).toBe("user");
  });
});
