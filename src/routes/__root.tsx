import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import appCss from "../styles.css?url";
import { PWAManager } from "@/components/pwa/pwa-manager";
import { ThemeProvider } from "@/lib/theme-provider";
import { getPublicSupabaseConfig } from "@/lib/public-config.functions";

/**
 * Fallback component rendered when a route is not found (404).
 */
function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * Root error boundary component to capture and display runtime application errors.
 */
function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();

  useEffect(() => {
    // Log unexpected runtime errors to the browser console for debugging
    console.error("[App Error Boundary caught]:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-4 p-4 bg-red-100 text-red-900 rounded text-left overflow-auto text-xs whitespace-pre-wrap">
          <strong>{error.message}</strong>
          <br />
          {error.stack}
        </div>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  loader: async () => {
    try {
      return await getPublicSupabaseConfig();
    } catch {
      return { SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "" };
    }
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Neo Cashless" },
      {
        name: "description",
        content: "Intelligent cashless financial ecosystem for educational institutions.",
      },
      { name: "author", content: "Neo Cashless" },
      // PWA
      { name: "theme-color", content: "var(--theme-color-900)" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "NeoCash" },
      { name: "application-name", content: "Neo Cashless" },
      { name: "msapplication-TileColor", content: "#241A14" },
      // OG / Twitter
      { property: "og:type", content: "website" },
      { property: "og:title", content: "Neo Cash AI — Intelligent Financial Ecosystem" },
      { property: "og:description", content: "Fast, secure, transparent, and paperless institutional finance." },
      { property: "og:image", content: "https://neo-cash-clone.sp2khb.workers.dev/neo-og-logo.png?v=2" },
      { property: "og:image:type", content: "image/png" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://neo-cash-clone.sp2khb.workers.dev/neo-og-logo.png?v=2" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Lobster+Two:ital,wght@0,400;0,700;1,400;1,700&family=Nunito+Sans:wght@400;500;600;700&display=swap",
      },
      { rel: "icon", href: "/favicon.png?v=2", type: "image/png" },
      { rel: "apple-touch-icon", href: "/neo-og-logo.png?v=2" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const publicEnv = Route.useLoaderData();
  const hasPublicEnv = Boolean(publicEnv?.SUPABASE_URL && publicEnv?.SUPABASE_PUBLISHABLE_KEY);
  const inlineEnvScript = hasPublicEnv
    ? `window.__NEO_PUBLIC_ENV__=${JSON.stringify({
        SUPABASE_URL: publicEnv.SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY: publicEnv.SUPABASE_PUBLISHABLE_KEY,
      }).replace(/</g, "\\u003c")};`
    : "";

  return (
    <html lang="en">
      <head>
        <HeadContent />
        {inlineEnvScript ? (
          <script dangerouslySetInnerHTML={{ __html: inlineEnvScript }} />
        ) : null}
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PWAManager />
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
