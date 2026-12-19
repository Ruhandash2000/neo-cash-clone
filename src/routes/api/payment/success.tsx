/**
 * SSLCommerz Payment Success Callback — /api/payment/success
 *
 * SSLCommerz POSTs (and then GETs) to this URL after a successful payment.
 * We show a brief loading screen and then navigate to the dashboard via TanStack Router.
 */
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { extractPaymentReturnIds } from "@/lib/moneybag-callbacks";

function PaymentSuccessPage() {
  const navigate = useNavigate();

  useEffect(() => {
    const { orderId: tranId, transactionId } = extractPaymentReturnIds({}, window.location.href);

    const searchParams = new URLSearchParams();
    searchParams.set("payment", "success");
    if (tranId) searchParams.set("tran_id", tranId);
    if (transactionId) searchParams.set("transaction_id", transactionId);

    const returnUrl = `/dashboard?${searchParams.toString()}`;

    const searchObj: {
      payment: string;
      tran_id?: string;
      transaction_id?: string;
    } = { payment: "success" };
    if (tranId) searchObj.tran_id = tranId;
    if (transactionId) searchObj.transaction_id = transactionId;

    try {
      void navigate({
        to: "/dashboard",
        search: searchObj,
        replace: true,
      });
    } catch {
      window.location.replace(returnUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleManualReturn = () => {
    const { orderId: tranId, transactionId } = extractPaymentReturnIds({}, window.location.href);

    const searchParams = new URLSearchParams();
    searchParams.set("payment", "success");
    if (tranId) searchParams.set("tran_id", tranId);
    if (transactionId) searchParams.set("transaction_id", transactionId);

    window.location.href = `/dashboard?${searchParams.toString()}`;
  };

  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(135deg, #0d0d1a 0%, #1a0a00 100%)",
        fontFamily: "Inter, system-ui, sans-serif",
        padding: "24px",
        textAlign: "center",
      }}
    >
      <div
        style={{
          width: "68px",
          height: "68px",
          borderRadius: "50%",
          background: "rgba(245, 158, 11, 0.15)",
          border: "3px solid #F59E0B",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          marginBottom: "20px",
          animation: "pulse-success 1s ease infinite",
        }}
      >
        <svg
          width="30"
          height="30"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 14" />
        </svg>
      </div>
      <div style={{ color: "#FFFFFF", fontSize: "1.25rem", fontWeight: 700, marginBottom: "8px" }}>
        Checking payment status
      </div>
      <div style={{ color: "rgba(255,255,255,0.65)", fontSize: "0.9rem", marginBottom: "20px" }}>
        Verifying the transaction with the payment provider. Your balance changes only after
        verification.
      </div>

      <button
        onClick={handleManualReturn}
        style={{
          background: "#05D194",
          color: "#000",
          border: "none",
          borderRadius: "8px",
          padding: "10px 20px",
          fontWeight: 600,
          fontSize: "0.9rem",
          cursor: "pointer",
        }}
      >
        Check status now
      </button>

      <style>{`
        @keyframes pulse-success {
          0%, 100% { box-shadow: 0 0 0 0 rgba(5,209,148,0.35); }
          50%       { box-shadow: 0 0 0 14px rgba(5,209,148,0); }
        }
      `}</style>
    </div>
  );
}

export const Route = createFileRoute("/api/payment/success")({
  ssr: false,
  component: PaymentSuccessPage,
  head: () => ({
    meta: [{ name: "robots", content: "noindex" }],
  }),
});
