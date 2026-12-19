/** Process Moneybag IPNs only as a trigger for authoritative server verification. */

import { handleMoneybagValidation } from "./moneybag-checkout.server";

export async function handleMoneybagIpn(
  orderId: string,
  transactionId: string,
): Promise<{ status: number; body: string }> {
  if (!orderId.startsWith("MB_") || !transactionId) {
    return { status: 400, body: "Missing Moneybag payment references." };
  }

  try {
    const result = await handleMoneybagValidation(orderId, transactionId);
    return result.settled
      ? { status: 200, body: "OK" }
      : { status: 400, body: "Moneybag payment is not verified." };
  } catch {
    console.error("[Moneybag] IPN processing failed.");
    return { status: 503, body: "Moneybag verification is temporarily unavailable." };
  }
}
