import { defineConfig, type Plugin } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";

function paymentDevPlugin(): Plugin {
  return {
    name: "payment-dev-middleware",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method === "POST" && req.url && req.url.startsWith("/api/payment/")) {
          try {
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
              chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
            }
            const rawBody = Buffer.concat(chunks).toString("utf-8");
            const params = new URLSearchParams(rawBody);
            const body: Record<string, string> = {};
            params.forEach((val, key) => {
              body[key] = val;
            });

            const host = req.headers.host || "localhost:3000";
            const pathname = req.url.split("?")[0];

            if (pathname === "/api/payment/ipn") {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const mod: any = await server.ssrLoadModule("/src/lib/sslcommerz-ipn.server.ts");
              const result = await mod.handleIPNValidation(body);
              res.statusCode = result.settled ? 200 : 400;
              res.setHeader("Content-Type", "text/plain");
              res.end(result.settled ? "OK" : (result.error ?? "IPN Error"));
              return;
            }

            if (pathname === "/api/payment/success") {
              try {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const mod: any = await server.ssrLoadModule("/src/lib/sslcommerz-ipn.server.ts");
                await mod.handleIPNValidation(body);
              } catch (err) {
                console.error("[Payment Success Middleware] Settlement error:", err);
              }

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

              const protocol = req.socket && "encrypted" in req.socket && req.socket.encrypted ? "https" : "http";
              const targetUrl = `${protocol}://${host}/dashboard?${redirectParams.toString()}`;
              res.statusCode = 303;
              res.setHeader("Location", targetUrl);
              res.end();
              return;
            }

            if (pathname === "/api/payment/fail" || pathname === "/api/payment/cancel") {
              const status = pathname.endsWith("fail") ? "failed" : "cancelled";
              const tranId = body["tran_id"] ?? "";
              if (tranId) {
                try {
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const mod: any = await server.ssrLoadModule("/src/integrations/supabase/client.server.ts");
                  await mod.supabaseAdmin
                    .from("sslcommerz_sessions")
                    .update({
                      status,
                      ipn_raw: body,
                      ipn_received_at: new Date().toISOString(),
                    })
                    .eq("tran_id", tranId);
                } catch {
                  /* ignore */
                }
              }
              const protocol = req.socket && "encrypted" in req.socket && req.socket.encrypted ? "https" : "http";
              const targetUrl = `${protocol}://${host}/dashboard?payment=${status}&tran_id=${tranId}`;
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
