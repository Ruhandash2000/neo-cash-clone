import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Building2,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  Mail,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import {
  activateInstitution,
  getInstitutionStaffOverview,
  inviteStaffAccount,
} from "@/lib/provisioning.functions";
import type { InstitutionStaffOverviewRow, StaffSlotRole } from "@/lib/institution-staff";

type InviteDraft = { fullName: string; email: string };

const roleLabel: Record<StaffSlotRole, string> = {
  admin: "Institution Admin",
  head: "Institution Head",
};

export function ProvisionerPanel({ onSignOut }: { onSignOut: () => void }) {
  const [institutions, setInstitutions] = useState<InstitutionStaffOverviewRow[]>([]);
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, InviteDraft>>({});
  const [recentIds, setRecentIds] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await getInstitutionStaffOverview();
      setInstitutions(result);
    } catch {
      setError("Institution staff status could not be loaded. Retry or check your connection.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const filteredInstitutions = useMemo(() => {
    const value = query.trim().toLocaleLowerCase();
    if (!value) return institutions;
    return institutions.filter((institution) =>
      [institution.name, institution.type, institution.location ?? ""]
        .join(" ")
        .toLocaleLowerCase()
        .includes(value),
    );
  }, [institutions, query]);

  const setDraft = (key: string, field: keyof InviteDraft, value: string) => {
    setDrafts((current) => ({
      ...current,
      [key]: {
        fullName: current[key]?.fullName ?? "",
        email: current[key]?.email ?? "",
        [field]: value,
      },
    }));
  };

  const submitInvite = async (
    event: FormEvent<HTMLFormElement>,
    institution: InstitutionStaffOverviewRow,
    role: StaffSlotRole,
  ) => {
    event.preventDefault();
    const key = `${institution.id}:${role}`;
    const draft = drafts[key];
    if (!draft) return;
    setBusyKey(key);
    try {
      const result = await inviteStaffAccount({
        data: {
          email: draft.email,
          fullName: draft.fullName,
          role,
          institutionId: institution.id,
        },
      });
      if (result.userId) setRecentIds((current) => ({ ...current, [key]: result.userId }));
      setDrafts((current) => ({ ...current, [key]: { fullName: "", email: "" } }));
      toast.success(`${roleLabel[role]} invitation sent to ${draft.email.trim()}.`);
      await refresh();
    } catch (inviteError) {
      toast.error(
        inviteError instanceof Error ? inviteError.message : "Invitation could not be sent.",
      );
    } finally {
      setBusyKey(null);
    }
  };

  const activate = async (institution: InstitutionStaffOverviewRow) => {
    setBusyKey(`${institution.id}:activate`);
    try {
      await activateInstitution({ data: { institutionId: institution.id } });
      toast.success(`${institution.name} is active.`);
      await refresh();
    } catch (activationError) {
      toast.error(
        activationError instanceof Error
          ? activationError.message
          : "Institution could not be activated yet.",
      );
    } finally {
      setBusyKey(null);
    }
  };

  const activeCount = institutions.filter((institution) => institution.isActive).length;
  const invitedCount = institutions.reduce(
    (count, institution) =>
      count +
      Number(institution.admin.status === "invited") +
      Number(institution.head.status === "invited"),
    0,
  );

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#FFF7E6",
        color: "#241A14",
        padding: "32px 20px 56px",
      }}
    >
      <div style={{ maxWidth: 1120, margin: "0 auto" }}>
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 16,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div>
            <p
              style={{
                color: "#D35400",
                fontWeight: 800,
                letterSpacing: ".08em",
                margin: "0 0 8px",
                textTransform: "uppercase",
                fontSize: 12,
              }}
            >
              Platform Provisioning
            </p>
            <h1 style={{ margin: 0, fontSize: "clamp(26px, 4vw, 36px)" }}>
              Institution staff setup
            </h1>
            <p style={{ margin: "8px 0 0", color: "#66564A", maxWidth: 700, lineHeight: 1.55 }}>
              Invite one real Admin and one real Head for each institution. Staff accept through
              their email and set their own password.
            </p>
          </div>
          <button type="button" onClick={onSignOut} style={secondaryButtonStyle}>
            Sign out
          </button>
        </header>

        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))",
            gap: 12,
            margin: "24px 0",
          }}
        >
          <SummaryCard label="Institutions" value={institutions.length} />
          <SummaryCard label="Active" value={activeCount} />
          <SummaryCard label="Invitations waiting" value={invitedCount} />
        </section>

        <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search institution, type, or location"
            aria-label="Search institutions"
            style={{ ...inputStyle, flex: "1 1 280px" }}
          />
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            style={secondaryButtonStyle}
          >
            <RefreshCw size={15} /> Refresh
          </button>
        </div>

        {error && (
          <div role="alert" style={{ ...noticeStyle, borderColor: "#DC2626", color: "#991B1B" }}>
            <CircleAlert size={18} /> {error}
            <button type="button" onClick={() => void refresh()} style={linkButtonStyle}>
              Retry
            </button>
          </div>
        )}

        {loading && institutions.length === 0 ? (
          <div style={noticeStyle}>
            <LoaderCircle size={18} className="animate-spin" /> Loading institution roster…
          </div>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            {filteredInstitutions.map((institution) => {
              const ready =
                institution.admin.status === "assigned" && institution.head.status === "assigned";
              return (
                <article key={institution.id} style={cardStyle}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 16,
                      flexWrap: "wrap",
                      alignItems: "start",
                    }}
                  >
                    <div style={{ display: "flex", gap: 12, alignItems: "start" }}>
                      <span style={iconBoxStyle}>
                        <Building2 size={19} />
                      </span>
                      <div>
                        <h2 style={{ margin: 0, fontSize: 19 }}>{institution.name}</h2>
                        <p style={{ color: "#66564A", margin: "5px 0 0", fontSize: 13 }}>
                          {[institution.type, institution.location].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                    </div>
                    <span style={institution.isActive ? activeBadgeStyle : inactiveBadgeStyle}>
                      {institution.isActive ? "Active" : "Awaiting staff setup"}
                    </span>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))",
                      gap: 12,
                      marginTop: 18,
                    }}
                  >
                    {([institution.admin, institution.head] as const).map((slot) => {
                      const key = `${institution.id}:${slot.role}`;
                      const draft = drafts[key] ?? { fullName: "", email: "" };
                      return (
                        <section key={slot.role} style={slotStyle}>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              gap: 8,
                              alignItems: "center",
                            }}
                          >
                            <h3 style={{ margin: 0, fontSize: 15 }}>{roleLabel[slot.role]}</h3>
                            <span style={slotBadgeStyle(slot.status)}>{slot.status}</span>
                          </div>
                          {slot.status === "open" ? (
                            <form
                              onSubmit={(event) => void submitInvite(event, institution, slot.role)}
                              style={{ display: "grid", gap: 8, marginTop: 12 }}
                            >
                              <input
                                required
                                minLength={2}
                                maxLength={120}
                                value={draft.fullName}
                                onChange={(event) => setDraft(key, "fullName", event.target.value)}
                                placeholder="Staff full name"
                                aria-label={`${roleLabel[slot.role]} full name`}
                                style={inputStyle}
                              />
                              <input
                                required
                                type="email"
                                maxLength={254}
                                value={draft.email}
                                onChange={(event) => setDraft(key, "email", event.target.value)}
                                placeholder="Staff email address"
                                aria-label={`${roleLabel[slot.role]} email`}
                                style={inputStyle}
                              />
                              <button
                                type="submit"
                                disabled={busyKey === key}
                                style={primaryButtonStyle}
                              >
                                {busyKey === key ? (
                                  "Sending invitation…"
                                ) : (
                                  <>
                                    <Mail size={15} /> Send secure invitation
                                  </>
                                )}
                              </button>
                            </form>
                          ) : (
                            <div
                              style={{
                                marginTop: 12,
                                color: "#66564A",
                                fontSize: 13,
                                lineHeight: 1.6,
                              }}
                            >
                              {slot.fullName && (
                                <div>
                                  <strong>{slot.fullName}</strong>
                                </div>
                              )}
                              {slot.email && <div>{slot.email}</div>}
                              {(slot.userId || recentIds[key]) && (
                                <div style={{ wordBreak: "break-all" }}>
                                  Auth user ID: {slot.userId || recentIds[key]}
                                </div>
                              )}
                              {slot.status === "invited" && slot.expiresAt && (
                                <div>
                                  Invitation expires {new Date(slot.expiresAt).toLocaleDateString()}
                                  .
                                </div>
                              )}
                              {slot.status === "assigned" && (
                                <div
                                  style={{
                                    display: "flex",
                                    gap: 6,
                                    alignItems: "center",
                                    color: "#166534",
                                  }}
                                >
                                  <CheckCircle2 size={15} /> Staff account accepted
                                </div>
                              )}
                              {slot.status === "conflict" && (
                                <div role="alert" style={{ color: "#991B1B" }}>
                                  Multiple records found. Resolve these records before activating.
                                </div>
                              )}
                              {slot.status === "invited" && (
                                <div>
                                  Waiting for the recipient to accept and set their password.
                                </div>
                              )}
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>

                  {!institution.isActive && (
                    <div style={{ display: "flex", justifyContent: "end", marginTop: 14 }}>
                      <button
                        type="button"
                        disabled={!ready || busyKey === `${institution.id}:activate`}
                        onClick={() => void activate(institution)}
                        style={ready ? primaryButtonStyle : disabledButtonStyle}
                        title={
                          ready
                            ? "Activate after both staff accounts accept"
                            : "Both invitations must be accepted first"
                        }
                      >
                        {busyKey === `${institution.id}:activate` ? (
                          "Activating…"
                        ) : (
                          <>
                            <ShieldCheck size={15} /> Activate institution
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
            {!loading && filteredInstitutions.length === 0 && (
              <div style={noticeStyle}>No institutions match that search.</div>
            )}
          </div>
        )}

        <p style={{ color: "#66564A", fontSize: 12, lineHeight: 1.6, marginTop: 22 }}>
          Passwords are never created or stored here. Supabase sends each invitation to the email
          entered above; the recipient chooses a password after accepting.
        </p>
      </div>
    </main>
  );
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ ...cardStyle, padding: 16 }}>
      <div style={{ color: "#66564A", fontSize: 13 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 800, marginTop: 4 }}>{value}</div>
    </div>
  );
}

function slotBadgeStyle(
  status: InstitutionStaffOverviewRow["admin"]["status"],
): React.CSSProperties {
  const color =
    status === "assigned"
      ? "#166534"
      : status === "invited"
        ? "#92400E"
        : status === "conflict"
          ? "#991B1B"
          : "#66564A";
  const background =
    status === "assigned"
      ? "#DCFCE7"
      : status === "invited"
        ? "#FEF3C7"
        : status === "conflict"
          ? "#FEE2E2"
          : "#F3F0EB";
  return {
    background,
    color,
    borderRadius: 999,
    padding: "4px 9px",
    fontSize: 11,
    fontWeight: 800,
    textTransform: "capitalize",
  };
}

const cardStyle: React.CSSProperties = {
  background: "#FFFFFF",
  border: "1px solid rgba(196,154,108,.35)",
  borderRadius: 16,
  padding: 18,
  boxShadow: "0 8px 24px rgba(36,26,20,.05)",
};
const slotStyle: React.CSSProperties = {
  background: "#FDF9F3",
  border: "1px solid rgba(196,154,108,.28)",
  borderRadius: 12,
  padding: 13,
};
const inputStyle: React.CSSProperties = {
  minHeight: 42,
  border: "1px solid #D8C8B5",
  borderRadius: 9,
  background: "#FFFFFF",
  color: "#241A14",
  padding: "9px 11px",
  font: "inherit",
  fontSize: 14,
};
const primaryButtonStyle: React.CSSProperties = {
  minHeight: 42,
  border: 0,
  borderRadius: 9,
  background: "#D35400",
  color: "#FFFFFF",
  fontWeight: 800,
  padding: "10px 14px",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 7,
};
const secondaryButtonStyle: React.CSSProperties = {
  minHeight: 40,
  border: "1px solid #C49A6C",
  borderRadius: 9,
  background: "#FFFFFF",
  color: "#241A14",
  fontWeight: 700,
  padding: "9px 13px",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 7,
};
const disabledButtonStyle: React.CSSProperties = {
  ...primaryButtonStyle,
  background: "#B9A99A",
  cursor: "not-allowed",
};
const iconBoxStyle: React.CSSProperties = {
  width: 38,
  height: 38,
  borderRadius: 11,
  background: "#FFF0E5",
  color: "#D35400",
  display: "grid",
  placeItems: "center",
  flex: "0 0 auto",
};
const activeBadgeStyle: React.CSSProperties = {
  borderRadius: 999,
  background: "#DCFCE7",
  color: "#166534",
  fontSize: 12,
  fontWeight: 800,
  padding: "6px 10px",
};
const inactiveBadgeStyle: React.CSSProperties = {
  borderRadius: 999,
  background: "#FEF3C7",
  color: "#92400E",
  fontSize: 12,
  fontWeight: 800,
  padding: "6px 10px",
};
const noticeStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 9,
  background: "#FFFFFF",
  border: "1px solid rgba(196,154,108,.35)",
  borderRadius: 12,
  padding: 14,
  color: "#66564A",
};
const linkButtonStyle: React.CSSProperties = {
  border: 0,
  background: "transparent",
  color: "#D35400",
  fontWeight: 800,
  cursor: "pointer",
};
