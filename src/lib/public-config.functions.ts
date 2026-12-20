import { createServerFn } from "@tanstack/react-start";

/**
 * Returns ONLY the two public client-safe Supabase identifiers (URL + publishable anon key)
 * from Cloudflare Workers / Node runtime environment so browser clients never fall back
 * to `placeholder.supabase.co` when remote CI builds omit `VITE_*` build-time variables.
 */
export const getPublicSupabaseConfig = createServerFn({ method: "GET" }).handler(async () => {
  const url =
    (typeof process !== "undefined"
      ? process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"]
      : undefined) ||
    import.meta.env.VITE_SUPABASE_URL ||
    "";

  const key =
    (typeof process !== "undefined"
      ? process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["VITE_SUPABASE_PUBLISHABLE_KEY"]
      : undefined) ||
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    "";

  return {
    SUPABASE_URL: url.trim(),
    SUPABASE_PUBLISHABLE_KEY: key.trim(),
  };
});
