/**
 * Neo Cash AI — Institution Setup + Student Verification
 * Flow: Google Login → Institution Search → Registration Number → Admin Review
 *
 * Color theme: Autumn palette shared with the dashboards.
 */
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getSafeAdmissionSubmissionError } from "@/lib/admission-errors";

// ─── Comprehensive Bangladesh Institution List ───────────────────────────────
const BD_INSTITUTIONS = [
  // Dhaka Division - Universities
  {
    id: "dhaka-university",
    name: "University of Dhaka",
    location: "Dhaka, Dhaka Division",
    type: "University",
  },
  {
    id: "buet",
    name: "Bangladesh University of Engineering & Technology",
    location: "Dhaka, Dhaka Division",
    type: "University",
  },
  { id: "brac-university", name: "BRAC University", location: "Dhaka, ঢাকা", type: "University" },
  {
    id: "nsu",
    name: "North South University",
    location: "Dhaka, Dhaka Division",
    type: "University",
  },
  {
    id: "aust",
    name: "Ahsanullah University of Science & Technology",
    location: "Dhaka, Dhaka Division",
    type: "University",
  },
  {
    id: "iub",
    name: "Independent University Bangladesh",
    location: "Dhaka, Dhaka Division",
    type: "University",
  },
  {
    id: "diu",
    name: "Daffodil International University",
    location: "Dhaka, ঢাকা",
    type: "University",
  },
  {
    id: "east-west",
    name: "East West University",
    location: "Dhaka, Dhaka Division",
    type: "University",
  },
  {
    id: "aiub",
    name: "American International University Bangladesh",
    location: "Dhaka, Dhaka Division",
    type: "University",
  },
  {
    id: "stamford",
    name: "Stamford University Bangladesh",
    location: "Dhaka, Dhaka Division",
    type: "University",
  },
  {
    id: "duet",
    name: "Dhaka University of Engineering & Technology",
    location: "Gazipur, Dhaka Division",
    type: "University",
  },
  {
    id: "dhaka-international",
    name: "Dhaka International University",
    location: "Dhaka, Dhaka Division",
    type: "University",
  },
  // Dhaka Division - Colleges
  {
    id: "dhaka-city-college",
    name: "Dhaka City College",
    location: "Dhaka, Dhaka Division",
    type: "College",
  },
  { id: "dhaka-college", name: "Dhaka College", location: "ঢাকা, Dhaka Division", type: "College" },
  {
    id: "dhaka-model-degree",
    name: "Dhaka Model Degree College",
    location: "Dhaka, Dhaka Division",
    type: "College",
  },
  {
    id: "dn-degree",
    name: "D N Degree College (ডি এন ডিগ্রি কেলজ)",
    location: "রাণীশংকেল",
    type: "College",
  },
  {
    id: "mirpur-mdc",
    name: "মিরপুর ডেভেলপমেন্ট কমিটি (এম.ডি.পি) মডেল স্কুল অ্যান্ড কলেজ",
    location: "ঢাকা, ঢাকা বিভাগ",
    type: "College",
  },
  {
    id: "pfda-vocational",
    name: "P F D A Vocational Training Centre",
    location: "Dhaka",
    type: "College",
  },
  {
    id: "rajuk-college",
    name: "Rajuk Uttara Model College",
    location: "Dhaka, Dhaka Division",
    type: "College",
  },
  {
    id: "milestone-college",
    name: "Milestone College",
    location: "Dhaka, Dhaka Division",
    type: "College",
  },
  {
    id: "govt-shahid-suhrawardy",
    name: "Government Shahid Suhrawardy College, Dhaka",
    location: "Dhaka",
    type: "College",
  },
  // Chittagong Division
  {
    id: "chittagong-university",
    name: "University of Chittagong",
    location: "Chittagong, Chittagong Division",
    type: "University",
  },
  {
    id: "cuet",
    name: "Chittagong University of Engineering & Technology",
    location: "Chittagong, Chittagong Division",
    type: "University",
  },
  {
    id: "premier-university",
    name: "Premier University",
    location: "Chittagong, Chittagong Division",
    type: "University",
  },
  // Rajshahi Division
  {
    id: "rajshahi-university",
    name: "University of Rajshahi",
    location: "Rajshahi, Rajshahi Division",
    type: "University",
  },
  {
    id: "ruet",
    name: "Rajshahi University of Engineering & Technology",
    location: "Rajshahi, Rajshahi Division",
    type: "University",
  },
  // Khulna Division
  {
    id: "khulna-university",
    name: "Khulna University",
    location: "Khulna, Khulna Division",
    type: "University",
  },
  {
    id: "kuet",
    name: "Khulna University of Engineering & Technology",
    location: "Khulna, Khulna Division",
    type: "University",
  },
  // Polytechnic
  {
    id: "dhaka-polytechnic",
    name: "Dhaka Polytechnic Institute",
    location: "Dhaka, C",
    type: "Polytechnic",
  },
  {
    id: "dinajpur-polytechnic",
    name: "Dinajpur Polytechnic Institute",
    location: "Dinajpur, Rangpur Division",
    type: "Polytechnic",
  },
  // Schools
  {
    id: "viqarunnisa",
    name: "Viqarunnisa Noon School & College",
    location: "Dhaka, Dhaka Division",
    type: "School",
  },
  {
    id: "motijheel-girls",
    name: "Motijheel Govt. Girls High School",
    location: "Dhaka, Dhaka Division",
    type: "School",
  },
  {
    id: "scholastica",
    name: "Scholastica School",
    location: "Dhaka, Dhaka Division",
    type: "School",
  },
  { id: "sunnydale", name: "Sunnydale School", location: "Dhaka, Dhaka Division", type: "School" },
];

type Step = "form" | "verifying" | "done" | "pending_verification";
type InstitutionOption = { id: string; name: string; location: string; type: string };

export const Route = createFileRoute("/institution-setup")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Verify Your Student Status — Neo Cash AI" },
      { name: "description", content: "Confirm your enrollment to access Neo Cash AI." },
    ],
  }),
  component: InstitutionSetupPage,
});

function InstitutionSetupPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("form");
  const [userId, setUserId] = useState<string | null>(null);
  const [institutions, setInstitutions] = useState<InstitutionOption[]>([]);
  const [institutionsLoading, setInstitutionsLoading] = useState(true);
  const [institutionsError, setInstitutionsError] = useState("");
  const [schoolQuery, setSchoolQuery] = useState("");
  const [schoolOpen, setSchoolOpen] = useState(false);
  const [selectedSchool, setSelectedSchool] = useState<InstitutionOption | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [studentId, setStudentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const schoolRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const loadInstitutions = async () => {
      setInstitutionsLoading(true);
      setInstitutionsError("");
      const { data, error: queryError } = await supabase
        .from("institutions")
        .select("id, name, location, type")
        .eq("is_active", true)
        .order("name");

      if (cancelled) return;
      if (queryError) {
        setInstitutionsError("We couldn't load the institution list. Check your connection and retry.");
        setInstitutions([]);
      } else {
        setInstitutions(
          (data ?? []).map((institution) => ({
            id: institution.id,
            name: institution.name,
            location: institution.location ?? "Bangladesh",
            type: institution.type,
          })),
        );
      }
      setInstitutionsLoading(false);
    };

    void loadInstitutions();
    return () => {
      cancelled = true;
    };
  }, []);

  // Pre-fill email from Google OAuth and verify existing profile status
  useEffect(() => {
    let cancelled = false;
    supabase.auth.getUser().then(async ({ data }) => {
      if (cancelled) return;
      if (!data.user) {
        void navigate({ to: "/", search: { login: true } });
        return;
      }
      setUserId(data.user.id);
      if (data.user.email) setEmail(data.user.email);
      // Pre-fill name from Google - use any cast for index-signature metadata
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const meta = data.user.user_metadata as any;
      if (meta?.full_name) {
        const parts = String(meta.full_name).split(" ");
        setFirstName(parts[0] ?? "");
        setLastName(parts.slice(1).join(" ") ?? "");
      } else if (meta?.name) {
        const parts = String(meta.name).split(" ");
        setFirstName(parts[0] ?? "");
        setLastName(parts.slice(1).join(" ") ?? "");
      }

      // Check existing profile state to avoid re-submitting
      const { data: profile } = await supabase
        .from("profiles")
        .select(
          "admission_status, institution_id, student_id, full_name, onboarding_completed, admission_submitted_at",
        )
        .eq("id", data.user.id)
        .maybeSingle();

      if (cancelled || !profile) return;

      if (profile.admission_status === "approved") {
        void navigate({ to: "/dashboard" });
        return;
      }

      if (
        profile.admission_status === "pending" &&
        profile.institution_id &&
        profile.admission_submitted_at
      ) {
        setStep("pending_verification");
        if (profile.student_id) setStudentId(profile.student_id);
        const { data: inst } = await supabase
          .from("institutions")
          .select("id, name, location, type")
          .eq("id", profile.institution_id)
          .maybeSingle();
        if (inst && !cancelled) {
          setSelectedSchool({
            id: inst.id,
            name: inst.name,
            location: inst.location ?? "",
            type: inst.type,
          });
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [navigate]);

  // Real-time listener for live admission approval / rejection
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`student-admission-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const notif = payload.new as { type?: string } | undefined;
          if (notif?.type === "admission_approved") {
            setStep("done");
          } else if (notif?.type === "admission_rejected") {
            setError(
              "Your admission request was rejected by the institution. Please review your details and re-apply.",
            );
            setStep("form");
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  // Close school dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (schoolRef.current && !schoolRef.current.contains(e.target as Node)) setSchoolOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const normalizedSchoolQuery = schoolQuery.trim().toLowerCase();
  const matchingSchools = institutions.filter(
    (s) =>
      normalizedSchoolQuery === "" ||
      s.name.toLowerCase().includes(normalizedSchoolQuery) ||
      s.id.toLowerCase().includes(normalizedSchoolQuery) ||
      s.location.toLowerCase().includes(normalizedSchoolQuery) ||
      s.type.toLowerCase().includes(normalizedSchoolQuery),
  );
  const filteredSchools = matchingSchools.slice(0, 60);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!selectedSchool) {
      setError("Please select a school.");
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      setError("Full name is required.");
      return;
    }
    if (!studentId.trim()) {
      setError("Student ID is required.");
      return;
    }
    if (!email.trim()) {
      setError("Email address is required.");
      return;
    }
    setBusy(true);
    setStep("verifying");
    try {
      type SubmitAdmissionRpc = {
        rpc: (
          fn: "submit_admission_request",
          args: { p_institution_id: string; p_student_id: string; p_full_name: string },
        ) => Promise<{ data: { success?: boolean; status?: string } | null; error: unknown }>;
      };

      const { data, error: rpcError } = await (supabase as unknown as SubmitAdmissionRpc).rpc(
        "submit_admission_request",
        {
          p_institution_id: selectedSchool.id,
          p_student_id: studentId.trim(),
          p_full_name: `${firstName.trim()} ${lastName.trim()}`,
        },
      );

      if (rpcError) {
        const errorValue = rpcError as { message?: unknown; code?: unknown };
        const message =
          typeof errorValue.message === "string" ? errorValue.message : "An unknown RPC error occurred";
        if (message.includes("You are already approved")) {
          void navigate({ to: "/dashboard" });
          return;
        }
        if (message.includes("already pending review")) {
          setStep("pending_verification");
          return;
        }
        const error = new Error(message) as Error & { code?: string };
        if (typeof errorValue.code === "string") error.code = errorValue.code;
        throw error;
      }

      // Every new application must wait for the selected institution's admin.
      const res = data as { success?: boolean; status?: string } | null;
      if (res?.status === "pending") {
        setStep("pending_verification");
      } else {
        throw new Error("The application response was invalid. Please retry.");
      }
    } catch (err: unknown) {
      console.error("[AdmissionSubmit] Submission failed:", err);
      setStep("form");
      const rawMessage = err instanceof Error ? err.message : "";
      const errorCode =
        typeof err === "object" && err !== null && "code" in err && typeof err.code === "string"
          ? err.code
          : undefined;
      setError(getSafeAdmissionSubmissionError(rawMessage, errorCode));
    } finally {
      setBusy(false);
    }
  };

  const PURPLE = "#D35400";

  return (
    <div
      style={{
        minHeight: "100dvh",
        background: "#FFF7E6",
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
        color: "#111827",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap');
        * { box-sizing: border-box; }
        .verify-input { width: 100%; padding: 10px 12px; border: 1.5px solid #D1D5DB; border-radius: 6px; font-size: 0.92rem; font-family: inherit; color: #111827; background: #fff; transition: border-color 0.15s; }
        .verify-input:focus { outline: none; border-color: ${PURPLE}; box-shadow: 0 0 0 3px rgba(211,84,0,0.12); }
        .verify-input::placeholder { color: #9CA3AF; }
        .school-item { padding: 12px 16px; cursor: pointer; border-bottom: 1px solid #F3F4F6; transition: background 0.1s; }
        .school-item:hover { background: #F5F3FF; }
        .school-item:last-child { border-bottom: none; }
        .step-check { display: flex; gap: 12px; align-items: flex-start; margin-bottom: 14px; font-size: 0.88rem; color: #374151; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes check-pop { 0% { transform: scale(0); } 60% { transform: scale(1.2); } 100% { transform: scale(1); } }
        @keyframes slide-up { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        select.verify-input { appearance: none; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%239CA3AF' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 12px center; padding-right: 36px; }
      `}</style>

      {/* Header */}
      <div
        style={{
          padding: "16px 24px",
          display: "flex",
          justifyContent: "center",
          borderBottom: "1px solid #E5E7EB",
          background: "#fff",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <img 
            src="/neo-logo-new.png" 
            alt="Neo Logo" 
            style={{
              height: "32px",
              width: "auto",
            }}
          />
        </div>
      </div>

      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "32px 16px 48px",
        }}
      >
        <div
          style={{
            background: "#fff",
            borderRadius: "12px",
            border: "1px solid #E5E7EB",
            boxShadow: "0 1px 3px rgba(0,0,0,0.08), 0 8px 32px rgba(0,0,0,0.04)",
            width: "100%",
            maxWidth: "480px",
            animation: "slide-up 0.3s ease forwards",
          }}
        >
          {/* ── STEP: verifying ── */}
          {step === "verifying" && (
            <div style={{ padding: "48px 40px", textAlign: "center" }}>
              <div
                style={{
                  width: "56px",
                  height: "56px",
                  border: `3px solid rgba(124,58,237,0.2)`,
                  borderTopColor: PURPLE,
                  borderRadius: "50%",
                  animation: "spin 0.8s linear infinite",
                  margin: "0 auto 24px",
                }}
              />
              <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 8px" }}>
                Verifying your status…
              </h2>
              <p style={{ color: "#6B7280", fontSize: "0.88rem", margin: 0 }}>
                Confirming your enrollment at {selectedSchool?.name}
              </p>
            </div>
          )}

          {/* ── STEP: pending_verification ── */}
          {step === "pending_verification" && (
            <div style={{ textAlign: "center", padding: "44px 36px" }}>
              <div
                style={{
                  width: "68px",
                  height: "68px",
                  background: "rgba(211, 84, 0, 0.1)",
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 20px",
                  color: PURPLE,
                }}
              >
                <CheckCircle2 size={32} />
              </div>
              <h2
                style={{
                  fontSize: "1.4rem",
                  fontWeight: 700,
                  color: "#241A14",
                  margin: "0 0 10px",
                  letterSpacing: "-0.01em",
                }}
              >
                Verification Pending
              </h2>
              <p
                style={{
                  fontSize: "0.92rem",
                  color: "#4B5563",
                  lineHeight: 1.6,
                  maxWidth: "360px",
                  margin: "0 auto 24px",
                }}
              >
                Your admission request has been sent to{" "}
                <strong style={{ color: "#241A14" }}>{selectedSchool?.name}</strong>. You will be
                able to access the dashboard once your admin approves it.
              </p>
              <button
                type="button"
                onClick={() => window.location.assign("/dashboard")}
                style={{
                  width: "100%",
                  padding: "12px 20px",
                  border: "none",
                  borderRadius: "8px",
                  background: PURPLE,
                  color: "#fff",
                  fontWeight: 600,
                  fontSize: "0.95rem",
                  cursor: "pointer",
                  fontFamily: "inherit",
                  boxShadow: "0 1px 2px rgba(211, 84, 0, 0.25)",
                }}
              >
                View application status
              </button>
            </div>
          )}

          {step === "done" && (
            <div style={{ padding: "48px 40px", textAlign: "center" }}>
              <div
                style={{
                  width: "64px",
                  height: "64px",
                  borderRadius: "50%",
                  background: "#D1FAE5",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 24px",
                  animation: "check-pop 0.4s ease forwards",
                }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M5 13l4 4L19 7"
                    stroke="#059669"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <h2 style={{ fontSize: "1.2rem", fontWeight: 700, margin: "0 0 8px" }}>Verified!</h2>
              <p style={{ color: "#6B7280", fontSize: "0.88rem", margin: "0 0 28px" }}>
                Your student status at <strong>{selectedSchool?.name}</strong> has been confirmed.
              </p>
              <button
                onClick={() => void navigate({ to: "/dashboard", search: {} })}
                style={{
                  width: "100%",
                  padding: "12px",
                  background: PURPLE,
                  color: "#fff",
                  border: "none",
                  borderRadius: "8px",
                  fontSize: "0.95rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                Go to Dashboard →
              </button>
            </div>
          )}

          {/* ── STEP: form ── */}
          {step === "form" && (
            <form onSubmit={(e) => void handleVerify(e)}>
              {/* Form header */}
              <div style={{ padding: "32px 36px 0" }}>
                <h1
                  style={{
                    fontSize: "1.25rem",
                    fontWeight: 700,
                    margin: "0 0 4px",
                    color: "#111827",
                  }}
                >
                  Verify your student status
                </h1>
                <p style={{ fontSize: "0.85rem", color: "#6B7280", margin: "0 0 4px" }}>
                  Confirm that you're enrolled at an institution of higher education
                </p>
                <button
                  type="button"
                  style={{
                    background: "none",
                    border: "none",
                    color: PURPLE,
                    fontSize: "0.82rem",
                    cursor: "pointer",
                    padding: 0,
                    fontFamily: "inherit",
                  }}
                >
                  How does verifying work?
                </button>
              </div>

              <div style={{ padding: "4px 36px" }}>
                <p style={{ fontSize: "0.8rem", color: PURPLE, margin: "16px 0 0" }}>
                  * Required information
                </p>

                {/* Role is hardcoded to student for now */}

                {/* Institution search */}
                <div style={{ marginBottom: "6px" }}>
                  <label
                    style={{
                      display: "block",
                      fontSize: "0.85rem",
                      fontWeight: 500,
                      color: "#374151",
                      marginBottom: "6px",
                    }}
                  >
                    Institution *
                  </label>
                  {selectedSchool ? (
                    <div
                      style={{
                        border: `1.5px solid ${PURPLE}`,
                        borderRadius: "6px",
                        padding: "10px 12px",
                        background: "#F5F3FF",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.9rem", color: "#111827" }}>
                          {selectedSchool.name}
                        </div>
                        <div style={{ fontSize: "0.78rem", color: "#6B7280" }}>
                          {selectedSchool.location}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSchool(null);
                          setSchoolQuery("");
                        }}
                        style={{
                          background: "none",
                          border: "none",
                          cursor: "pointer",
                          color: "#6B7280",
                          fontSize: "16px",
                          padding: "4px",
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div ref={schoolRef} style={{ position: "relative" }}>
                      <input
                        className="verify-input"
                        type="text"
                        placeholder="Search your university, college, school, or polytechnic…"
                        disabled={institutionsLoading || !!institutionsError}
                        value={schoolQuery}
                        onChange={(e) => {
                          setSchoolQuery(e.target.value);
                          setSchoolOpen(true);
                        }}
                        onFocus={() => setSchoolOpen(true)}
                        style={{ background: institutionsLoading ? "#F3F4F6" : "#fff" }}
                      />
                      {institutionsLoading && (
                        <p role="status" style={{ fontSize: "0.8rem", color: "#66564A", margin: "7px 0 0" }}>
                          Loading active institutions…
                        </p>
                      )}
                      {institutionsError && (
                        <div role="alert" style={{ fontSize: "0.8rem", color: "#B91C1C", margin: "7px 0 0" }}>
                          {institutionsError}{" "}
                          <button type="button" onClick={() => window.location.reload()} style={{ color: PURPLE, fontWeight: 700, border: 0, background: "transparent", cursor: "pointer" }}>
                            Retry
                          </button>
                        </div>
                      )}
                      {schoolOpen && !institutionsLoading && !institutionsError && (
                        <div
                          style={{
                            position: "absolute",
                            top: "calc(100% + 4px)",
                            left: 0,
                            right: 0,
                            background: "#fff",
                            border: "1px solid #E5E7EB",
                            borderRadius: "8px",
                            zIndex: 50,
                            boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
                            maxHeight: "300px",
                            overflowY: "auto",
                          }}
                        >
                          <div
                            style={{
                              padding: "8px 14px",
                              fontSize: "0.74rem",
                              fontWeight: 600,
                              color: "#6B7280",
                              background: "#F9FAFB",
                              borderBottom: "1px solid #F3F4F6",
                              position: "sticky",
                              top: 0,
                            }}
                          >
                            {matchingSchools.length} institution{matchingSchools.length === 1 ? "" : "s"} available
                            {matchingSchools.length > filteredSchools.length
                              ? ` (showing first ${filteredSchools.length} — type to filter)`
                              : ""}
                          </div>
                          {filteredSchools.length === 0 ? (
                            <div
                              style={{
                                padding: "16px",
                                color: "#9CA3AF",
                                fontSize: "0.85rem",
                                textAlign: "center",
                              }}
                            >
                              No institutions found
                            </div>
                          ) : (
                            filteredSchools.map((s) => (
                              <div
                                key={s.id}
                                className="school-item"
                                onClick={() => {
                                  setSelectedSchool(s);
                                  setSchoolOpen(false);
                                  setSchoolQuery("");
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: "8px",
                                  }}
                                >
                                  <span
                                    style={{ fontWeight: 600, fontSize: "0.88rem", color: "#111827" }}
                                  >
                                    {s.name}
                                  </span>
                                  <span
                                    style={{
                                      fontSize: "0.68rem",
                                      fontWeight: 700,
                                      padding: "2px 7px",
                                      borderRadius: "999px",
                                      background: "rgba(211, 84, 0, 0.1)",
                                      color: PURPLE,
                                      whiteSpace: "nowrap",
                                      flexShrink: 0,
                                    }}
                                  >
                                    {s.type}
                                  </span>
                                </div>
                                <div
                                  style={{
                                    fontSize: "0.76rem",
                                    color: "#6B7280",
                                    marginTop: "2px",
                                  }}
                                >
                                  {s.location}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {!selectedSchool && (
                    <p style={{ fontSize: "0.78rem", color: PURPLE, margin: "6px 0 0" }}>
                      Select your institution first, then enter your official registration number.
                    </p>
                  )}
                </div>

                {/* Registration number is requested immediately after institution selection. */}
                <div style={{ marginBottom: "14px", marginTop: "16px" }}>
                  <label
                    style={{
                      display: "block",
                      fontSize: "0.85rem",
                      fontWeight: 500,
                      color: "#374151",
                      marginBottom: "4px",
                    }}
                  >
                    Student ID / Registration Number *
                  </label>
                  <p style={{ fontSize: "0.78rem", color: "#6B7280", margin: "0 0 8px" }}>
                    Enter the number issued by {selectedSchool?.name ?? "your institution"}.
                  </p>
                  <input
                    className="verify-input"
                    type="text"
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                    placeholder="Official student ID or registration number"
                    autoComplete="off"
                    maxLength={64}
                    required
                  />
                </div>

                {/* Name */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                    marginBottom: "14px",
                    marginTop: "16px",
                  }}
                >
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.85rem",
                        fontWeight: 500,
                        color: "#374151",
                        marginBottom: "6px",
                      }}
                    >
                      First name *
                    </label>
                    <input
                      className="verify-input"
                      type="text"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="First name"
                      required
                    />
                  </div>
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.85rem",
                        fontWeight: 500,
                        color: "#374151",
                        marginBottom: "6px",
                      }}
                    >
                      Last name *
                    </label>
                    <input
                      className="verify-input"
                      type="text"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Last name"
                      required
                    />
                  </div>
                </div>

                {/* Email */}
                <div style={{ marginBottom: "14px" }}>
                  <label
                    style={{
                      display: "block",
                      fontSize: "0.85rem",
                      fontWeight: 500,
                      color: "#374151",
                      marginBottom: "4px",
                    }}
                  >
                    Email address *
                  </label>
                  <p style={{ fontSize: "0.78rem", color: "#6B7280", margin: "0 0 8px" }}>
                    We'll use this email to keep you updated
                  </p>
                  <input
                    className="verify-input"
                    type="email"
                    value={email}
                    readOnly
                    aria-readonly="true"
                    required
                  />
                </div>

                {/* Error */}
                {error && (
                  <div
                    style={{
                      background: "#FEF2F2",
                      border: "1px solid #FECACA",
                      borderRadius: "6px",
                      padding: "10px 12px",
                      fontSize: "0.82rem",
                      color: "#DC2626",
                      marginBottom: "12px",
                    }}
                  >
                    {error}
                  </div>
                )}
              </div>

              {/* Submit */}
              <div style={{ padding: "16px 36px 28px" }}>
                <button
                  type="submit"
                  disabled={busy || !selectedSchool}
                  style={{
                    width: "100%",
                    padding: "12px",
                    background: selectedSchool ? "#D35400" : "#9CA3AF",
                    color: "#fff",
                    border: "none",
                    borderRadius: "8px",
                    fontSize: "0.95rem",
                    fontWeight: 600,
                    cursor: selectedSchool ? "pointer" : "not-allowed",
                    fontFamily: "inherit",
                    transition: "background 0.15s",
                  }}
                >
                  Submit admission request
                </button>

                {/* Legal text */}
                <div
                  style={{
                    display: "flex",
                    gap: "10px",
                    alignItems: "flex-start",
                    marginTop: "16px",
                  }}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#9CA3AF"
                    strokeWidth="2"
                    style={{ flexShrink: 0, marginTop: "1px" }}
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 16v-4M12 8h.01" />
                  </svg>
                  <p style={{ fontSize: "0.72rem", color: "#66564A", margin: 0, lineHeight: 1.5 }}>
                    By submitting, you allow the selected institution's authorized administrators
                    to review your registration details for this student account request. Your
                    information is used for admission verification and institution account access.
                  </p>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
