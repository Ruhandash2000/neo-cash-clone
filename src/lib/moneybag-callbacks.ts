/**
 * Pure, runtime-agnostic helpers for parsing Moneybag and legacy gateway callbacks.
 * Shared across Cloudflare Workers (`src/server.ts`), Vite dev middleware (`vite.config.ts`),
 * and the browser return route (`src/routes/api/payment/success.tsx`).
 */

const NESTED_PAYLOAD_KEYS = ["data", "payment", "transaction", "payload"] as const;

const ORDER_ID_KEYS = ["tran_id", "order_id", "mer_txnid", "merchant_order_id"] as const;

const TRANSACTION_ID_KEYS = [
  "transaction_id",
  "txn_id",
  "trx_id",
  "trxID",
  "payment_id",
  "paymentId",
  "payment_reference_id",
  "reference_id",
] as const;

function copyPrimitives(target: Record<string, string>, source: Record<string, unknown>) {
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === "string" || typeof value === "number") {
      const normalized = String(value).trim();
      if (normalized && !target[key]) {
        target[key] = normalized;
      }
    }
  }
}

/**
 * Flattens top-level primitive fields and nested gateway webhook envelopes
 * (e.g. `{ event: "payment.success", data: { order_id, transaction_id } }`)
 * into a single string map without discarding nested transaction references.
 */
export function flattenPaymentPayload(payload: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return result;
  }

  const root = payload as Record<string, unknown>;
  copyPrimitives(result, root);

  for (const key of NESTED_PAYLOAD_KEYS) {
    const nested = root[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const nestedRecord = nested as Record<string, unknown>;
      copyPrimitives(result, nestedRecord);

      if (key === "data") {
        for (const deepKey of ["payment", "transaction"] as const) {
          const deep = nestedRecord[deepKey];
          if (deep && typeof deep === "object" && !Array.isArray(deep)) {
            copyPrimitives(result, deep as Record<string, unknown>);
          }
        }
      }
    }
  }

  return result;
}

/**
 * Parses URL query parameters while recovering from malformed double-`?` redirects
 * (e.g. `?tran_id=MB_WLT_123?transaction_id=txn_456`).
 */
export function parseNormalizedSearchParams(urlOrSearch: string): URLSearchParams {
  if (!urlOrSearch) return new URLSearchParams();
  const hashIndex = urlOrSearch.indexOf("#");
  const withoutHash = hashIndex >= 0 ? urlOrSearch.slice(0, hashIndex) : urlOrSearch;
  const queryIndex = withoutHash.indexOf("?");
  if (queryIndex < 0) return new URLSearchParams();
  const rawQuery = withoutHash.slice(queryIndex + 1).replace(/\?/g, "&");
  return new URLSearchParams(rawQuery);
}

/**
 * Resolves the merchant order ID and provider transaction ID from a flattened
 * callback body and/or callback URL query string.
 */
export function extractPaymentReturnIds(
  body: Record<string, string>,
  urlOrSearch: string | URL,
): { orderId: string; transactionId: string } {
  const rawUrl = urlOrSearch instanceof URL ? urlOrSearch.toString() : urlOrSearch;
  const params = parseNormalizedSearchParams(rawUrl);

  let orderId = "";
  for (const key of ORDER_ID_KEYS) {
    const candidate = (body[key] ?? params.get(key) ?? "").trim();
    if (candidate) {
      orderId = candidate;
      break;
    }
  }

  let transactionId = "";
  for (const key of TRANSACTION_ID_KEYS) {
    const candidate = (body[key] ?? params.get(key) ?? "").trim();
    if (candidate) {
      transactionId = candidate;
      break;
    }
  }

  return { orderId, transactionId };
}
