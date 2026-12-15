/**
 * Neo Cash AI — Phase 4: Neo AI Financial Assistant (Gemini Flash-Lite)
 *
 * Provides intelligent, high-speed, contextual financial assistance for students:
 *   • Powered by Google Gemini Flash-Lite (gemini-3.1-flash-lite) for minimal latency and highest rate limits
 *   • Ingests live student context (wallet balance, fee deadlines, payment history, institution)
 *   • Suggests interactive action buttons (pay fees, partial payment, top-up, receipts, admin escalation)
 *   • Multi-turn conversational memory
 */
"use server";

import { createServerFn } from "@tanstack/react-start";
import { GoogleGenerativeAI } from "@google/generative-ai";

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type ActionType =
  | "apply_partial"
  | "pay_fee"
  | "topup_wallet"
  | "view_receipts"
  | "view_fees"
  | "escalate_admin";

export interface AIActionBtn {
  label: string;
  actionType: ActionType;
  feeId?: string;
}

export interface UnpaidFeeSummary {
  id?: string;
  title: string;
  amount: number;
  dueDate: string;
  category?: string;
}

export interface RecentTxnSummary {
  title: string;
  amount: number;
  date: string;
  receiptNumber?: string;
}

export interface StudentAIContext {
  studentName?: string | undefined;
  studentId?: string | undefined;
  institutionName?: string | undefined;
  walletBalance?: number | undefined;
  totalDue?: number | undefined;
  unpaidFees?: UnpaidFeeSummary[] | undefined;
  recentTransactions?: RecentTxnSummary[] | undefined;
}

export interface ChatHistoryItem {
  role: "user" | "model";
  text: string;
}

export interface ChatWithAIInput {
  message: string;
  history?: ChatHistoryItem[] | undefined;
  context?: StudentAIContext | undefined;
}

export interface ChatWithAIResult {
  ok: boolean;
  reply: string;
  actions: AIActionBtn[];
  modelUsed: string;
  error?: string | undefined;
}

// ─── CONFIGURATION ───────────────────────────────────────────────────────────

const DEFAULT_MODEL = "gemini-3.1-flash-lite";
const FALLBACK_MODELS = ["gemini-flash-lite-latest", "gemini-3.8-flash"];

function getApiKey(): string | undefined {
  const envKey = process.env["GEMINI_API_KEY"] || process.env["VITE_GEMINI_API_KEY"];
  if (typeof envKey === "string" && envKey) return envKey;
  if (typeof import.meta !== "undefined" && import.meta.env) {
    const viteKey = (import.meta.env as Record<string, string | undefined>)["VITE_GEMINI_API_KEY"];
    if (typeof viteKey === "string" && viteKey) return viteKey;
  }
  return undefined;
}

function getPreferredModel(): string {
  const envModel = process.env["GEMINI_MODEL"];
  if (typeof envModel === "string" && envModel) return envModel;
  if (typeof import.meta !== "undefined" && import.meta.env) {
    const viteModel = (import.meta.env as Record<string, string | undefined>)["VITE_GEMINI_MODEL"];
    if (typeof viteModel === "string" && viteModel) return viteModel;
  }
  return DEFAULT_MODEL;
}

// ─── PROMPT & CONTEXT BUILDER ────────────────────────────────────────────────

export function buildSystemInstruction(ctx?: StudentAIContext): string {
  const studentName = ctx?.studentName || "Student";
  const institution = ctx?.institutionName || "Academic Institution";
  const walletBal = ctx?.walletBalance ?? 0;
  const totalDue = ctx?.totalDue ?? 0;

  const unpaidFeeText =
    ctx?.unpaidFees && ctx.unpaidFees.length > 0
      ? ctx.unpaidFees
          .map((f) => `- ${f.title}: ৳${f.amount.toLocaleString()} (Due: ${f.dueDate}${f.id ? `, ID: ${f.id}` : ""})`)
          .join("\n")
      : "None (all obligations paid).";

  const txnText =
    ctx?.recentTransactions && ctx.recentTransactions.length > 0
      ? ctx.recentTransactions
          .map((t) => `- ${t.title}: ৳${t.amount.toLocaleString()} on ${t.date} (${t.receiptNumber || "receipt generated"})`)
          .join("\n")
      : "No recent transactions.";

  return `You are "Neo AI", an empathetic, intelligent, and highly efficient financial copilot for academic institutions in Bangladesh.
You assist students with institutional fees, digital wallet balances, partial payments, payment receipts, and admin support.

STUDENT FINANCIAL PROFILE:
• Name: ${studentName}
• Institution: ${institution}
• Neo Wallet Balance: ৳${walletBal.toLocaleString()} BDT
• Total Outstanding Dues: ৳${totalDue.toLocaleString()} BDT

UNPAID FEES:
${unpaidFeeText}

RECENT TRANSACTIONS:
${txnText}

INSTITUTIONAL POLICIES:
1. Late Fee Penalty: 2% per week applied after the fee due date.
2. Partial Payment Hardship: Students unable to pay in full can apply for partial installments. Applications freeze late penalty calculations while pending, require Guardian National ID (NID) and digital signature, and are evaluated instantly by AI plan scoring (90%+ score recommended for auto-approval).
3. Wallet & Payment Gateways: Supports instant checkout via Neo Wallet, or SSLCommerz (bKash, Nagad, Rocket, Visa/Mastercard).
4. Receipts: Every completed payment generates a cryptographically signed, downloadable PDF receipt.
5. Admin Escalation: If a student has special financial hardship, disputes, or needs human assistance, they can contact the Financial Admin.

RESPONSE GUIDELINES:
• Keep answers concise (2 to 4 sentences or brief bullet points). Fast, friendly, and helpful.
• Ground your answers strictly in the student's actual figures above. Do not invent fictitious fees or balances.
• When a user query matches an action they can take, append interactive action tags at the very bottom of your response on their own lines:
  [ACTION:apply_partial:Apply Partial Payment]
  [ACTION:pay_fee:Pay Fee]
  [ACTION:topup_wallet:Top Up Wallet]
  [ACTION:view_receipts:View Receipts]
  [ACTION:view_fees:View Fees]
  [ACTION:escalate_admin:Contact Admin]
• If a specific fee is relevant to pay or partial payment, include its ID if known: [ACTION:pay_fee:Pay Fee:FEE_ID]
• Never include action tags in the middle of sentences; place them only at the end.`;
}

// ─── ACTION PARSER ───────────────────────────────────────────────────────────

export function parseActionsFromReply(rawText: string): {
  cleanReply: string;
  actions: AIActionBtn[];
} {
  const actionRegex = /\[ACTION:([a-z_]+):([^\]:]+)(?::([^\]]+))?\]/gi;
  const actions: AIActionBtn[] = [];
  const validActionTypes: ActionType[] = [
    "apply_partial",
    "pay_fee",
    "topup_wallet",
    "view_receipts",
    "view_fees",
    "escalate_admin",
  ];

  let match: RegExpExecArray | null;
  while ((match = actionRegex.exec(rawText)) !== null) {
    const rawType = match[1]?.toLowerCase() as ActionType;
    const label = match[2]?.trim();
    const feeId = match[3]?.trim();

    if (validActionTypes.includes(rawType) && label) {
      actions.push({
        actionType: rawType,
        label,
        ...(feeId ? { feeId } : {}),
      });
    }
  }

  // Clean out the [ACTION:...] markers from the visible text
  const cleanReply = rawText.replace(/\[ACTION:[^\]]+\]/gi, "").trim();

  return { cleanReply, actions };
}

// ─── CORE PROCESSING HANDLER ─────────────────────────────────────────────────

export async function processAIChat(data: ChatWithAIInput): Promise<ChatWithAIResult> {
  const apiKey = getApiKey();
  if (!apiKey) {
    return {
      ok: false,
      reply: "Gemini API key is not configured. Please set GEMINI_API_KEY in your environment.",
      actions: [],
      modelUsed: "none",
      error: "MISSING_API_KEY",
    };
  }

  const preferredModel = getPreferredModel();
  const modelsToTry = [preferredModel, ...FALLBACK_MODELS.filter((m) => m !== preferredModel)];
  const systemInstruction = buildSystemInstruction(data.context);

  const genAI = new GoogleGenerativeAI(apiKey);

  let lastError: Error | null = null;
  for (const modelName of modelsToTry) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        systemInstruction,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 600,
        },
      });

      // Format conversational history (filter out any empty turns)
      const formattedHistory = (data.history || [])
        .filter((h) => h.text && h.text.trim().length > 0)
        .slice(-8)
        .map((h) => ({
          role: h.role === "user" ? ("user" as const) : ("model" as const),
          parts: [{ text: h.text }],
        }));

      let responseText = "";

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (formattedHistory.length > 0) {
            const chat = model.startChat({ history: formattedHistory });
            const result = await chat.sendMessage(data.message);
            responseText = result.response.text();
          } else {
            const result = await model.generateContent(data.message);
            responseText = result.response.text();
          }
          break;
        } catch (callErr: unknown) {
          const errMsg = (callErr as Error)?.message || "";
          if (attempt === 0 && (errMsg.includes("503") || errMsg.includes("demand"))) {
            await new Promise((resolve) => setTimeout(resolve, 600));
            continue;
          }
          throw callErr;
        }
      }

      const { cleanReply, actions } = parseActionsFromReply(responseText);

      return {
        ok: true,
        reply: cleanReply,
        actions,
        modelUsed: modelName,
      };
    } catch (err: unknown) {
      lastError = err as Error;
      console.warn(`[Neo AI] Model ${modelName} failed:`, (err as Error).message);
      // Continue loop to try fallback models
    }
  }

  return {
    ok: false,
    reply: "I'm temporarily unable to reach the AI engine. You can still check your balance, fees, and receipts below.",
    actions: [
      { label: "📋 Check Fees", actionType: "view_fees" },
      { label: "💰 Wallet Balance", actionType: "topup_wallet" },
    ],
    modelUsed: preferredModel,
    error: lastError?.message || "ALL_MODELS_FAILED",
  };
}

// ─── SERVER FUNCTION ─────────────────────────────────────────────────────────

export const chatWithNeoAI = createServerFn({ method: "POST" })
  .validator((data: unknown): ChatWithAIInput => {
    const d = data as ChatWithAIInput;
    if (!d || typeof d.message !== "string" || !d.message.trim()) {
      throw new Error("message is required");
    }
    return {
      message: d.message.trim(),
      history: Array.isArray(d.history) ? d.history : [],
      context: d.context,
    };
  })
  .handler(async ({ data }): Promise<ChatWithAIResult> => {
    return processAIChat(data);
  });
