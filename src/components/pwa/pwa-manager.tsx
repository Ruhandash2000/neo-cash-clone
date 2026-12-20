/**
 * Phase 7: PWA Install Prompt & Offline Indicator
 *
 * Shows a refined glassmorphic "Install Neo Cash AI" banner with the transparent
 * floating Neo brand mark when:
 * - The app is running in a browser (not already installed)
 * - The browser fires `beforeinstallprompt` (Chrome/Edge/Android)
 * - The user hasn't dismissed it in the last 7 days
 *
 * Also handles iOS Safari "Add to Home Screen" guidance and registers the SW in production.
 */

import { useState, useEffect } from "react";
import { Download, X, Wifi, Share } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "pwa-install-dismissed";
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function isRecentlyDismissed(): boolean {
  try {
    const dismissed = localStorage.getItem(DISMISS_KEY);
    return Boolean(dismissed && Date.now() - Number(dismissed) < DISMISS_TTL_MS);
  } catch {
    return false;
  }
}

export function PWAManager() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showBanner, setShowBanner] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [installing, setInstalling] = useState(false);

  // ── Register Service Worker (production only) ──────────────────────────────
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    if (import.meta.env.DEV) {
      void navigator.serviceWorker
        .getRegistrations()
        .then(async (registrations) => {
          const appWorkerUrl = new URL("/sw.js", window.location.origin).href;
          const appRegistrations = registrations.filter((registration) =>
            [registration.active, registration.waiting, registration.installing].some(
              (worker) => worker?.scriptURL === appWorkerUrl,
            ),
          );
          await Promise.all(appRegistrations.map((registration) => registration.unregister()));
          const cacheNames = await caches.keys();
          await Promise.all(
            cacheNames
              .filter((name) => name.startsWith("neo-cash-"))
              .map((name) => caches.delete(name)),
          );
        })
        .catch((err) => {
          console.warn("[Neo Cash AI] Development service-worker cleanup failed:", err);
        });
      return;
    }

    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => {
        console.info("[Neo Cash AI] Service Worker registered:", reg.scope);
      })
      .catch((err) => {
        console.warn("[Neo Cash AI] SW registration failed:", err);
      });
  }, []);

  // ── Capture install prompt & installed event ───────────────────────────────
  useEffect(() => {
    const tooSoon = isRecentlyDismissed();

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
      if (!tooSoon) {
        setShowIosHint(false);
        setShowBanner(true);
      }
    };

    const handleInstalled = () => {
      setShowBanner(false);
      setShowIosHint(false);
      setInstallPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);

    // SSR-safe iOS Safari install hint (iOS doesn't emit beforeinstallprompt)
    const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (isIos && !isStandalone && !tooSoon) {
      setShowIosHint(true);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  // ── Online / Offline status ────────────────────────────────────────────────
  useEffect(() => {
    if (typeof navigator !== "undefined" && "onLine" in navigator) {
      setIsOffline(!navigator.onLine);
    }
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // ── Dismiss on Escape ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!showBanner && !showIosHint) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowBanner(false);
        setShowIosHint(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showBanner, showIosHint]);

  const handleInstall = async () => {
    if (!installPrompt || installing) return;
    setInstalling(true);
    try {
      await installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === "accepted") {
        setShowBanner(false);
        setInstallPrompt(null);
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleDismiss = () => {
    setShowBanner(false);
    setShowIosHint(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage quota/privacy mode failures
    }
  };

  return (
    <>
      {/* Offline Toast */}
      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          className="neo-pwa-surface neo-pwa-animate"
          style={{
            position: "fixed",
            bottom: "calc(20px + env(safe-area-inset-bottom))",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 99999,
            padding: "10px 18px",
            borderRadius: "999px",
            display: "flex",
            alignItems: "center",
            gap: "9px",
            color: "#FFFFFF",
            fontSize: "0.81rem",
            fontWeight: 700,
            letterSpacing: "-0.005em",
            whiteSpace: "nowrap",
          }}
        >
          <Wifi size={15} style={{ color: "#FBBF24", flexShrink: 0 }} />
          <span>You&apos;re offline — showing cached data</span>
        </div>
      )}

      {/* Install Banner */}
      {showBanner && !isOffline && (
        <div
          role="dialog"
          aria-label="Install Neo Cash AI"
          className="neo-pwa-surface neo-pwa-animate"
          style={{
            position: "fixed",
            bottom: "calc(20px + env(safe-area-inset-bottom))",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 99998,
            width: "min(416px, calc(100vw - 28px))",
            borderRadius: "22px",
            padding: "18px 18px 16px",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
          }}
        >
          {/* Top Row: Floating Transparent Logo + Copy + Close */}
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            {/* Pure transparent floating Neo logo — no box or background */}
            <img
              src="/neo-pwa-logo.png"
              alt="Neo Cash AI"
              className="neo-pwa-logo"
              draggable={false}
            />

            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "7px",
                  marginBottom: "4px",
                }}
              >
                <p
                  style={{
                    margin: 0,
                    fontSize: "0.96rem",
                    fontWeight: 800,
                    color: "#FFFFFF",
                    letterSpacing: "-0.015em",
                    lineHeight: 1.2,
                  }}
                >
                  Install Neo Cash AI
                </p>
                <span
                  style={{
                    fontSize: "0.62rem",
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                    color: "#DDD6FE",
                    background: "rgba(139, 92, 246, 0.22)",
                    border: "1px solid rgba(196, 181, 253, 0.3)",
                    padding: "2px 6px",
                    borderRadius: "999px",
                    lineHeight: 1.2,
                  }}
                >
                  App
                </span>
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: "0.78rem",
                  lineHeight: 1.48,
                  color: "rgba(230, 225, 242, 0.78)",
                }}
              >
                Add to your home screen for instant access, offline mode, and live payment alerts.
              </p>
            </div>

            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Close install banner"
              className="neo-pwa-close-btn"
            >
              <X size={14} />
            </button>
          </div>

          {/* Actions Row */}
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button
              type="button"
              onClick={() => void handleInstall()}
              disabled={installing}
              className="neo-pwa-install-btn"
            >
              <Download size={15} />
              <span>{installing ? "Opening..." : "Install App"}</span>
            </button>
            <button type="button" onClick={handleDismiss} className="neo-pwa-dismiss-btn">
              Not now
            </button>
          </div>
        </div>
      )}

      {/* iOS Safari install hint */}
      {showIosHint && !showBanner && !isOffline && (
        <div
          role="dialog"
          aria-label="Add Neo Cash AI to Home Screen"
          className="neo-pwa-surface neo-pwa-animate"
          style={{
            position: "fixed",
            bottom: "calc(20px + env(safe-area-inset-bottom))",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 99997,
            width: "min(388px, calc(100vw - 28px))",
            borderRadius: "20px",
            padding: "14px 14px 14px 16px",
            display: "flex",
            alignItems: "center",
            gap: "12px",
          }}
        >
          <img
            src="/neo-pwa-logo.png"
            alt="Neo Cash AI"
            className="neo-pwa-logo neo-pwa-logo--sm"
            draggable={false}
          />
          <p
            style={{
              margin: 0,
              flex: 1,
              fontSize: "0.78rem",
              lineHeight: 1.48,
              color: "rgba(235, 231, 245, 0.86)",
            }}
          >
            Tap{" "}
            <strong
              style={{
                color: "#DDD6FE",
                display: "inline-flex",
                alignItems: "center",
                gap: "3px",
                verticalAlign: "bottom",
              }}
            >
              <Share size={12} /> Share
            </strong>{" "}
            then <strong style={{ color: "#FFFFFF" }}>Add to Home Screen</strong> to install Neo
            Cash AI.
          </p>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close install hint"
            className="neo-pwa-close-btn"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <style>{`
        .neo-pwa-surface {
          background: linear-gradient(145deg, rgba(19, 15, 29, 0.92), rgba(29, 22, 44, 0.88));
          backdrop-filter: blur(22px) saturate(165%);
          -webkit-backdrop-filter: blur(22px) saturate(165%);
          border: 1px solid rgba(196, 181, 253, 0.22);
          box-shadow:
            0 24px 64px -16px rgba(9, 5, 19, 0.65),
            inset 0 1px 0 rgba(255, 255, 255, 0.14);
        }
        .neo-pwa-animate {
          animation: neoPwaSlideUp 0.34s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .neo-pwa-logo {
          width: 66px;
          height: auto;
          display: block;
          flex-shrink: 0;
          background: transparent;
          border: none;
          border-radius: 0;
          padding: 0;
          object-fit: contain;
          filter: drop-shadow(0 6px 14px rgba(139, 92, 246, 0.42));
          transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .neo-pwa-logo--sm {
          width: 48px;
        }
        .neo-pwa-surface:hover .neo-pwa-logo {
          transform: translateY(-1px) scale(1.03);
        }
        .neo-pwa-install-btn {
          flex: 1;
          height: 40px;
          padding: 0 16px;
          border-radius: 12px;
          border: 1px solid rgba(221, 214, 254, 0.28);
          background: linear-gradient(135deg, #7C3AED 0%, #9333EA 100%);
          color: #FFFFFF;
          font-weight: 700;
          font-size: 0.84rem;
          letter-spacing: -0.005em;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          box-shadow:
            inset 0 1px 0 rgba(255, 255, 255, 0.28),
            0 10px 22px -10px rgba(124, 58, 237, 0.72);
          transition: transform 160ms ease, box-shadow 180ms ease, filter 160ms ease;
        }
        .neo-pwa-install-btn:hover:not(:disabled) {
          transform: translateY(-1px);
          filter: brightness(1.08);
          box-shadow:
            inset 0 1px 0 rgba(255, 255, 255, 0.34),
            0 14px 26px -10px rgba(147, 51, 234, 0.82);
        }
        .neo-pwa-install-btn:active:not(:disabled) {
          transform: translateY(0) scale(0.98);
        }
        .neo-pwa-install-btn:disabled {
          opacity: 0.7;
          cursor: wait;
        }
        .neo-pwa-dismiss-btn {
          height: 40px;
          padding: 0 16px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: rgba(241, 238, 249, 0.82);
          font-weight: 600;
          font-size: 0.82rem;
          cursor: pointer;
          white-space: nowrap;
          transition: background 160ms ease, color 160ms ease, border-color 160ms ease;
        }
        .neo-pwa-dismiss-btn:hover {
          background: rgba(255, 255, 255, 0.12);
          border-color: rgba(255, 255, 255, 0.24);
          color: #FFFFFF;
        }
        .neo-pwa-close-btn {
          width: 28px;
          height: 28px;
          align-self: flex-start;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.07);
          border: 1px solid rgba(255, 255, 255, 0.1);
          color: rgba(226, 222, 238, 0.72);
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          transition: background 150ms ease, color 150ms ease;
        }
        .neo-pwa-close-btn:hover {
          background: rgba(255, 255, 255, 0.16);
          color: #FFFFFF;
        }
        @keyframes neoPwaSlideUp {
          from { transform: translateX(-50%) translateY(18px) scale(0.98); opacity: 0; }
          to   { transform: translateX(-50%) translateY(0) scale(1);       opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .neo-pwa-animate { animation: none; }
          .neo-pwa-logo, .neo-pwa-install-btn { transition: none; }
        }
      `}</style>
    </>
  );
}
