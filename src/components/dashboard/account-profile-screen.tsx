import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Check,
  Fingerprint,
  LogOut,
  Mail,
  Moon,
  Palette,
  Shield,
  Sun,
} from "lucide-react";

import { AvatarUpload } from "@/components/ui/avatar-upload";
import { StudentAcademicProfileEditor } from "@/components/dashboard/student-academic-profile-editor";
import { StudentIdentityDocumentCard } from "@/components/verification/student-identity-document-card";
import { biometricsSupport, enrollBiometric } from "@/lib/biometrics";
import { useNeoStore } from "@/lib/neo-cash-store";
import { useTheme, type ColorTheme } from "@/lib/theme-provider";
import { deleteMyCredential, listMyCredentials } from "@/lib/webauthn.functions";

const PALETTES: { id: ColorTheme; label: string; colors: string[] }[] = [
  { id: "sunset", label: "Sunset Vibes", colors: ["#EF4444", "#FB923C", "#FBBF24"] },
  { id: "ocean", label: "Ocean Breeze", colors: ["#0D47A1", "#3B82F6", "#22D3EE"] },
  { id: "nature", label: "Nature Tones", colors: ["#1B5E3A", "#4CAF50", "#A7C957"] },
  { id: "royal", label: "Royal Purple", colors: ["#4C1D95", "#7C3AED", "#A78BFA"] },
];

interface AccountProfileScreenProps {
  displayName: string;
  roleLabel: string;
  avatarSrc: string | null;
  onAvatarChange: (url: string) => void;
  onBack: () => void;
  onSignOut: () => void;
}

/** Dedicated in-dashboard screen for account identity, appearance, and session controls. */
export function AccountProfileScreen({
  displayName,
  roleLabel,
  avatarSrc,
  onAvatarChange,
  onBack,
  onSignOut,
}: AccountProfileScreenProps) {
  const [store] = useNeoStore();
  const { theme, toggleTheme, colorTheme, setColorTheme } = useTheme();
  const isDarkMode = theme === "dark";

  const [bioSupport, setBioSupport] = useState<{ webauthn: boolean; platform: boolean } | null>(
    null,
  );
  const [credentials, setCredentials] = useState<
    Array<{
      id: string;
      created_at: string;
      last_used_at: string | null;
      device_type: string | null;
      backed_up?: boolean | null;
      transports?: string[] | null;
    }>
  >([]);
  const [bioBusy, setBioBusy] = useState(false);
  const [removingCredId, setRemovingCredId] = useState<string | null>(null);
  const [bioStatus, setBioStatus] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void biometricsSupport().then((support) => {
      if (active) setBioSupport(support);
    });
    void listMyCredentials()
      .then((rows) => {
        if (active && Array.isArray(rows)) setCredentials(rows);
      })
      .catch(() => {
        // Ignore if session lacks server-side passkey listing
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshCredentials = async () => {
    try {
      const updated = await listMyCredentials();
      if (Array.isArray(updated)) setCredentials(updated);
    } catch {
      // Non-fatal refresh error
    }
  };

  const handleEnrollDevice = async (attachment: "platform" | "any" = "platform") => {
    setBioStatus(null);
    setBioBusy(true);
    const result = await enrollBiometric(attachment);
    setBioBusy(false);
    if (!result.ok) {
      setBioStatus({ tone: "error", message: result.error });
      return;
    }
    setBioStatus({
      tone: "success",
      message:
        "Registered! You can now sign out and use Biometric Login with this device's fingerprint, Face ID, or PIN.",
    });
    await refreshCredentials();
  };

  const handleDeleteCredential = async (credId: string) => {
    setBioStatus(null);
    setRemovingCredId(credId);
    try {
      const res = await deleteMyCredential({ data: { id: credId } });
      if (!res.ok) {
        setBioStatus({ tone: "error", message: res.error });
        return;
      }
      setCredentials((prev) => prev.filter((item) => item.id !== credId));
      setBioStatus({
        tone: "success",
        message: "Passkey removed. You can register a new device anytime.",
      });
    } catch {
      setBioStatus({ tone: "error", message: "Could not remove this passkey. Please retry." });
    } finally {
      setRemovingCredId(null);
    }
  };

  const surfaceBg = isDarkMode ? "#1E1B18" : "#FFFFFF";
  const subtleBg = isDarkMode ? "rgba(255, 255, 255, 0.04)" : "rgba(36, 26, 20, 0.03)";
  const borderCol = isDarkMode ? "rgba(255, 255, 255, 0.1)" : "rgba(196, 154, 108, 0.28)";
  const headingCol = isDarkMode ? "#F7F3EE" : "#1C140E";
  const mutedCol = isDarkMode ? "#A8998A" : "#66564A";
  const institutionName =
    store.selectedInstitution?.name || store.currentSessionUser?.institutionName || "Neo Cash";
  const userEmail = store.currentSessionUser?.email;

  const cardStyle: React.CSSProperties = {
    background: surfaceBg,
    border: `1px solid ${borderCol}`,
    borderRadius: "16px",
    padding: "22px 24px",
    boxShadow: isDarkMode ? "0 8px 24px rgba(0, 0, 0, 0.22)" : "0 4px 18px rgba(36, 26, 20, 0.05)",
  };

  return (
    <div style={{ maxWidth: "820px", margin: "0 auto", display: "grid", gap: "18px" }}>
      {/* Top Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={onBack}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 13px",
              borderRadius: "10px",
              border: `1px solid ${borderCol}`,
              background: surfaceBg,
              color: headingCol,
              fontWeight: 600,
              fontSize: "0.84rem",
              cursor: "pointer",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={15} />
            Back
          </button>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.28rem", fontWeight: 800, color: headingCol }}>
              Account & Profile
            </h1>
            <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: mutedCol }}>
              Manage your profile identity, appearance, and active session
            </p>
          </div>
        </div>
      </div>

      {/* Identity Card */}
      <section style={cardStyle}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "20px",
            flexWrap: "wrap",
          }}
        >
          <AvatarUpload
            src={avatarSrc || store.currentSessionUser?.avatarUrl || store.studentProfile.avatar}
            name={displayName}
            size={84}
            editable={
              store.role !== "student" ||
              store.isOnboarded ||
              store.currentSessionUser?.isVerified === true
            }
            onChanged={onAvatarChange}
          />
          <div style={{ flex: 1, minWidth: "220px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 800, color: headingCol }}>
                {displayName}
              </h2>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "3px 10px",
                  borderRadius: "999px",
                  fontSize: "0.74rem",
                  fontWeight: 700,
                  background: isDarkMode ? "rgba(211, 84, 0, 0.18)" : "rgba(211, 84, 0, 0.1)",
                  color: isDarkMode ? "#FF8C42" : "#D35400",
                }}
              >
                <Shield size={12} />
                {roleLabel}
              </span>
            </div>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "16px",
                marginTop: "10px",
                fontSize: "0.84rem",
                color: mutedCol,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <Building2 size={14} />
                {institutionName}
              </span>
              {userEmail && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <Mail size={14} />
                  {userEmail}
                </span>
              )}
            </div>

            {store.role === "student" && (
              <div
                style={{
                  marginTop: "10px",
                  fontSize: "0.8rem",
                  fontWeight: 600,
                  color: isDarkMode ? "#FF8C42" : "#D35400",
                }}
              >
                ID: {store.currentSessionUser?.studentId || store.studentProfile.studentId} ·{" "}
                {store.currentSessionUser?.department || store.studentProfile.department}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Student Academic Profile Editor (students only) */}
      {store.role === "student" && (
        <section style={cardStyle}>
          <h3 style={{ margin: "0 0 12px", fontSize: "0.98rem", fontWeight: 700, color: headingCol }}>
            Academic Placement
          </h3>
          <StudentAcademicProfileEditor
            userId={store.currentSessionUser?.id ?? ""}
            institutionId={store.currentSessionUser?.institutionId ?? ""}
          />
        </section>
      )}

      {store.role === "student" && (
        <section style={cardStyle}>
          <StudentIdentityDocumentCard userId={store.currentSessionUser?.id ?? ""} />
        </section>
      )}

      {/* Appearance & Theme */}
      <section style={cardStyle}>
        <h3 style={{ margin: "0 0 4px", fontSize: "0.98rem", fontWeight: 700, color: headingCol }}>
          Appearance & Theme
        </h3>
        <p style={{ margin: "0 0 16px", fontSize: "0.82rem", color: mutedCol }}>
          Customize light or dark mode and your dashboard accent palette
        </p>

        <div style={{ display: "grid", gap: "14px" }}>
          {/* Light / Dark mode toggle row */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              padding: "14px 16px",
              borderRadius: "12px",
              background: subtleBg,
              border: `1px solid ${borderCol}`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <div
                style={{
                  width: "38px",
                  height: "38px",
                  borderRadius: "10px",
                  background: isDarkMode ? "rgba(245, 158, 11, 0.14)" : "rgba(36, 26, 20, 0.07)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {isDarkMode ? (
                  <Sun size={18} color="#F59E0B" />
                ) : (
                  <Moon size={18} color="#4B5563" />
                )}
              </div>
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.9rem", color: headingCol }}>
                  {isDarkMode ? "Dark Mode Active" : "Light Mode Active"}
                </div>
                <div style={{ fontSize: "0.78rem", color: mutedCol }}>
                  Switch between light and dark dashboard surfaces
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              style={{
                padding: "8px 14px",
                borderRadius: "9px",
                border: `1px solid ${borderCol}`,
                background: surfaceBg,
                color: headingCol,
                fontWeight: 600,
                fontSize: "0.82rem",
                cursor: "pointer",
              }}
            >
              Switch to {isDarkMode ? "Light" : "Dark"}
            </button>
          </div>

          {/* Color Palette selector */}
          <div
            style={{
              padding: "14px 16px",
              borderRadius: "12px",
              background: subtleBg,
              border: `1px solid ${borderCol}`,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                marginBottom: "12px",
                fontWeight: 600,
                fontSize: "0.88rem",
                color: headingCol,
              }}
            >
              <Palette size={16} />
              Accent Palette
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))",
                gap: "10px",
              }}
            >
              {PALETTES.map((p) => {
                const selected = colorTheme === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setColorTheme(p.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      border: selected
                        ? "1.5px solid #D35400"
                        : `1px solid ${borderCol}`,
                      background: selected
                        ? isDarkMode
                          ? "rgba(211, 84, 0, 0.14)"
                          : "rgba(211, 84, 0, 0.06)"
                        : surfaceBg,
                      color: headingCol,
                      fontWeight: selected ? 700 : 500,
                      fontSize: "0.82rem",
                      cursor: "pointer",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ display: "inline-flex", gap: "3px" }}>
                        {p.colors.map((c) => (
                          <span
                            key={c}
                            style={{
                              width: "10px",
                              height: "10px",
                              borderRadius: "50%",
                              background: c,
                            }}
                          />
                        ))}
                      </span>
                      {p.label}
                    </span>
                    {selected && <Check size={14} color="#D35400" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Biometric & Passkey Security */}
      <section style={cardStyle}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "14px",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: "12px", flex: 1, minWidth: "220px" }}>
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "10px",
                background: isDarkMode ? "rgba(211, 84, 0, 0.16)" : "rgba(211, 84, 0, 0.1)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Fingerprint size={20} color={isDarkMode ? "#FF8C42" : "#D35400"} />
            </div>
            <div>
              <h3 style={{ margin: "0 0 4px", fontSize: "0.98rem", fontWeight: 700, color: headingCol }}>
                Biometric & Passkey Login
              </h3>
              <p style={{ margin: 0, fontSize: "0.82rem", color: mutedCol, lineHeight: 1.5 }}>
                {bioSupport?.webauthn === false
                  ? "This browser does not support WebAuthn passkeys. Use a modern Chrome, Edge, or Safari browser."
                  : bioSupport?.platform === false
                    ? "No built-in fingerprint/Face ID sensor was reported, but you can still register a passkey or phone."
                    : "Register your mobile fingerprint, Face ID, or Windows Hello PIN for passwordless sign-in."}
              </p>
              <p style={{ margin: "6px 0 0", fontSize: "0.75rem", color: mutedCol }}>
                Passkeys are bound to{" "}
                <strong style={{ color: headingCol }}>
                  {typeof window !== "undefined" ? window.location.hostname : "this domain"}
                </strong>
                . Register once on each site/device you sign in from.
              </p>
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={bioBusy || bioSupport?.webauthn === false}
              onClick={() => void handleEnrollDevice("platform")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 16px",
                borderRadius: "10px",
                border: "none",
                background: bioSupport?.webauthn === false ? mutedCol : "#D35400",
                color: "#FFFFFF",
                fontWeight: 600,
                fontSize: "0.86rem",
                cursor: bioBusy || bioSupport?.webauthn === false ? "not-allowed" : "pointer",
                opacity: bioBusy || bioSupport?.webauthn === false ? 0.6 : 1,
              }}
            >
              <Fingerprint size={16} />
              {bioBusy ? "Registering..." : "Register This Device"}
            </button>
            <button
              type="button"
              disabled={bioBusy || bioSupport?.webauthn === false}
              onClick={() => void handleEnrollDevice("any")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "10px 14px",
                borderRadius: "10px",
                border: `1px solid ${borderCol}`,
                background: "transparent",
                color: headingCol,
                fontWeight: 600,
                fontSize: "0.82rem",
                cursor: bioBusy || bioSupport?.webauthn === false ? "not-allowed" : "pointer",
                opacity: bioBusy || bioSupport?.webauthn === false ? 0.6 : 1,
              }}
            >
              Other Passkey / Phone
            </button>
          </div>
        </div>

        {/* Registered Devices List */}
        <div
          style={{
            marginTop: "14px",
            paddingTop: "12px",
            borderTop: `1px solid ${borderCol}`,
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <p style={{ margin: 0, fontSize: "0.78rem", fontWeight: 700, color: headingCol }}>
            {credentials.length > 0
              ? `${credentials.length} registered ${credentials.length === 1 ? "passkey" : "passkeys"}`
              : "No registered passkeys yet"}
          </p>
          {credentials.map((cred) => {
            const addedLabel = new Date(cred.created_at).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            });
            const usedLabel = cred.last_used_at
              ? `Last used ${new Date(cred.last_used_at).toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}`
              : "Never used yet";
            const kindLabel =
              cred.backed_up || cred.device_type === "multiDevice"
                ? "Synced Passkey"
                : "This Device (Biometric)";
            return (
              <div
                key={cred.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  flexWrap: "wrap",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  background: subtleBg,
                  border: `1px solid ${borderCol}`,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <Fingerprint size={16} color={isDarkMode ? "#FF8C42" : "#D35400"} />
                  <div>
                    <div style={{ fontSize: "0.82rem", fontWeight: 700, color: headingCol }}>
                      {kindLabel}
                    </div>
                    <div style={{ fontSize: "0.73rem", color: mutedCol }}>
                      Added {addedLabel} · {usedLabel}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={removingCredId === cred.id}
                  onClick={() => void handleDeleteCredential(cred.id)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: "8px",
                    border: "1px solid rgba(185, 28, 28, 0.3)",
                    background: "rgba(185, 28, 28, 0.08)",
                    color: isDarkMode ? "#F87171" : "#B91C1C",
                    fontSize: "0.76rem",
                    fontWeight: 700,
                    cursor: removingCredId === cred.id ? "wait" : "pointer",
                  }}
                >
                  {removingCredId === cred.id ? "Removing…" : "Remove"}
                </button>
              </div>
            );
          })}
        </div>

        {bioStatus && (
          <div
            role="status"
            style={{
              marginTop: "12px",
              padding: "10px 12px",
              borderRadius: "10px",
              fontSize: "0.82rem",
              fontWeight: 600,
              background:
                bioStatus.tone === "success"
                  ? isDarkMode
                    ? "rgba(16, 185, 129, 0.14)"
                    : "rgba(16, 185, 129, 0.1)"
                  : isDarkMode
                    ? "rgba(239, 68, 68, 0.14)"
                    : "rgba(220, 38, 38, 0.08)",
              color:
                bioStatus.tone === "success"
                  ? isDarkMode
                    ? "#34D399"
                    : "#047857"
                  : isDarkMode
                    ? "#F87171"
                    : "#B91C1C",
            }}
          >
            {bioStatus.message}
          </div>
        )}
      </section>

      {/* Session & Sign Out */}
      <section style={cardStyle}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "14px",
          }}
        >
          <div>
            <h3 style={{ margin: "0 0 4px", fontSize: "0.98rem", fontWeight: 700, color: headingCol }}>
              Session
            </h3>
            <p style={{ margin: 0, fontSize: "0.82rem", color: mutedCol }}>
              End your current authenticated session on this device
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 18px",
              borderRadius: "10px",
              border: isDarkMode
                ? "1px solid rgba(239, 68, 68, 0.35)"
                : "1px solid rgba(220, 38, 38, 0.28)",
              background: isDarkMode ? "rgba(239, 68, 68, 0.12)" : "rgba(220, 38, 38, 0.08)",
              color: isDarkMode ? "#F87171" : "#B91C1C",
              fontWeight: 600,
              fontSize: "0.88rem",
              cursor: "pointer",
            }}
          >
            <LogOut size={16} />
            Sign Out
          </button>
        </div>
      </section>
    </div>
  );
}
