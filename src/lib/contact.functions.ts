import { createServerFn } from "@tanstack/react-start";

const CONTACT_RECIPIENT = "ruhandashdibya.ed@gmail.com";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ContactPayload = {
  name: string;
  email: string;
  message: string;
};

export type ContactResult =
  | { ok: true; message: string; needsActivation?: boolean }
  | { ok: false; error: string; useClientFormSubmit?: boolean };

/**
 * Validates Contact Us submissions server-side and delivers via Resend when configured.
 * When RESEND_API_KEY is absent, signals the client to submit directly via FormSubmit AJAX.
 */
export const sendContactMessage = createServerFn({ method: "POST" })
  .validator((data: ContactPayload) => data)
  .handler(async ({ data }): Promise<ContactResult> => {
    const name = String(data?.name ?? "").trim();
    const email = String(data?.email ?? "").trim();
    const message = String(data?.message ?? "").trim();

    if (!name || !email || !message) {
      return { ok: false, error: "Please enter your name, email, and message." };
    }
    if (name.length > 120) {
      return { ok: false, error: "Name must be 120 characters or fewer." };
    }
    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return { ok: false, error: "Please enter a valid email address." };
    }
    if (message.length > 4000) {
      return { ok: false, error: "Message must be 4000 characters or fewer." };
    }

    const resendKey = process.env["RESEND_API_KEY"]?.trim();
    if (!resendKey) {
      return {
        ok: false,
        useClientFormSubmit: true,
        error: "",
      };
    }

    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env["CONTACT_FROM_EMAIL"]?.trim() || "Neo Cash <onboarding@resend.dev>",
          to: [CONTACT_RECIPIENT],
          reply_to: email,
          subject: `[Neo Cash Contact] Message from ${name}`,
          text: `Name: ${name}\nEmail: ${email}\n\nMessage:\n${message}`,
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        console.error("[Contact] Resend error:", res.status, detail);
        return {
          ok: false,
          error: "Could not send your message right now. Please try again shortly.",
        };
      }

      return { ok: true, message: "Your message has been sent to the Neo team." };
    } catch (err) {
      console.error("[Contact] Resend request failed:", err);
      return {
        ok: false,
        error: "Email service timed out. Please try again shortly.",
      };
    }
  });
