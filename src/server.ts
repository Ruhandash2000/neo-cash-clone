import "reflect-metadata";
import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { extractPaymentReturnIds, flattenPaymentPayload } from "./lib/moneybag-callbacks";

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

async function injectPublicSupabaseRuntimeConfig(
  response: Response,
  env: unknown,
): Promise<Response> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return response;

  const envRec = (env && typeof env === "object" ? env : {}) as Record<string, unknown>;
  const readPublic = (key: string): string | undefined => {
    const fromEnv = envRec[key];
    if (typeof fromEnv === "string" && fromEnv.trim()) return fromEnv.trim();
    if (typeof process !== "undefined" && typeof process.env[key] === "string" && process.env[key]?.trim()) {
      return process.env[key]!.trim();
    }
    return undefined;
  };

  const supabaseUrl = readPublic("SUPABASE_URL") || readPublic("VITE_SUPABASE_URL");
  const supabasePublishableKey =
    readPublic("SUPABASE_PUBLISHABLE_KEY") || readPublic("VITE_SUPABASE_PUBLISHABLE_KEY");

  if (!supabaseUrl || !supabasePublishableKey) return response;

  const html = await response.text();
  if (!html.includes("</head>")) {
    return new Response(html, { status: response.status, statusText: response.statusText, headers: response.headers });
  }

  const safePayload = JSON.stringify({
    SUPABASE_URL: supabaseUrl,
    SUPABASE_PUBLISHABLE_KEY: supabasePublishableKey,
  }).replace(/</g, "\\u003c");

  const injected = html.replace(
    "</head>",
    `<script>window.__NEO_PUBLIC_ENV__=${safePayload};</script></head>`,
  );

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(injected, {
    status: response.status,
    statusText: response.statusText,
    headers,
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

async function readPaymentCallbackBody(request: Request): Promise<Record<string, string>> {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("application/json")) {
    try {
      return flattenPaymentPayload(await request.json());
    } catch {
      // An unreadable callback body remains untrusted and cannot settle a payment.
      return {};
    }
  }
  const body: Record<string, string> = {};
  try {
    const formData = await request.formData();
    formData.forEach((value, key) => {
      body[key] = value.toString();
    });
  } catch {
    // Leave an unsupported or malformed callback body empty.
  }
  return body;
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (
        (request.method === "POST" || request.method === "GET") &&
        url.pathname.startsWith("/api/payment/")
      ) {
        const body = request.method === "POST" ? await readPaymentCallbackBody(request) : {};

        if (url.pathname === "/api/payment/ipn") {
          const { orderId, transactionId } = extractPaymentReturnIds(body, url);
          if (orderId.startsWith("MB_")) {
            if (!transactionId) {
              console.warn("[Moneybag] Callback missing transaction_id", {
                path: url.pathname,
                method: request.method,
                bodyKeys: Object.keys(body),
                queryKeys: Array.from(url.searchParams.keys()),
              });
            }
            const { handleMoneybagIpn } = await import("./lib/moneybag-ipn.server");
            const result = await handleMoneybagIpn(orderId, transactionId);
            return new Response(result.body, {
              status: result.status,
              headers: { "content-type": "text/plain; charset=utf-8" },
            });
          }

          const { handleIPNValidation } = await import("./lib/sslcommerz-ipn.server");
          const result = await handleIPNValidation(body);
          if (result.settled) {
            return new Response("OK", { status: 200 });
          } else {
            return new Response(result.error ?? "IPN Error", { status: 400 });
          }
        }

        if (url.pathname === "/api/payment/success") {
          const { orderId, transactionId } = extractPaymentReturnIds(body, url);
          if (orderId.startsWith("MB_")) {
            if (transactionId) {
              const { handleMoneybagValidation } = await import("./lib/moneybag-checkout.server");
              await handleMoneybagValidation(orderId, transactionId).catch(() => {
                console.error("[Moneybag] Success callback verification failed.");
                return null;
              });
            } else {
              console.warn("[Moneybag] Callback missing transaction_id", {
                path: url.pathname,
                method: request.method,
                bodyKeys: Object.keys(body),
                queryKeys: Array.from(url.searchParams.keys()),
              });
            }
          } else {
            const { handleIPNValidation } = await import("./lib/sslcommerz-ipn.server");
            await handleIPNValidation(body).catch(() => null);
          }
          const redirectParams = new URLSearchParams({ payment: "success" });
          if (orderId) redirectParams.set("tran_id", orderId);
          if (transactionId) redirectParams.set("transaction_id", transactionId);

          return Response.redirect(`${url.origin}/dashboard?${redirectParams.toString()}`, 303);
        }

        if (url.pathname === "/api/payment/fail") {
          const { orderId } = extractPaymentReturnIds(body, url);
          if (!orderId.startsWith("MB_")) {
            const { handleIPNValidation } = await import("./lib/sslcommerz-ipn.server");
            await handleIPNValidation(body);
          }
          const returnParams = new URLSearchParams({ payment: "failed" });
          if (orderId) returnParams.set("tran_id", orderId);
          return Response.redirect(`${url.origin}/dashboard?${returnParams.toString()}`, 303);
        }

        if (url.pathname === "/api/payment/cancel") {
          const { orderId } = extractPaymentReturnIds(body, url);
          if (!orderId.startsWith("MB_")) {
            const { handleIPNValidation } = await import("./lib/sslcommerz-ipn.server");
            await handleIPNValidation(body);
          }
          const returnParams = new URLSearchParams({ payment: "cancelled" });
          if (orderId) returnParams.set("tran_id", orderId);
          return Response.redirect(`${url.origin}/dashboard?${returnParams.toString()}`, 303);
        }
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return await injectPublicSupabaseRuntimeConfig(normalized, env);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
