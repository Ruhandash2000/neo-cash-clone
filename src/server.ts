import "reflect-metadata";
import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (request.method === "POST" && url.pathname.startsWith("/api/payment/")) {
        const formData = await request.formData();
        const body: Record<string, string> = {};
        formData.forEach((value, key) => {
          body[key] = value.toString();
        });

        if (url.pathname === "/api/payment/ipn") {
          const { handleIPNValidation } = await import("./lib/sslcommerz-ipn.server");
          const result = await handleIPNValidation(body);
          if (result.settled) {
            return new Response("OK", { status: 200 });
          } else {
            return new Response(result.error ?? "IPN Error", { status: 400 });
          }
        }

        if (url.pathname === "/api/payment/success") {
          const { handleIPNValidation } = await import("./lib/sslcommerz-ipn.server");
          await handleIPNValidation(body).catch((err) => {
            console.error("[Payment Success] Settlement error:", err);
          });
          const tranId = body["tran_id"] ?? "";
          const purpose =
            body["value_c"] || (tranId.startsWith("WLT") ? "wallet_topup" : "fee_payment");
          const amount = body["currency_amount"] || body["amount"] || "";
          const feeId = body["value_d"] ?? "";

          const redirectParams = new URLSearchParams({
            payment: "success",
            tran_id: tranId,
            purpose,
          });
          if (amount) redirectParams.set("amount", amount);
          if (feeId) redirectParams.set("fee_id", feeId);

          return Response.redirect(`${url.origin}/dashboard?${redirectParams.toString()}`, 303);
        }

        if (url.pathname === "/api/payment/fail") {
          const { supabaseAdmin } = await import("./integrations/supabase/client.server");
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const db = supabaseAdmin as any;
          const tranId = body["tran_id"] ?? "";
          if (tranId) {
            await db
              .from("sslcommerz_sessions")
              .update({
                status: "failed",
                ipn_raw: body,
                ipn_received_at: new Date().toISOString(),
              })
              .eq("tran_id", tranId)
              .catch(() => null);
          }
          return Response.redirect(`${url.origin}/dashboard?payment=failed&tran_id=${tranId}`, 303);
        }

        if (url.pathname === "/api/payment/cancel") {
          const { supabaseAdmin } = await import("./integrations/supabase/client.server");
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const db = supabaseAdmin as any;
          const tranId = body["tran_id"] ?? "";
          if (tranId) {
            await db
              .from("sslcommerz_sessions")
              .update({
                status: "cancelled",
                ipn_raw: body,
                ipn_received_at: new Date().toISOString(),
              })
              .eq("tran_id", tranId)
              .catch(() => null);
          }
          return Response.redirect(
            `${url.origin}/dashboard?payment=cancelled&tran_id=${tranId}`,
            303,
          );
        }
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
