/**
 * Dashboard Shell — Responsive Layout
 *
 * MOBILE  (< 768px) : Top header + bottom tab bar [Facebook mobile style]
 * DESKTOP (≥ 768px) : Left sidebar + top mini-bar [Discord/Linear style]
 *
 * Common:
 *  • Floating AI orb (always on)
 *  • Profile slide-up sheet
 *  • Demo bar strip
 */

import { useEffect, useState } from "react";
import {
  useNeoStore,
  Transaction,
  DEMO_STUDENTS_LIST,
  DEMO_ADMINS_LIST,
  DEMO_HEAD_PROFILE,
} from "@/lib/neo-cash-store";
import { DEMO_ACCOUNTS } from "@/lib/demo-auth";
import { OnboardingFlow } from "./onboarding-flow";
import { StudentPanel } from "./student-panel";
import { AdminPanel } from "./admin-panel";
import { HeadPanel } from "./head-panel";
import { ReceiptModal } from "./receipt-modal";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { ThemePaletteSelector } from "./theme-palette-selector";
import { FloatingAI } from "@/components/ai/floating-ai";
import { AvatarUpload } from "@/components/ui/avatar-upload";
import { AccountProfileScreen } from "@/components/dashboard/account-profile-screen";
import { PaymentSandboxModal } from "@/components/payment/payment-sandbox";
import { ADMIN_VISIBLE_TABS, HEAD_VISIBLE_TABS } from "@/lib/dashboard-navigation";
import { useTheme } from "@/lib/theme-provider";
import purpleLogo from "@/assets/neo-purple-logo.png";
import {
  LayoutDashboard,
  BookOpen,
  Layers3,
  CreditCard,
  FileText,
  HeartHandshake,
  Wallet,
  ShieldCheck,
  Users,
  Trophy,
  RotateCcw,
  LogOut,
  MessageSquare,
  Activity,
  Moon,
  Sun,
  FlaskConical,
} from "lucide-react";

/* ─────────── nav ───────────────────────────────────────────────── */
type NavItem = { id: string; label: string; icon: React.ReactNode; badge?: number };

function studentNav(): NavItem[] {
  return [
    { id: "overview", label: "Home", icon: <LayoutDashboard size={20} /> },
    { id: "fees", label: "Fees & Dues", icon: <CreditCard size={20} /> },
    { id: "transactions", label: "History", icon: <FileText size={20} /> },
    { id: "donation", label: "Donate", icon: <HeartHandshake size={20} /> },
  ];
}

function adminNav(): NavItem[] {
  return ADMIN_VISIBLE_TABS.map((id) =>
    id === "academic"
      ? { id, label: "Academic Operations", icon: <BookOpen size={20} /> }
      : id === "review"
        ? { id, label: "Section Review", icon: <Layers3 size={20} /> }
        : { id, label: "Partial Payments", icon: <ShieldCheck size={20} /> },
  );
}

function headNav(): NavItem[] {
  return HEAD_VISIBLE_TABS.map((id) =>
    id === "students"
      ? { id, label: "Academic Overview", icon: <Users size={20} /> }
      : { id, label: "Partial Payment Approvals", icon: <ShieldCheck size={20} /> },
  );
}

/* ─────────── dynamic theme-aware role tokens ───────────────────── */
const ROLE_COLORS: { [key: string]: string } = {
  student: "var(--theme-transparent, rgba(211, 84, 0, 0.13))",
  admin: "var(--theme-transparent, rgba(211, 84, 0, 0.13))",
  head: "var(--theme-transparent, rgba(211, 84, 0, 0.13))",
};
const ROLE_TEXT: { [key: string]: string } = {
  student: "var(--theme-color-900, #D35400)",
  admin: "var(--theme-color-900, #D35400)",
  head: "var(--theme-color-900, #D35400)",
};

/* ─────────── component ──────────────────────────────────────────── */
function ThemedNeoLogo({
  size = "32px",
  color = "var(--theme-color-900)",
  className = "",
}: {
  size?: string;
  color?: string;
  className?: string;
}) {
  return (
    <div
      className={className}
      style={{ position: "relative", width: size, height: size, flexShrink: 0 }}
    >
      <img
        src={purpleLogo}
        alt="Neo Cash"
        style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: color,
          mixBlendMode: "color",
          maskImage: `url(${purpleLogo})`,
          WebkitMaskImage: `url(${purpleLogo})`,
          maskSize: "contain",
          WebkitMaskSize: "contain",
          maskRepeat: "no-repeat",
          WebkitMaskRepeat: "no-repeat",
          maskPosition: "center",
          WebkitMaskPosition: "center",
        }}
      />
    </div>
  );
}
export function DashboardShell({
  onSignOut,
  onStudentOnboardingComplete,
  onDemoAccountSwitch,
  showDemoController = false,
  initialTab,
}: {
  onSignOut: () => void;
  onStudentOnboardingComplete: () => void | Promise<void>;
  onDemoAccountSwitch: (accountId: string) => Promise<void>;
  showDemoController?: boolean;
  initialTab?: string;
}) {
  const [store, actions] = useNeoStore();
  const resolveDefaultTab = (role: string, requested?: string) => {
    if (
      role === "student" &&
      requested &&
      ["overview", "fees", "transactions", "donation", "account"].includes(requested)
    ) {
      return requested;
    }
    return role === "admin" ? "academic" : role === "head" ? "students" : "overview";
  };
  const [activeTab, setActiveTab] = useState(() => resolveDefaultTab(store.role, initialTab));
  const [receiptTxn, setReceiptTxn] = useState<Transaction | null>(null);
  const [avatarSrc, setAvatarSrc] = useState<string>("");
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [showPaymentSandbox, setShowPaymentSandbox] = useState(false);

  const { theme, toggleTheme } = useTheme();
  const isDarkMode = theme === "dark";

  useEffect(() => {
    setActiveTab(resolveDefaultTab(store.role, initialTab));
  }, [store.role, initialTab]);

  const handleRestartOnboarding = () => {
    actions.setIsOnboarded(false);
    actions.setOnboardingStep(1);
  };

  const navItems =
    store.role === "student" ? studentNav() : store.role === "admin" ? adminNav() : headNav();

  const displayName =
    store.currentSessionUser?.fullName?.trim() ||
    (store.role === "student" ? store.studentProfile?.name : null) ||
    (store.role === "admin"
      ? "Financial Admin"
      : store.role === "head"
        ? "Institution Head"
        : "Account");
  const roleLabel =
    store.role === "student"
      ? "Student"
      : store.role === "admin"
        ? "Financial Admin"
        : "Director & Executive";
  const currentNavLabel =
    activeTab === "account"
      ? "Account & Profile"
      : (navItems.find((n) => n.id === activeTab)?.label ?? "Dashboard");

  /* ── SIDEBAR NAV ITEM (desktop — liquid water-glass) ──────────── */
  const SideNavItem = ({ item }: { item: NavItem }) => {
    const isActive = activeTab === item.id;
    return (
      <button
        type="button"
        onClick={() => setActiveTab(item.id)}
        title={!sidebarExpanded ? item.label : undefined}
        aria-current={isActive ? "page" : undefined}
        className={`neo-water-nav ${isActive ? "is-active" : ""}`}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: sidebarExpanded ? "11px" : "0",
          justifyContent: sidebarExpanded ? "flex-start" : "center",
          padding: sidebarExpanded ? "10px 13px" : "10px",
          marginBottom: "4px",
          borderRadius: "12px",
          cursor: "pointer",
          position: "relative",
          color: isActive
            ? "var(--theme-color-900, #D35400)"
            : isDarkMode
              ? "#B8AFA7"
              : "#52525B",
          fontWeight: isActive ? 700 : 600,
          fontSize: "0.86rem",
          textAlign: "left",
          whiteSpace: "nowrap",
          overflow: "hidden",
        }}
      >
        {/* Left glowing water capsule */}
        {isActive && (
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              left: 0,
              top: "20%",
              bottom: "20%",
              width: "3.5px",
              background: "linear-gradient(180deg, var(--theme-color-500, #FF8C42), var(--theme-color-900, #D35400))",
              borderRadius: "0 4px 4px 0",
              boxShadow: "0 0 10px color-mix(in srgb, var(--theme-color-900, #D35400) 55%, transparent)",
            }}
          />
        )}

        <div
          className="neo-water-icon"
          style={{
            flexShrink: 0,
            position: "relative",
            width: 30,
            height: 30,
            borderRadius: 9,
            display: "grid",
            placeItems: "center",
            background: isActive
              ? "color-mix(in srgb, var(--theme-color-900, #D35400) 14%, transparent)"
              : "transparent",
            transition: "transform 180ms ease, background 180ms ease",
          }}
        >
          {item.icon}
          {/* Badge on icon when collapsed */}
          {!sidebarExpanded && (item.badge ?? 0) > 0 && (
            <div
              style={{
                position: "absolute",
                top: "-3px",
                right: "-3px",
                background: "var(--theme-color-900)",
                color: "#FFF",
                fontSize: "0.55rem",
                fontWeight: 800,
                width: "14px",
                height: "14px",
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: "1.5px solid #FFF",
              }}
            >
              {item.badge! > 9 ? "9+" : item.badge}
            </div>
          )}
        </div>

        {sidebarExpanded && (
          <>
            <span style={{ flex: 1, position: "relative", zIndex: 1 }}>{item.label}</span>
            {(item.badge ?? 0) > 0 && (
              <span
                style={{
                  position: "relative",
                  zIndex: 1,
                  background: "var(--theme-color-900)",
                  color: "#FFF",
                  fontSize: "0.66rem",
                  fontWeight: 800,
                  padding: "1px 7px",
                  borderRadius: "999px",
                }}
              >
                {item.badge! > 9 ? "9+" : item.badge}
              </span>
            )}
          </>
        )}
      </button>
    );
  };

  const handleWaterPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest("button") as HTMLButtonElement | null;
    if (!btn || btn.disabled) return;
    const rect = btn.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    btn.style.setProperty("--wx", `${x}%`);
    btn.style.setProperty("--wy", `${y}%`);
  };

  return (
    <div
      className="dash-midnight"
      onPointerMove={handleWaterPointerMove}
      style={{ display: "flex", flexDirection: "column", height: "100dvh", overflow: "hidden" }}
    >
      {/* ── DEMO BAR ───────────────────────────────────────────────── */}
      {showDemoController && (
        <div
          style={{
            background: "linear-gradient(90deg, #1a0a00, #2E1503)",
            borderBottom: "1px solid rgba(196,154,108,0.2)",
            padding: "5px 12px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexWrap: "wrap",
            flexShrink: 0,
            fontSize: "0.72rem",
          }}
        >
          <span
            style={{
              background: "rgba(245,158,11,0.15)",
              color: "#FBBF24",
              border: "1px solid rgba(245,158,11,0.3)",
              padding: "1px 7px",
              borderRadius: "999px",
              fontWeight: 800,
              textTransform: "uppercase",
            }}
          >
            DEMO
          </span>
          <span style={{ color: "#8C7A6A" }}>
            Active:{" "}
            <strong style={{ color: "#EAD9C6" }}>
              {store.currentSessionUser?.fullName ?? "—"}
            </strong>
          </span>
          <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginLeft: "auto" }}>
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => void onDemoAccountSwitch(acc.id)}
                style={{
                  padding: "1px 8px",
                  borderRadius: "999px",
                  fontSize: "0.7rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  background:
                    store.currentSessionUser?.id === acc.id
                      ? "rgba(211,84,0,0.2)"
                      : "rgba(255,255,255,0.06)",
                  color:
                    store.currentSessionUser?.id === acc.id ? "var(--theme-color-500)" : "#8C7A6A",
                  border:
                    store.currentSessionUser?.id === acc.id
                      ? "1px solid rgba(211,84,0,0.4)"
                      : "1px solid rgba(255,255,255,0.1)",
                }}
              >
                {acc.fullName.split(" ")[0]}
              </button>
            ))}
            <button
              type="button"
              onClick={handleRestartOnboarding}
              style={{
                padding: "1px 8px",
                borderRadius: "999px",
                fontSize: "0.7rem",
                fontWeight: 700,
                cursor: "pointer",
                background: "rgba(245,158,11,0.1)",
                color: "#FBBF24",
                border: "1px solid rgba(245,158,11,0.2)",
              }}
            >
              <RotateCcw size={9} style={{ display: "inline", marginRight: 2 }} />
              Onboarding
            </button>
          </div>
        </div>
      )}

      {/* ── ONBOARDING ──────────────────────────────────────────────── */}
      {store.currentSessionUser?.role === "student" && !store.isOnboarded && (
        <OnboardingFlow onComplete={onStudentOnboardingComplete} />
      )}

      {/* ── BODY (sidebar + main) ───────────────────────────────────── */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>
        {/* ════════════════════════════════════════════════════════════
            DESKTOP SIDEBAR (hidden on mobile via CSS)
            ════════════════════════════════════════════════════════════ */}
        <aside
          className="desktop-sidebar neo-water-sidebar"
          style={{
            width: sidebarExpanded ? "238px" : "66px",
            flexShrink: 0,
            background: isDarkMode
              ? "linear-gradient(180deg, color-mix(in srgb, var(--theme-color-900, #D35400) 8%, #1A1410) 0%, #16120F 48%)"
              : "linear-gradient(180deg, color-mix(in srgb, var(--theme-color-900, #D35400) 6%, #FFFFFF) 0%, rgba(255,255,255,0.92) 38%, #FFFFFF 100%)",
            backdropFilter: "blur(18px) saturate(160%)",
            WebkitBackdropFilter: "blur(18px) saturate(160%)",
            borderRight: isDarkMode
              ? "1px solid rgba(255,255,255,0.08)"
              : "1px solid color-mix(in srgb, var(--theme-color-900, #D35400) 12%, rgba(0,0,0,0.06))",
            display: "flex",
            flexDirection: "column",
            transition: "width 0.24s cubic-bezier(0.22, 1, 0.36, 1)",
            overflow: "hidden",
            boxShadow: isDarkMode
              ? "2px 0 18px rgba(0,0,0,0.35)"
              : "4px 0 24px -12px color-mix(in srgb, var(--theme-color-900, #D35400) 18%, rgba(0,0,0,0.08))",
          }}
        >
          <style>{`
            .neo-water-nav {
              border: 1px solid transparent;
              background: transparent;
              transition: background 200ms ease, border-color 200ms ease, box-shadow 220ms ease, transform 160ms ease, color 160ms ease;
            }
            .neo-water-nav::before {
              content: "";
              position: absolute;
              inset: 0;
              border-radius: inherit;
              background: radial-gradient(
                circle at 18% 50%,
                color-mix(in srgb, var(--theme-color-500, #FF8C42) 22%, transparent),
                transparent 68%
              );
              opacity: 0;
              transform: scale(0.75);
              transition: opacity 260ms ease, transform 340ms cubic-bezier(0.22, 1, 0.36, 1);
              pointer-events: none;
            }
            .neo-water-nav:hover:not(.is-active) {
              background: color-mix(in srgb, var(--theme-color-900, #D35400) 6%, rgba(255, 255, 255, 0.55));
              border-color: color-mix(in srgb, var(--theme-color-900, #D35400) 14%, transparent);
            }
            .neo-water-nav:hover::before {
              opacity: 1;
              transform: scale(1.08);
            }
            .neo-water-nav:hover .neo-water-icon {
              transform: scale(1.06);
            }
            .neo-water-nav:active {
              transform: scale(0.985);
            }
            .neo-water-nav.is-active {
              background: linear-gradient(
                135deg,
                color-mix(in srgb, var(--theme-color-900, #D35400) 15%, rgba(255, 255, 255, 0.78)) 0%,
                color-mix(in srgb, var(--theme-color-500, #FF8C42) 10%, rgba(255, 255, 255, 0.52)) 100%
              );
              border-color: color-mix(in srgb, var(--theme-color-900, #D35400) 26%, transparent);
              backdrop-filter: blur(12px) saturate(160%);
              -webkit-backdrop-filter: blur(12px) saturate(160%);
              box-shadow:
                inset 0 1px 0 rgba(255, 255, 255, 0.85),
                inset 0 -1px 0 color-mix(in srgb, var(--theme-color-900, #D35400) 10%, transparent),
                0 6px 16px -8px color-mix(in srgb, var(--theme-color-900, #D35400) 42%, transparent);
            }
            .neo-water-nav.is-active::after {
              content: "";
              position: absolute;
              top: 0;
              left: -120%;
              width: 75%;
              height: 100%;
              background: linear-gradient(
                105deg,
                transparent 0%,
                rgba(255, 255, 255, 0.55) 48%,
                transparent 100%
              );
              animation: neoWaterShimmer 4.8s ease-in-out infinite;
              pointer-events: none;
            }
            @keyframes neoWaterShimmer {
              0%, 72% { left: -120%; opacity: 0; }
              76% { opacity: 0.9; }
              100% { left: 165%; opacity: 0; }
            }
          `}</style>
          {/* Brand / Logo */}
          <div
            style={{
              padding: sidebarExpanded ? "18px 16px 14px" : "18px 0 14px",
              display: "flex",
              alignItems: "center",
              gap: "11px",
              justifyContent: sidebarExpanded ? "flex-start" : "center",
              borderBottom: isDarkMode
                ? "1px solid rgba(255,255,255,0.07)"
                : "1px solid color-mix(in srgb, var(--theme-color-900, #D35400) 10%, rgba(0,0,0,0.05))",
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
                background:
                  "linear-gradient(145deg, color-mix(in srgb, var(--theme-color-900, #D35400) 12%, #FFFFFF), color-mix(in srgb, var(--theme-color-500, #FF8C42) 6%, #FFFFFF))",
                border: "1px solid color-mix(in srgb, var(--theme-color-900, #D35400) 20%, transparent)",
                boxShadow:
                  "inset 0 1px 0 rgba(255,255,255,0.9), 0 4px 10px -4px color-mix(in srgb, var(--theme-color-900, #D35400) 30%, transparent)",
              }}
            >
              <ThemedNeoLogo size="26px" color="var(--theme-color-900, #D35400)" />
            </div>
            {sidebarExpanded && (
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: "1.02rem",
                    letterSpacing: "-0.02em",
                    color: isDarkMode ? "#F7F3EE" : "#1C140E",
                    lineHeight: 1.15,
                  }}
                >
                  Neo Cash
                </div>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    fontSize: "0.62rem",
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--theme-color-900, #D35400)",
                    background: "color-mix(in srgb, var(--theme-color-900, #D35400) 11%, transparent)",
                    border: "1px solid color-mix(in srgb, var(--theme-color-900, #D35400) 22%, transparent)",
                    padding: "2px 7px",
                    borderRadius: "999px",
                    marginTop: "3px",
                  }}
                >
                  {store.role} panel
                </div>
              </div>
            )}
          </div>

          {/* Nav items */}
          <nav style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "12px 10px" }}>
            {sidebarExpanded && (
              <div
                style={{
                  fontSize: "0.64rem",
                  fontWeight: 800,
                  letterSpacing: "0.09em",
                  textTransform: "uppercase",
                  color: isDarkMode ? "#8E847C" : "#9A8B7E",
                  padding: "0 10px 8px",
                }}
              >
                Workspace
              </div>
            )}
            {navItems.map((item) => (
              <SideNavItem key={item.id} item={item} />
            ))}
          </nav>

          {/* User section */}
          <div
            style={{
              borderTop: "1px solid rgba(0,0,0,0.06)",
              padding: sidebarExpanded ? "10px 10px" : "10px 6px",
              flexShrink: 0,
            }}
          >
            {/* Profile row */}
            <button
              type="button"
              onClick={() => setActiveTab("account")}
              aria-current={activeTab === "account" ? "page" : undefined}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: sidebarExpanded ? "10px" : "0",
                justifyContent: sidebarExpanded ? "flex-start" : "center",
                background:
                  activeTab === "account" ? ROLE_COLORS[store.role] : "transparent",
                border: "none",
                borderRadius: "10px",
                padding: "8px",
                cursor: "pointer",
                marginBottom: "4px",
                transition: "background 0.15s",
              }}
              onMouseEnter={(e) => {
                if (activeTab !== "account") {
                  e.currentTarget.style.background = isDarkMode
                    ? "rgba(255,255,255,0.06)"
                    : "rgba(0,0,0,0.04)";
                }
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background =
                  activeTab === "account"
                    ? (ROLE_COLORS[store.role] ?? "transparent")
                    : "transparent";
              }}
            >
              <AvatarUpload
                src={
                  avatarSrc || store.currentSessionUser?.avatarUrl || store.studentProfile.avatar
                }
                name={displayName}
                size={32}
                editable={false}
              />
              {sidebarExpanded && (
                <div style={{ flex: 1, minWidth: 0, textAlign: "left" }} title={displayName}>
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: "0.82rem",
                      color: isDarkMode ? "#F7F3EE" : "#1C140E",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {displayName}
                  </div>
                  <div
                    style={{
                      fontSize: "0.69rem",
                      color: isDarkMode ? "#9CA3AF" : "#6B7280",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {roleLabel}
                  </div>
                </div>
              )}
            </button>

            {/* Action buttons row */}
            <div
              style={{
                display: "flex",
                gap: "4px",
                justifyContent: sidebarExpanded ? "flex-start" : "center",
              }}
            >
              {/* Collapse toggle */}
              <button
                type="button"
                onClick={() => setSidebarExpanded(!sidebarExpanded)}
                title={sidebarExpanded ? "Collapse sidebar" : "Expand sidebar"}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: "6px",
                  borderRadius: "8px",
                  color: "#9CA3AF",
                  transition: "all 0.15s",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = "rgba(0,0,0,0.06)";
                  e.currentTarget.style.color = "#374151";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "none";
                  e.currentTarget.style.color = "#9CA3AF";
                }}
              >
                {/* Arrow icon that flips */}
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{
                    transform: sidebarExpanded ? "rotate(0deg)" : "rotate(180deg)",
                    transition: "transform 0.22s",
                  }}
                >
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>

              {sidebarExpanded && (
                <>
                  <button
                    type="button"
                    onClick={toggleTheme}
                    title={isDarkMode ? "Light mode" : "Dark mode"}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      padding: "6px",
                      borderRadius: "8px",
                      color: "#9CA3AF",
                      transition: "all 0.15s",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "rgba(0,0,0,0.06)";
                      e.currentTarget.style.color = "#374151";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "none";
                      e.currentTarget.style.color = "#9CA3AF";
                    }}
                  >
                    {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    title="Sign out"
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      padding: "6px",
                      borderRadius: "8px",
                      color: "#9CA3AF",
                      transition: "all 0.15s",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "rgba(239,68,68,0.08)";
                      e.currentTarget.style.color = "#EF4444";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "none";
                      e.currentTarget.style.color = "#9CA3AF";
                    }}
                  >
                    <LogOut size={15} />
                  </button>
                </>
              )}
            </div>
          </div>
        </aside>

        {/* ════════════════════════════════════════════════════════════
            MAIN CONTENT AREA
            ════════════════════════════════════════════════════════════ */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            minWidth: 0,
          }}
        >
          {/* TOP MINI-BAR */}
          <header
            style={{
              background: "#FFFFFF",
              borderBottom: "1px solid rgba(0,0,0,0.07)",
              padding: "0 16px",
              height: "52px",
              display: "flex",
              alignItems: "center",
              gap: "10px",
              flexShrink: 0,
              boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
            }}
          >
            {/* Mobile logo (hidden on desktop) */}
            <ThemedNeoLogo
              className="mobile-only-logo"
              size="28px"
              color={ROLE_TEXT[store.role] || "var(--theme-color-900)"}
            />

            {/* Page title */}
            <div
              style={{
                flex: 1,
                minWidth: 0,
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <span
                style={{
                  fontWeight: 700,
                  fontSize: "0.95rem",
                  color: "#1C140E",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {currentNavLabel}
              </span>
              <span
                className="topbar-institution-crumb"
                style={{ color: "#D1D5DB", fontSize: "0.8rem", flexShrink: 0 }}
              >
                /
              </span>
              <span
                className="topbar-institution-crumb"
                style={{
                  fontSize: "0.72rem",
                  color: "#9CA3AF",
                  fontWeight: 500,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {store.selectedInstitution?.name ?? "Neo Cash"}
              </span>
            </div>

            {/* Right: actions */}
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              {/* Hidden per user request; flip `false` to `true` to restore the Sandbox button */}
              {false && import.meta.env.DEV && (
                <button
                  type="button"
                  onClick={() => setShowPaymentSandbox(true)}
                  title="Local payment simulation only"
                  aria-label="Open local payment sandbox"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    minHeight: 34,
                    padding: "0 9px",
                    border: "1px solid #e7c9a8",
                    borderRadius: 8,
                    background: "#fff7e6",
                    color: "#8a420e",
                    fontSize: ".72rem",
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  <FlaskConical size={15} /> Sandbox
                </button>
              )}

              {/* Theme (mobile only — desktop has it in sidebar) */}
              <button
                type="button"
                onClick={toggleTheme}
                className="mobile-only-btn"
                style={{
                  background: "rgba(0,0,0,0.04)",
                  border: "none",
                  borderRadius: "50%",
                  width: "34px",
                  height: "34px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                {isDarkMode ? (
                  <Sun size={16} color="var(--theme-color-900)" />
                ) : (
                  <Moon size={16} color="#6B7280" />
                )}
              </button>

              <ThemePaletteSelector />
              <NotificationBell userId={store.currentSessionUser?.id ?? ""} />

              {/* Avatar */}
              <button
                type="button"
                aria-label="Open account and profile screen"
                onClick={() => setActiveTab("account")}
                style={{ background: "none", border: "none", padding: 0, cursor: "pointer" }}
              >
                <AvatarUpload
                  src={
                    avatarSrc || store.currentSessionUser?.avatarUrl || store.studentProfile.avatar
                  }
                  name={displayName}
                  size={34}
                  editable={false}
                />
              </button>
            </div>
          </header>

          {/* PANEL CONTENT */}
          <main style={{ flex: 1, overflow: "hidden", position: "relative" }}>
            <div
              className="hide-scrollbar"
              style={{
                height: "100%",
                overflowY: "auto",
                padding: "24px 28px",
                paddingBottom: "calc(64px * var(--show-bottom-nav, 0))",
              }}
              id="main-scroll"
            >
              {activeTab === "account" ? (
                <AccountProfileScreen
                  displayName={displayName}
                  roleLabel={roleLabel}
                  avatarSrc={avatarSrc || null}
                  onAvatarChange={(url) => setAvatarSrc(url)}
                  onBack={() =>
                    setActiveTab(
                      store.role === "admin"
                        ? "academic"
                        : store.role === "head"
                          ? "students"
                          : "overview",
                    )
                  }
                  onSignOut={onSignOut}
                />
              ) : (
                <>
                  {store.role === "student" && (
                    <StudentPanel
                      activeTab={activeTab}
                      setActiveTab={setActiveTab}
                      onOpenReceipt={(txn) => setReceiptTxn(txn)}
                    />
                  )}
                  {store.role === "admin" && (
                    <AdminPanel activeTab={activeTab} setActiveTab={setActiveTab} />
                  )}
                  {store.role === "head" && (
                    <HeadPanel activeTab={activeTab} setActiveTab={setActiveTab} />
                  )}
                </>
              )}
            </div>
          </main>
        </div>
      </div>

      {receiptTxn && <ReceiptModal transaction={receiptTxn} onClose={() => setReceiptTxn(null)} />}

      {/* ════════════════════════════════════════════════════════════════
          MOBILE BOTTOM NAV BAR (hidden on ≥768px)
          Android 18-inspired: pill indicator, haptic icons, role-colored
          ════════════════════════════════════════════════════════════════ */}
      <nav
        className="mobile-bottom-nav"
        style={{
          position: "fixed",
          bottom: 0,
          left: 0,
          right: 0,
          height: "64px",
          background: "#FFFFFF",
          borderTop: "1px solid rgba(0,0,0,0.08)",
          display: "flex",
          alignItems: "stretch",
          zIndex: 200,
          boxShadow: "0 -2px 16px rgba(0,0,0,0.06)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        }}
      >
        {navItems.slice(0, 4).map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "3px",
                background: "none",
                border: "none",
                cursor: "pointer",
                padding: "6px 4px 4px",
                position: "relative",
                transition: "all 0.15s",
              }}
            >
              {/* Active pill indicator */}
              {isActive && (
                <div
                  style={{
                    position: "absolute",
                    top: "6px",
                    width: "32px",
                    height: "28px",
                    background: ROLE_COLORS[store.role],
                    borderRadius: "14px",
                    zIndex: 0,
                    transition: "all 0.2s ease",
                  }}
                />
              )}
              <div
                style={{
                  position: "relative",
                  zIndex: 1,
                  color: isActive ? ROLE_TEXT[store.role] : "#9CA3AF",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  transition: "color 0.15s",
                  transform: isActive ? "scale(1.1)" : "scale(1)",
                }}
              >
                {item.icon}
                {/* Badge */}
                {(item.badge ?? 0) > 0 && (
                  <div
                    style={{
                      position: "absolute",
                      top: "-4px",
                      right: "-5px",
                      background: "#EF4444",
                      color: "#FFF",
                      fontSize: "0.5rem",
                      fontWeight: 800,
                      width: "14px",
                      height: "14px",
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      border: "1.5px solid #FFF",
                    }}
                  >
                    {item.badge}
                  </div>
                )}
              </div>
              <span
                style={{
                  fontSize: "0.62rem",
                  fontWeight: isActive ? 700 : 400,
                  color: isActive ? ROLE_TEXT[store.role] : "#9CA3AF",
                  transition: "color 0.15s",
                  lineHeight: 1,
                }}
              >
                {item.label}
              </span>
            </button>
          );
        })}

        {/* Profile tab — always last */}
        <button
          type="button"
          onClick={() => setActiveTab("account")}
          aria-current={activeTab === "account" ? "page" : undefined}
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "3px",
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: "6px 4px 4px",
          }}
        >
          {/* Profile avatar circle */}
          <div
            style={{
              width: "24px",
              height: "24px",
              borderRadius: "50%",
              background: ROLE_COLORS[store.role],
              border: `1.5px solid ${ROLE_TEXT[store.role]}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
            }}
          >
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt=""
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              <span style={{ fontSize: "0.65rem", fontWeight: 800, color: ROLE_TEXT[store.role] }}>
                {(displayName ?? "U")[0]?.toUpperCase()}
              </span>
            )}
          </div>
          <span style={{ fontSize: "0.62rem", fontWeight: 400, color: "#9CA3AF", lineHeight: 1 }}>
            Me
          </span>
        </button>
      </nav>

      <FloatingAI />

      {import.meta.env.DEV && showPaymentSandbox && (
        <PaymentSandboxModal onClose={() => setShowPaymentSandbox(false)} />
      )}

      <style>{`
        /* ── RESPONSIVE: hide/show sidebar vs bottom nav ── */
        @media (min-width: 768px) {
          .mobile-bottom-nav { display: none !important; }
          .mobile-only-logo  { display: none !important; }
          .mobile-only-btn   { display: none !important; }
          #main-scroll       { --show-bottom-nav: 0; padding-bottom: 104px !important; padding-left: 28px !important; padding-right: 28px !important; }
          .floating-ai-fab   { bottom: 24px !important; right: 24px !important; width: 54px !important; height: 54px !important; }
        }
        @media (max-width: 767.98px) {
          .desktop-sidebar         { display: none !important; }
          .topbar-institution-crumb { display: none !important; }
          #main-scroll             { --show-bottom-nav: 1; padding-bottom: 148px !important; padding-left: 14px !important; padding-right: 14px !important; }
          .floating-ai-fab         { bottom: calc(78px + env(safe-area-inset-bottom, 0px)) !important; right: 14px !important; width: 52px !important; height: 52px !important; }
        }

        /* ── Animations ── */
        @keyframes slideUp {
          from { transform: translateY(100%); }
          to   { transform: translateY(0); }
        }
        @keyframes bounce {
          0%, 100% { transform: translateY(0); opacity: 0.5; }
          50%       { transform: translateY(-4px); opacity: 1; }
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        .floating-ai-orb.pulse {
          animation: orbPulse 2s ease infinite;
        }
        @keyframes orbPulse {
          0%, 100% { box-shadow: 0 4px 20px rgba(211,84,0,0.5); transform: scale(1); }
          50%       { box-shadow: 0 4px 32px rgba(211,84,0,0.8); transform: scale(1.07); }
        }
        /* Hidden scrollbar as requested */
        #main-scroll {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        #main-scroll::-webkit-scrollbar { 
          display: none; 
        }
        .hide-scrollbar {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        .hide-scrollbar::-webkit-scrollbar {
          display: none;
        }
      `}</style>
    </div>
  );
}
