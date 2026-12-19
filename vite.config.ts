import { defineConfig, type Plugin } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { extractPaymentReturnIds, flattenPaymentPayload } from "./src/lib/moneybag-callbacks";

function paymentDevPlugin(): Plugin {
  return {
    name: "payment-dev-middleware",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (
          (req.method === "POST" || req.method === "GET") &&
          req.url &&
          req.url.startsWith("/api/payment/")
        ) {
          try {
            const pathname = req.url.split("?")[0];
            if (pathname === "/api/payment/ipn") {
              return next();
            }

            let body: Record<string, string> = {};
            if (req.method === "POST") {
              const chunks: Buffer[] = [];
              for await (const chunk of req) {
                chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
              }
              const rawBody = Buffer.concat(chunks).toString("utf-8");
              const contentType = String(req.headers["content-type"] ?? "").toLowerCase();
              if (contentType.includes("application/json")) {
                try {
                  body = flattenPaymentPayload(JSON.parse(rawBody));
                } catch {
                  // An unreadable callback body remains untrusted and cannot settle a payment.
                }
              } else {
                new URLSearchParams(rawBody).forEach((val, key) => {
                  body[key] = val;
                });
              }
            }

            const host = req.headers.host || "localhost:3000";
            const protocol =
              req.socket && "encrypted" in req.socket && req.socket.encrypted ? "https" : "http";
            const callbackUrl = new URL(req.url, `${protocol}://${host}`);
            const { orderId, transactionId } = extractPaymentReturnIds(body, callbackUrl);

            if (
              pathname === "/api/payment/success" ||
              pathname === "/api/payment/fail" ||
              pathname === "/api/payment/cancel"
            ) {
              const status = pathname.endsWith("success")
                ? "success"
                : pathname.endsWith("fail")
                  ? "failed"
                  : "cancelled";
              const redirectParams = new URLSearchParams({ payment: status });
              if (orderId) redirectParams.set("tran_id", orderId);
              if (transactionId) redirectParams.set("transaction_id", transactionId);
              const targetUrl = `${protocol}://${host}/dashboard?${redirectParams.toString()}`;
              res.statusCode = 303;
              res.setHeader("Location", targetUrl);
              res.end();
              return;
            }
          } catch (err) {
            console.error("[Dev Payment Middleware Error]:", err);
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [
    paymentDevPlugin(),
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    tailwindcss(),
    tanstackStart({
      server: { entry: "server" },
    }),
    react(),
  ],
  resolve: {
    tsconfigPaths: true,
  },
  // Cloudflare Workers cannot resolve Node-style external packages at runtime.
  // Bundle metadata support with the SSR entry instead.
  ssr: {
    noExternal: ["reflect-metadata"],
  },
  server: {
    port: 3000,
    host: true,
    allowedHosts: true,
  },
});
