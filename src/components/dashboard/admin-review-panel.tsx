/**
 * Admin Hierarchical Section Review Panel
 * 4-level drill-down: Departments → Year/Semester (Cohorts) → Sections → Student Financial Roster
 * Includes live status tracking, Student Financial Dossier modal, individual & scoped Gmail+Popup alerts,
 * and one-click trigger for the escalating fee reminder engine.
 */

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bell,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  GraduationCap,
  Layers3,
  Loader2,
  Mail,
  Phone,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserX,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatTaka } from "@/components/design-system/tokens";
import { sortByOrdinalThenAlpha } from "@/lib/academic-hierarchy";
import {
  computeScopeStats,
  enrichStudentsWithFinancials,
  type EnrichedReviewStudent,
  type ReviewClass,
  type ReviewDepartment,
  type ReviewFee,
  type ReviewPartialApp,
  type ReviewSection,
  type ReviewStudent,
  type ReviewTransaction,
  type ScopeFinancialStats,
  type StudentPaymentStatus,
} from "@/lib/admin-review-tree";
import { runFeeRemindersNow, sendStudentAlert } from "@/lib/fee-reminders.functions";
import { getStudentDocumentsForStaff } from "@/lib/partial-payment.functions";

type AlertTarget = {
  mode: "individual" | "section" | "cohort" | "department" | "institution";
  targetId?: string;
  label: string;
  email?: string;
};

const cardStyle: React.CSSProperties = {
  background: "var(--ms-surface, #FFFFFF)",
  border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
  borderRadius: 16,
  padding: 20,
  color: "var(--ms-text-main, #241A14)",
  boxShadow: "0 1px 2px rgba(24, 18, 14, 0.04)",
};

const badgeMap: Record<
  StudentPaymentStatus,
  { label: string; bg: string; color: string; border: string }
> = {
  paid: {
    label: "Paid",
    bg: "rgba(16, 185, 129, 0.12)",
    color: "#047857",
    border: "rgba(16, 185, 129, 0.35)",
  },
  partial_pending: {
    label: "Partial Review",
    bg: "rgba(245, 158, 11, 0.14)",
    color: "#B45309",
    border: "rgba(245, 158, 11, 0.4)",
  },
  partial_approved: {
    label: "Partial Active",
    bg: "rgba(37, 99, 235, 0.12)",
    color: "#1D4ED8",
    border: "rgba(37, 99, 235, 0.35)",
  },
  overdue: {
    label: "Overdue",
    bg: "rgba(220, 38, 38, 0.12)",
    color: "#B91C1C",
    border: "rgba(220, 38, 38, 0.35)",
  },
  unpaid: {
    label: "Unpaid",
    bg: "rgba(217, 119, 6, 0.12)",
    color: "#92400E",
    border: "rgba(217, 119, 6, 0.35)",
  },
  no_fees: {
    label: "No Fees",
    bg: "rgba(107, 114, 128, 0.12)",
    color: "#4B5563",
    border: "rgba(107, 114, 128, 0.28)",
  },
};

function fmtDate(raw?: string | null): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function ProgressBar({ rate }: { rate: number }) {
  const safe = Math.min(100, Math.max(0, rate));
  return (
    <div
      style={{
        height: 7,
        width: "100%",
        borderRadius: 999,
        background: "rgba(196, 154, 108, 0.22)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          height: "100%",
          width: `${safe}%`,
          borderRadius: 999,
          background:
            safe >= 80
              ? "#059669"
              : safe >= 45
                ? "var(--theme-color-500, #FF8C42)"
                : "var(--theme-color-900, #D35400)",
          transition: "width 400ms ease",
        }}
      />
    </div>
  );
}

function StatusPill({ status }: { status: StudentPaymentStatus }) {
  const meta = badgeMap[status];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "3px 10px",
        borderRadius: 999,
        fontSize: "0.73rem",
        fontWeight: 700,
        background: meta.bg,
        color: meta.color,
        border: `1px solid ${meta.border}`,
        whiteSpace: "nowrap",
      }}
    >
      {meta.label}
    </span>
  );
}

function ScopeStatChips({ stats }: { stats: ScopeFinancialStats }) {
  const noFeesCount = Math.max(
    0,
    stats.studentCount - stats.paidCount - stats.partialCount - stats.overdueCount - stats.unpaidCount,
  );
  const chip = (
    label: string,
    count: number,
    activeBg: string,
    activeColor: string,
    activeBorder: string,
  ) => {
    const active = count > 0;
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          padding: "3px 9px",
          borderRadius: 999,
          fontSize: "0.72rem",
          fontWeight: 700,
          fontVariantNumeric: "tabular-nums",
          background: active ? activeBg : "rgba(120, 113, 108, 0.07)",
          color: active ? activeColor : "var(--ms-text-muted, #8A7B6E)",
          border: `1px solid ${active ? activeBorder : "rgba(120, 113, 108, 0.14)"}`,
        }}
      >
        <span>{label}</span>
        <span>{count}</span>
      </span>
    );
  };

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {chip("Paid", stats.paidCount, "rgba(16, 185, 129, 0.12)", "#047857", "rgba(16, 185, 129, 0.28)")}
      {chip("Partial", stats.partialCount, "rgba(245, 158, 11, 0.14)", "#B45309", "rgba(245, 158, 11, 0.32)")}
      {chip("Overdue", stats.overdueCount, "rgba(220, 38, 38, 0.12)", "#B91C1C", "rgba(220, 38, 38, 0.28)")}
      {chip("Unpaid", stats.unpaidCount, "rgba(217, 119, 6, 0.12)", "#92400E", "rgba(217, 119, 6, 0.28)")}
      {noFeesCount > 0 &&
        chip("Unbilled", noFeesCount, "rgba(100, 116, 139, 0.12)", "#475569", "rgba(100, 116, 139, 0.26)")}
    </div>
  );
}

export function AdminReviewPanel({
  institutionId,
  onOpenPartialApplications,
}: {
  institutionId: string;
  onOpenPartialApplications: () => void;
}) {
  const qc = useQueryClient();
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "paid" | "partial" | "unpaid" | "overdue"
  >("all");
  const [inspectingStudentId, setInspectingStudentId] = useState<string | null>(null);
  const [alertTarget, setAlertTarget] = useState<AlertTarget | null>(null);
  const [alertTitle, setAlertTitle] = useState("");
  const [alertBody, setAlertBody] = useState("");
  const [alertUrgent, setAlertUrgent] = useState(false);
  const [alertKind, setAlertKind] = useState<
    "payment_reminder" | "overdue_alert" | "partial_followup" | "custom"
  >("payment_reminder");
  const [sendingAlert, setSendingAlert] = useState(false);
  const [runningReminders, setRunningReminders] = useState(false);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;

  const deptQ = useQuery({
    queryKey: ["admin-review", "departments", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await db
        .from("departments")
        .select("id, name, is_archived")
        .eq("institution_id", institutionId)
        .eq("is_archived", false)
        .order("name");
      if (error) throw error;
      return (data ?? []) as ReviewDepartment[];
    },
  });

  const classQ = useQuery({
    queryKey: ["admin-review", "classes", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await db
        .from("classes")
        .select("id, department_id, name, semester, session_year, is_archived")
        .eq("institution_id", institutionId)
        .eq("is_archived", false)
        .order("name");
      if (error) throw error;
      return (data ?? []) as ReviewClass[];
    },
  });

  const sectionQ = useQuery({
    queryKey: ["admin-review", "sections", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await db
        .from("sections")
        .select("id, class_id, name, is_archived")
        .eq("institution_id", institutionId)
        .eq("is_archived", false)
        .order("name");
      if (error) throw error;
      return (data ?? []) as ReviewSection[];
    },
  });

  const studentsQ = useQuery({
    queryKey: ["admin-review", "students", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const [{ data: profiles, error: profilesError }, { data: directory, error: directoryError }] =
        await Promise.all([
          db
            .from("profiles")
            .select(
              "id, full_name, student_id, phone, avatar_url, department, department_id, class_year, class_id, section, section_id, semester, session_year, admission_status",
            )
            .eq("institution_id", institutionId)
            .eq("role", "student")
            .eq("admission_status", "approved")
            .order("full_name"),
          db.from("student_directory").select("id, email").eq("institution_id", institutionId),
        ]);
      if (profilesError) throw profilesError;
      if (directoryError) throw directoryError;
      const emailMap = new Map(
        ((directory ?? []) as Array<{ id: string; email: string | null }>).map((row) => [
          row.id,
          row.email,
        ]),
      );
      return ((profiles ?? []) as Array<Record<string, unknown>>).map((profile) => ({
        ...profile,
        email: emailMap.get(String(profile["id"])) ?? null,
      })) as ReviewStudent[];
    },
  });

  const feesQ = useQuery({
    queryKey: ["admin-review", "fees", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await db
        .from("fees")
        .select("id, user_id, title, amount, category, status, due_date, paid_date, approved_partial_amt")
        .eq("institution_id", institutionId);
      if (error) throw error;
      return (data ?? []) as ReviewFee[];
    },
  });

  const txnsQ = useQuery({
    queryKey: ["admin-review", "transactions", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await db
        .from("transactions")
        .select(
          "id, user_id, title, amount, type, kind, status, payment_method, receipt_number, occurred_at, created_at",
        )
        .eq("institution_id", institutionId)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as ReviewTransaction[];
    },
  });

  const appsQ = useQuery({
    queryKey: ["admin-review", "partial-apps", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await db
        .from("partial_payment_applications")
        .select(
          "id, user_id, student_id, fee_id, fee_title, requested_amount, approved_amount, status, new_deadline, approval_source, ai_match_score, guardian_name, guardian_phone, created_at",
        )
        .eq("institution_id", institutionId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ReviewPartialApp[];
    },
  });

  const staffDocsQ = useQuery({
    queryKey: ["admin-review", "student-docs", inspectingStudentId],
    enabled: !!inspectingStudentId,
    queryFn: () => getStudentDocumentsForStaff({ data: { studentUserId: inspectingStudentId! } }),
  });

  // Live Realtime updates whenever fees, partial apps, or academic structure changes
  useEffect(() => {
    if (!institutionId) return;
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: ["admin-review"] });
    };
    const channel = supabase
      .channel(`admin-review-live-${institutionId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "fees", filter: `institution_id=eq.${institutionId}` },
        refresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "partial_payment_applications",
          filter: `institution_id=eq.${institutionId}`,
        },
        refresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "departments",
          filter: `institution_id=eq.${institutionId}`,
        },
        refresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "classes",
          filter: `institution_id=eq.${institutionId}`,
        },
        refresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "sections",
          filter: `institution_id=eq.${institutionId}`,
        },
        refresh,
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [institutionId, qc]);

  const departments = deptQ.data ?? [];
  const classes = classQ.data ?? [];
  const sections = sectionQ.data ?? [];

  const enrichedStudents = useMemo(
    () =>
      enrichStudentsWithFinancials(
        studentsQ.data ?? [],
        feesQ.data ?? [],
        txnsQ.data ?? [],
        appsQ.data ?? [],
      ),
    [studentsQ.data, feesQ.data, txnsQ.data, appsQ.data],
  );

  const selectedDept = departments.find((d) => d.id === selectedDepartmentId) ?? null;
  const selectedClass = classes.find((c) => c.id === selectedClassId) ?? null;
  const selectedSection = sections.find((s) => s.id === selectedSectionId) ?? null;

  const scopedStudents = useMemo(() => {
    if (selectedSectionId === "__no_section__" && selectedClassId) {
      return enrichedStudents.filter((s) => s.class_id === selectedClassId && !s.section_id);
    }
    if (selectedSectionId) {
      return enrichedStudents.filter((s) => s.section_id === selectedSectionId);
    }
    if (selectedClassId) {
      return enrichedStudents.filter((s) => s.class_id === selectedClassId);
    }
    if (selectedDepartmentId === "__unassigned__") {
      return enrichedStudents.filter((s) => !s.department_id);
    }
    if (selectedDepartmentId) {
      return enrichedStudents.filter((s) => s.department_id === selectedDepartmentId);
    }
    return enrichedStudents;
  }, [enrichedStudents, selectedDepartmentId, selectedClassId, selectedSectionId]);

  const scopeStats = useMemo(() => computeScopeStats(scopedStudents), [scopedStudents]);

  const filteredSectionStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedStudents.filter((s) => {
      if (statusFilter === "paid" && s.paymentStatus !== "paid") return false;
      if (
        statusFilter === "partial" &&
        s.paymentStatus !== "partial_pending" &&
        s.paymentStatus !== "partial_approved"
      ) {
        return false;
      }
      if (statusFilter === "overdue" && s.paymentStatus !== "overdue") return false;
      if (statusFilter === "unpaid" && s.paymentStatus !== "unpaid") return false;

      if (!q) return true;
      return (
        String(s.full_name ?? "").toLowerCase().includes(q) ||
        String(s.student_id ?? "").toLowerCase().includes(q) ||
        String(s.email ?? "").toLowerCase().includes(q)
      );
    });
  }, [scopedStudents, search, statusFilter]);

  const inspectingStudent: EnrichedReviewStudent | null =
    enrichedStudents.find((s) => s.id === inspectingStudentId) ?? null;

  const currentBroadcastTarget = (): AlertTarget => {
    if (selectedSection) {
      return { mode: "section", targetId: selectedSection.id, label: `Section ${selectedSection.name}` };
    }
    if (selectedClass) {
      return { mode: "cohort", targetId: selectedClass.id, label: `${selectedClass.name}` };
    }
    if (selectedDept) {
      return { mode: "department", targetId: selectedDept.id, label: `${selectedDept.name}` };
    }
    return { mode: "institution", label: "All Approved Students" };
  };

  const openAlertModal = (target: AlertTarget) => {
    setAlertTarget(target);
    setAlertTitle("Fee Payment Reminder");
    setAlertBody(
      "This is a friendly reminder to review your pending fee balance on Neo Cash and complete payment before the deadline.",
    );
    setAlertUrgent(false);
    setAlertKind("payment_reminder");
  };

  const handleSendAlert = async (e: FormEvent) => {
    e.preventDefault();
    if (!alertTarget) return;
    setSendingAlert(true);
    try {
      const result = await sendStudentAlert({
        data: {
          mode: alertTarget.mode,
          ...(alertTarget.targetId ? { targetId: alertTarget.targetId } : {}),
          title: alertTitle.trim(),
          body: alertBody.trim(),
          urgent: alertUrgent,
          alertKind,
        },
      });
      const emailSummary =
        result.emails.skipped > 0
          ? ` (${result.emails.skipped} queued for Gmail — configure RESEND_API_KEY to send immediately)`
          : result.emails.sent > 0
            ? ` (${result.emails.sent} Gmail alert(s) sent)`
            : "";
      toast.success(`Alert sent to ${result.notifiedCount} student(s)${emailSummary}`);
      setAlertTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send alert.");
    } finally {
      setSendingAlert(false);
    }
  };

  const handleRunReminders = async () => {
    setRunningReminders(true);
    try {
      const res = await runFeeRemindersNow();
      toast.success(
        `Reminders processed: ${res.student_alerts ?? 0} student alert(s), ${res.admin_alerts ?? 0} admin alert(s).`,
        {
          description:
            res.emails.skipped > 0
              ? `${res.emails.skipped} email(s) queued (add RESEND_API_KEY for live Gmail delivery).`
              : `Emails sent: ${res.emails.sent}, failed: ${res.emails.failed}`,
        },
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not run fee reminders.");
    } finally {
      setRunningReminders(false);
    }
  };

  const isLoading =
    deptQ.isLoading ||
    classQ.isLoading ||
    sectionQ.isLoading ||
    studentsQ.isLoading ||
    feesQ.isLoading;

  const classesForSelectedDept = useMemo(
    () =>
      classes
        .filter((c) => c.department_id === selectedDepartmentId)
        .sort((a, b) => {
          const yrCmp = sortByOrdinalThenAlpha(a.name, b.name);
          return yrCmp !== 0 ? yrCmp : sortByOrdinalThenAlpha(a.semester ?? "", b.semester ?? "");
        }),
    [classes, selectedDepartmentId],
  );
  const sectionsForSelectedClass = useMemo(
    () =>
      sections
        .filter((s) => s.class_id === selectedClassId)
        .sort((a, b) => sortByOrdinalThenAlpha(a.name, b.name)),
    [sections, selectedClassId],
  );
  const unassignedStudents = enrichedStudents.filter((s) => !s.department_id);
  const showStudentRoster =
    selectedSectionId !== null || selectedDepartmentId === "__unassigned__";

  const currentLevelMeta = !selectedDepartmentId
    ? { step: 1, label: "Departments", countText: `${departments.length} dept(s)` }
    : selectedDepartmentId === "__unassigned__"
      ? { step: 4, label: "Unassigned Roster", countText: `${unassignedStudents.length} student(s)` }
      : !selectedClassId
        ? { step: 2, label: "Years & Semesters", countText: `${classesForSelectedDept.length} cohort(s)` }
        : !selectedSectionId
          ? { step: 3, label: "Sections", countText: `${sectionsForSelectedClass.length} section(s)` }
          : { step: 4, label: "Student Roster", countText: `${scopedStudents.length} student(s)` };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <style>{`
        .neo-review-card {
          transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease;
        }
        .neo-review-card:hover {
          transform: translateY(-2px);
          border-color: var(--theme-color-500, rgba(211, 84, 0, 0.45)) !important;
          box-shadow: 0 10px 24px -12px rgba(24, 18, 14, 0.16) !important;
        }
        .neo-review-card:hover .neo-review-chevron {
          transform: translateX(2px);
          background: var(--theme-color-900, #D35400) !important;
          color: #ffffff !important;
        }
        .neo-review-row:hover {
          background: rgba(211, 84, 0, 0.03);
        }
      `}</style>

      {/* HEADER */}
      <div
        style={{
          ...cardStyle,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
          <div
            style={{
              width: 46,
              height: 46,
              flexShrink: 0,
              borderRadius: 13,
              display: "grid",
              placeItems: "center",
              background: "var(--theme-transparent, rgba(211, 84, 0, 0.1))",
              color: "var(--theme-color-900, #D35400)",
              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
            }}
          >
            <ShieldCheck size={22} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h1
              style={{
                margin: 0,
                fontSize: "1.35rem",
                fontWeight: 800,
                letterSpacing: "-0.02em",
                lineHeight: 1.2,
              }}
            >
              Section Review &amp; Payment Control
            </h1>
            <p
              style={{
                margin: "4px 0 0",
                fontSize: "0.84rem",
                color: "var(--ms-text-muted, #66564A)",
                lineHeight: 1.4,
              }}
            >
              Drill down by Department → Year/Semester → Section to audit student payments and send
              instant popup &amp; Gmail alerts.
            </p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            onClick={() => void handleRunReminders()}
            disabled={runningReminders}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 7,
              height: 40,
              padding: "0 15px",
              borderRadius: 11,
              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.45))",
              background: "var(--ms-surface, #fff)",
              color: "var(--ms-text-main, #241A14)",
              fontWeight: 700,
              fontSize: "0.82rem",
              cursor: runningReminders ? "wait" : "pointer",
              whiteSpace: "nowrap",
            }}
          >
            {runningReminders ? <Loader2 size={15} className="animate-spin" /> : <CalendarClock size={15} />}
            Run Escalating Reminders
          </button>

          <button
            type="button"
            onClick={() => openAlertModal(currentBroadcastTarget())}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 7,
              height: 40,
              padding: "0 16px",
              borderRadius: 11,
              border: 0,
              background: "var(--theme-color-900, #D35400)",
              color: "#fff",
              fontWeight: 700,
              fontSize: "0.82rem",
              cursor: "pointer",
              whiteSpace: "nowrap",
              boxShadow: "0 4px 12px -4px rgba(211, 84, 0, 0.45)",
            }}
          >
            <Bell size={15} />
            Alert{" "}
            {selectedSection
              ? `Sec ${selectedSection.name}`
              : selectedClass
                ? selectedClass.name
                : selectedDept
                  ? selectedDept.name
                  : "All Students"}
          </button>
        </div>
      </div>

      {/* BREADCRUMB BAR */}
      <div
        style={{
          ...cardStyle,
          padding: "10px 14px",
          borderRadius: 13,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
            fontSize: "0.82rem",
            fontWeight: 700,
          }}
        >
          <button
            type="button"
            onClick={() => {
              setSelectedDepartmentId(null);
              setSelectedClassId(null);
              setSelectedSectionId(null);
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: !selectedDepartmentId
                ? "var(--theme-transparent, rgba(211, 84, 0, 0.12))"
                : "transparent",
              color: !selectedDepartmentId
                ? "var(--theme-color-900, #D35400)"
                : "var(--ms-text-muted, #66564A)",
              border: !selectedDepartmentId
                ? "1px solid var(--theme-color-500, rgba(211, 84, 0, 0.35))"
                : "1px solid transparent",
              borderRadius: 9,
              padding: "5px 11px",
              cursor: "pointer",
              fontWeight: 700,
            }}
          >
            <Building2 size={14} />
            All Departments
          </button>

          {selectedDepartmentId && (
            <>
              <ChevronRight size={15} style={{ color: "var(--ms-text-muted, #9A8B7E)" }} />
              <button
                type="button"
                onClick={() => {
                  setSelectedClassId(null);
                  setSelectedSectionId(null);
                }}
                style={{
                  background: !selectedClassId
                    ? "var(--theme-transparent, rgba(211, 84, 0, 0.12))"
                    : "transparent",
                  color: !selectedClassId
                    ? "var(--theme-color-900, #D35400)"
                    : "var(--ms-text-muted, #66564A)",
                  border: !selectedClassId
                    ? "1px solid var(--theme-color-500, rgba(211, 84, 0, 0.35))"
                    : "1px solid transparent",
                  borderRadius: 9,
                  padding: "5px 11px",
                  cursor: "pointer",
                  fontWeight: 700,
                }}
              >
                {selectedDepartmentId === "__unassigned__"
                  ? "Unassigned Students"
                  : (selectedDept?.name ?? "Department")}
              </button>
            </>
          )}

          {selectedClass && (
            <>
              <ChevronRight size={15} style={{ color: "var(--ms-text-muted, #9A8B7E)" }} />
              <button
                type="button"
                onClick={() => setSelectedSectionId(null)}
                style={{
                  background: !selectedSectionId
                    ? "var(--theme-transparent, rgba(211, 84, 0, 0.12))"
                    : "transparent",
                  color: !selectedSectionId
                    ? "var(--theme-color-900, #D35400)"
                    : "var(--ms-text-muted, #66564A)",
                  border: !selectedSectionId
                    ? "1px solid var(--theme-color-500, rgba(211, 84, 0, 0.35))"
                    : "1px solid transparent",
                  borderRadius: 9,
                  padding: "5px 11px",
                  cursor: "pointer",
                  fontWeight: 700,
                }}
              >
                {selectedClass.name}
                {selectedClass.semester ? ` · ${selectedClass.semester}` : ""}
              </button>
            </>
          )}

          {selectedSectionId && (
            <>
              <ChevronRight size={15} style={{ color: "var(--ms-text-muted, #9A8B7E)" }} />
              <span
                style={{
                  background: "var(--theme-transparent, rgba(211, 84, 0, 0.12))",
                  color: "var(--theme-color-900, #D35400)",
                  border: "1px solid var(--theme-color-500, rgba(211, 84, 0, 0.35))",
                  borderRadius: 9,
                  padding: "5px 11px",
                }}
              >
                {selectedSectionId === "__no_section__"
                  ? "No Section Assigned"
                  : `Section ${selectedSection?.name ?? ""}`}
              </span>
            </>
          )}
        </div>

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            fontSize: "0.75rem",
            fontWeight: 700,
            color: "var(--ms-text-muted, #66564A)",
          }}
        >
          <span
            style={{
              padding: "3px 9px",
              borderRadius: 999,
              background: "rgba(120, 113, 108, 0.08)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Step {currentLevelMeta.step} of 4 · {currentLevelMeta.label}
          </span>
          <span style={{ fontVariantNumeric: "tabular-nums" }}>{currentLevelMeta.countText}</span>
        </div>
      </div>

      {/* KPI STRIP */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 14,
        }}
      >
        <div style={{ ...cardStyle, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span
              style={{
                fontSize: "0.72rem",
                fontWeight: 800,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: "var(--ms-text-muted, #66564A)",
              }}
            >
              Students in View
            </span>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                display: "grid",
                placeItems: "center",
                background: "rgba(37, 99, 235, 0.1)",
                color: "#1D4ED8",
              }}
            >
              <Users size={16} />
            </span>
          </div>
          <div
            style={{
              fontSize: "1.75rem",
              fontWeight: 800,
              lineHeight: 1.1,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {scopeStats.studentCount}
          </div>
          <ScopeStatChips stats={scopeStats} />
        </div>

        <div style={{ ...cardStyle, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span
              style={{
                fontSize: "0.72rem",
                fontWeight: 800,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: "var(--ms-text-muted, #66564A)",
              }}
            >
              Collected
            </span>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                display: "grid",
                placeItems: "center",
                background: "rgba(16, 185, 129, 0.12)",
                color: "#047857",
              }}
            >
              <CheckCircle2 size={16} />
            </span>
          </div>
          <div
            style={{
              fontSize: "1.75rem",
              fontWeight: 800,
              lineHeight: 1.1,
              color: "#047857",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {formatTaka(scopeStats.totalCollected, false)}
          </div>
          <div
            style={{
              fontSize: "0.78rem",
              fontWeight: 600,
              color: "var(--ms-text-muted, #66564A)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            of {formatTaka(scopeStats.totalBilled, false)} total billed
          </div>
        </div>

        <div style={{ ...cardStyle, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span
              style={{
                fontSize: "0.72rem",
                fontWeight: 800,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: "var(--ms-text-muted, #66564A)",
              }}
            >
              Outstanding Due
            </span>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                display: "grid",
                placeItems: "center",
                background:
                  scopeStats.totalOutstanding > 0
                    ? "rgba(220, 38, 38, 0.1)"
                    : "rgba(16, 185, 129, 0.1)",
                color: scopeStats.totalOutstanding > 0 ? "#B91C1C" : "#047857",
              }}
            >
              <AlertTriangle size={16} />
            </span>
          </div>
          <div
            style={{
              fontSize: "1.75rem",
              fontWeight: 800,
              lineHeight: 1.1,
              color: scopeStats.totalOutstanding > 0 ? "#B91C1C" : "#047857",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {formatTaka(scopeStats.totalOutstanding, false)}
          </div>
          <div
            style={{
              fontSize: "0.78rem",
              fontWeight: 600,
              color: scopeStats.overdueCount > 0 ? "#B91C1C" : "var(--ms-text-muted, #66564A)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {scopeStats.overdueCount > 0
              ? `${scopeStats.overdueCount} student(s) overdue`
              : "0 student(s) overdue"}
          </div>
        </div>

        <div style={{ ...cardStyle, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span
              style={{
                fontSize: "0.72rem",
                fontWeight: 800,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: "var(--ms-text-muted, #66564A)",
              }}
            >
              Collection Rate
            </span>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                display: "grid",
                placeItems: "center",
                background: "var(--theme-transparent, rgba(211, 84, 0, 0.1))",
                color: "var(--theme-color-900, #D35400)",
              }}
            >
              <TrendingUp size={16} />
            </span>
          </div>
          <div
            style={{
              fontSize: "1.75rem",
              fontWeight: 800,
              lineHeight: 1.1,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {scopeStats.collectionRate}%
          </div>
          <div style={{ display: "grid", gap: 6 }}>
            <ProgressBar rate={scopeStats.collectionRate} />
            <div
              style={{
                fontSize: "0.74rem",
                fontWeight: 600,
                color: "var(--ms-text-muted, #66564A)",
              }}
            >
              {scopeStats.collectionRate >= 80
                ? "Healthy collection velocity"
                : scopeStats.totalBilled === 0
                  ? "No active invoices yet"
                  : "Follow-up recommended"}
            </div>
          </div>
        </div>
      </div>

      {/* ESCALATING GMAIL REMINDER TIMELINE */}
      <div
        style={{
          ...cardStyle,
          padding: "14px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 14,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            style={{
              width: 32,
              height: 32,
              borderRadius: 9,
              display: "grid",
              placeItems: "center",
              background: "var(--theme-transparent, rgba(211, 84, 0, 0.1))",
              color: "var(--theme-color-900, #D35400)",
              flexShrink: 0,
            }}
          >
            <Mail size={15} />
          </span>
          <div>
            <div style={{ fontSize: "0.82rem", fontWeight: 800, lineHeight: 1.2 }}>
              Automated Gmail Escalation Cadence
            </div>
            <div style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #66564A)" }}>
              Automatic reminders escalate as fee deadlines approach
            </div>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            fontSize: "0.74rem",
            fontWeight: 700,
          }}
        >
          {(
            [
              { n: "1", text: "Midpoint (50% time)", bg: "rgba(37, 99, 235, 0.08)", color: "#1D4ED8", border: "rgba(37, 99, 235, 0.22)" },
              { n: "2", text: "Every 2 Days", bg: "rgba(217, 119, 6, 0.09)", color: "#92400E", border: "rgba(217, 119, 6, 0.24)" },
              { n: "3", text: "Daily (Final 3 Days)", bg: "rgba(234, 88, 12, 0.1)", color: "#C2410C", border: "rgba(234, 88, 12, 0.26)" },
              { n: "4", text: "Overdue Daily Red Alert", bg: "rgba(220, 38, 38, 0.1)", color: "#B91C1C", border: "rgba(220, 38, 38, 0.26)" },
            ] as const
          ).map((step, idx) => (
            <div key={step.n} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 10px 4px 6px",
                  borderRadius: 999,
                  background: step.bg,
                  color: step.color,
                  border: `1px solid ${step.border}`,
                }}
              >
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: "50%",
                    background: step.color,
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    fontSize: "0.66rem",
                    fontWeight: 800,
                  }}
                >
                  {step.n}
                </span>
                {step.text}
              </span>
              {idx < 3 && <ChevronRight size={13} style={{ color: "var(--ms-text-muted, #9A8B7E)" }} />}
            </div>
          ))}
        </div>
      </div>

      {/* MAIN DRILL-DOWN VIEW */}
      {isLoading ? (
        <div style={{ ...cardStyle, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: 48 }}>
          <Loader2 size={20} className="animate-spin" /> Loading academic review hierarchy...
        </div>
      ) : !selectedDepartmentId ? (
        /* LEVEL 1: DEPARTMENTS */
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))", gap: 14 }}>
          {departments.map((dept) => {
            const deptStudents = enrichedStudents.filter((s) => s.department_id === dept.id);
            const stats = computeScopeStats(deptStudents);
            const deptClasses = classes.filter((c) => c.department_id === dept.id);
            const deptClassIds = new Set(deptClasses.map((c) => c.id));
            const deptSectionCount = sections.filter((s) => deptClassIds.has(s.class_id)).length;

            return (
              <button
                key={dept.id}
                type="button"
                className="neo-review-card"
                onClick={() => {
                  setSelectedDepartmentId(dept.id);
                  setSelectedClassId(null);
                  setSelectedSectionId(null);
                }}
                style={{
                  ...cardStyle,
                  textAlign: "left",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: 14,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <div
                      style={{
                        width: 42,
                        height: 42,
                        flexShrink: 0,
                        borderRadius: 12,
                        background: "var(--theme-transparent, rgba(211, 84, 0, 0.1))",
                        color: "var(--theme-color-900, #D35400)",
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <Building2 size={20} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "1.02rem", fontWeight: 800, lineHeight: 1.25 }}>
                        {dept.name}
                      </div>
                      <div
                        style={{
                          fontSize: "0.76rem",
                          color: "var(--ms-text-muted, #66564A)",
                          marginTop: 2,
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {deptClasses.length} cohorts · {deptSectionCount} sections · {stats.studentCount} students
                      </div>
                    </div>
                  </div>
                  <span
                    className="neo-review-chevron"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "rgba(120, 113, 108, 0.08)",
                      color: "var(--ms-text-muted, #66564A)",
                      flexShrink: 0,
                      transition: "all 150ms ease",
                    }}
                  >
                    <ChevronRight size={15} />
                  </span>
                </div>

                <ScopeStatChips stats={stats} />

                <div
                  style={{
                    paddingTop: 10,
                    borderTop: "1px solid var(--ms-border, rgba(196, 154, 108, 0.18))",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.77rem",
                      fontWeight: 700,
                      marginBottom: 6,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <span>Collected {formatTaka(stats.totalCollected, false)}</span>
                    <span style={{ color: "var(--ms-text-muted, #66564A)" }}>{stats.collectionRate}%</span>
                  </div>
                  <ProgressBar rate={stats.collectionRate} />
                </div>
              </button>
            );
          })}

          {unassignedStudents.length > 0 && (() => {
            const stats = computeScopeStats(unassignedStudents);
            return (
              <button
                type="button"
                className="neo-review-card"
                onClick={() => {
                  setSelectedDepartmentId("__unassigned__");
                  setSelectedClassId(null);
                  setSelectedSectionId(null);
                }}
                style={{
                  ...cardStyle,
                  textAlign: "left",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: 14,
                  borderStyle: "dashed",
                  borderColor: "rgba(217, 119, 6, 0.45)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <div
                      style={{
                        width: 42,
                        height: 42,
                        flexShrink: 0,
                        borderRadius: 12,
                        background: "rgba(245, 158, 11, 0.14)",
                        color: "#B45309",
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <UserX size={20} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "1.02rem", fontWeight: 800, lineHeight: 1.25 }}>
                        Unassigned Students
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)", marginTop: 2 }}>
                        {stats.studentCount} student(s) without department placement
                      </div>
                    </div>
                  </div>
                  <span
                    className="neo-review-chevron"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "rgba(245, 158, 11, 0.12)",
                      color: "#B45309",
                      flexShrink: 0,
                      transition: "all 150ms ease",
                    }}
                  >
                    <ChevronRight size={15} />
                  </span>
                </div>

                <ScopeStatChips stats={stats} />

                <div
                  style={{
                    paddingTop: 10,
                    borderTop: "1px dashed rgba(217, 119, 6, 0.25)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: "0.76rem",
                    fontWeight: 700,
                    color: "#B45309",
                  }}
                >
                  <span>Needs department placement</span>
                  <span>Inspect roster →</span>
                </div>
              </button>
            );
          })()}

          {departments.length === 0 && unassignedStudents.length === 0 && (
            <div style={{ ...cardStyle, gridColumn: "1 / -1", textAlign: "center", padding: 36 }}>
              No departments created yet. Add departments in <strong>Academic Operations</strong> first.
            </div>
          )}
        </div>
      ) : !selectedClassId && !showStudentRoster ? (
        /* LEVEL 2: YEAR / SEMESTER / CLASS COHORTS */
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))", gap: 14 }}>
          {classesForSelectedDept.map((cls) => {
            const clsStudents = enrichedStudents.filter((s) => s.class_id === cls.id);
            const stats = computeScopeStats(clsStudents);
            const clsSections = sections.filter((s) => s.class_id === cls.id);
            return (
              <button
                key={cls.id}
                type="button"
                className="neo-review-card"
                onClick={() => {
                  setSelectedClassId(cls.id);
                  setSelectedSectionId(null);
                }}
                style={{
                  ...cardStyle,
                  textAlign: "left",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: 14,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <div
                      style={{
                        width: 42,
                        height: 42,
                        flexShrink: 0,
                        borderRadius: 12,
                        background: "rgba(37, 99, 235, 0.1)",
                        color: "#1D4ED8",
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <GraduationCap size={20} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "1.02rem", fontWeight: 800, lineHeight: 1.25 }}>
                        {cls.name}
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)", marginTop: 2 }}>
                        {[cls.semester, cls.session_year].filter(Boolean).join(" · ") || "Cohort"} ·{" "}
                        {clsSections.length} sections · {stats.studentCount} students
                      </div>
                    </div>
                  </div>
                  <span
                    className="neo-review-chevron"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "rgba(120, 113, 108, 0.08)",
                      color: "var(--ms-text-muted, #66564A)",
                      flexShrink: 0,
                      transition: "all 150ms ease",
                    }}
                  >
                    <ChevronRight size={15} />
                  </span>
                </div>

                <ScopeStatChips stats={stats} />

                <div
                  style={{
                    paddingTop: 10,
                    borderTop: "1px solid var(--ms-border, rgba(196, 154, 108, 0.18))",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.77rem",
                      fontWeight: 700,
                      marginBottom: 6,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <span>Due {formatTaka(stats.totalOutstanding, false)}</span>
                    <span style={{ color: "var(--ms-text-muted, #66564A)" }}>{stats.collectionRate}%</span>
                  </div>
                  <ProgressBar rate={stats.collectionRate} />
                </div>
              </button>
            );
          })}

          {classesForSelectedDept.length === 0 && (
            <div style={{ ...cardStyle, gridColumn: "1 / -1", textAlign: "center", padding: 36 }}>
              No classes/semesters found in this department.
            </div>
          )}
        </div>
      ) : !selectedSectionId && !showStudentRoster ? (
        /* LEVEL 3: SECTIONS */
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 14 }}>
          {sectionsForSelectedClass.map((sec) => {
            const secStudents = enrichedStudents.filter((s) => s.section_id === sec.id);
            const stats = computeScopeStats(secStudents);
            return (
              <button
                key={sec.id}
                type="button"
                className="neo-review-card"
                onClick={() => setSelectedSectionId(sec.id)}
                style={{
                  ...cardStyle,
                  textAlign: "left",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: 14,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <div
                      style={{
                        width: 42,
                        height: 42,
                        flexShrink: 0,
                        borderRadius: 12,
                        background: "rgba(16, 185, 129, 0.12)",
                        color: "#047857",
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <Layers3 size={20} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "1.02rem", fontWeight: 800, lineHeight: 1.25 }}>
                        Section {sec.name}
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)", marginTop: 2 }}>
                        {stats.studentCount} student(s) enrolled
                      </div>
                    </div>
                  </div>
                  <span
                    className="neo-review-chevron"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "rgba(120, 113, 108, 0.08)",
                      color: "var(--ms-text-muted, #66564A)",
                      flexShrink: 0,
                      transition: "all 150ms ease",
                    }}
                  >
                    <ChevronRight size={15} />
                  </span>
                </div>

                <ScopeStatChips stats={stats} />

                <div
                  style={{
                    paddingTop: 10,
                    borderTop: "1px solid var(--ms-border, rgba(196, 154, 108, 0.18))",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.77rem",
                      fontWeight: 700,
                      marginBottom: 6,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <span>Collected {formatTaka(stats.totalCollected, false)}</span>
                    <span style={{ color: "var(--ms-text-muted, #66564A)" }}>{stats.collectionRate}%</span>
                  </div>
                  <ProgressBar rate={stats.collectionRate} />
                </div>
              </button>
            );
          })}

          {sectionsForSelectedClass.length === 0 && (
            <div style={{ ...cardStyle, gridColumn: "1 / -1", textAlign: "center", padding: 36 }}>
              No sections created in this class yet. Add sections in <strong>Academic Operations</strong>.
            </div>
          )}

          {selectedClassId &&
            enrichedStudents.some((s) => s.class_id === selectedClassId && !s.section_id) && (() => {
              const noSecStudents = enrichedStudents.filter(
                (s) => s.class_id === selectedClassId && !s.section_id,
              );
              const stats = computeScopeStats(noSecStudents);
              return (
                <button
                  type="button"
                  className="neo-review-card"
                  onClick={() => setSelectedSectionId("__no_section__")}
                  style={{
                    ...cardStyle,
                    textAlign: "left",
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: 14,
                    borderStyle: "dashed",
                    borderColor: "rgba(217, 119, 6, 0.45)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                      <div
                        style={{
                          width: 42,
                          height: 42,
                          flexShrink: 0,
                          borderRadius: 12,
                          background: "rgba(245, 158, 11, 0.14)",
                          color: "#B45309",
                          display: "grid",
                          placeItems: "center",
                        }}
                      >
                        <UserX size={20} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: "1.02rem", fontWeight: 800, lineHeight: 1.25 }}>
                          No Section Assigned
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)", marginTop: 2 }}>
                          {stats.studentCount} student(s) in this cohort without a section
                        </div>
                      </div>
                    </div>
                    <span
                      className="neo-review-chevron"
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: "50%",
                        display: "grid",
                        placeItems: "center",
                        background: "rgba(245, 158, 11, 0.12)",
                        color: "#B45309",
                        flexShrink: 0,
                        transition: "all 150ms ease",
                      }}
                    >
                      <ChevronRight size={15} />
                    </span>
                  </div>

                  <ScopeStatChips stats={stats} />

                  <div
                    style={{
                      paddingTop: 10,
                      borderTop: "1px dashed rgba(217, 119, 6, 0.25)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "0.76rem",
                      fontWeight: 700,
                      color: "#B45309",
                    }}
                  >
                    <span>Needs section placement</span>
                    <span>Inspect roster →</span>
                  </div>
                </button>
              );
            })()}
        </div>
      ) : (
        /* LEVEL 4: STUDENT FINANCIAL ROSTER */
        <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ position: "relative", minWidth: 240, flex: "1 1 260px" }}>
              <Search
                size={15}
                style={{
                  position: "absolute",
                  left: 11,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--ms-text-muted, #66564A)",
                }}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student name, ID, or Gmail..."
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "9px 12px 9px 34px",
                  borderRadius: 10,
                  border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.45))",
                  background: "var(--ms-surface, #fff)",
                  color: "var(--ms-text-main, #241A14)",
                  fontSize: "0.86rem",
                }}
              />
            </div>

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(
                [
                  { id: "all", label: `All (${scopedStudents.length})` },
                  { id: "paid", label: `Paid (${scopeStats.paidCount})` },
                  { id: "partial", label: `Partial (${scopeStats.partialCount})` },
                  { id: "unpaid", label: `Unpaid (${scopeStats.unpaidCount})` },
                  { id: "overdue", label: `Overdue (${scopeStats.overdueCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  style={{
                    padding: "6px 11px",
                    borderRadius: 999,
                    border:
                      statusFilter === tab.id
                        ? "1px solid var(--theme-color-900, #D35400)"
                        : "1px solid var(--ms-border, rgba(196, 154, 108, 0.4))",
                    background:
                      statusFilter === tab.id ? "var(--theme-color-900, #D35400)" : "transparent",
                    color: statusFilter === tab.id ? "#fff" : "var(--ms-text-main, #241A14)",
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
              <thead>
                <tr
                  style={{
                    textAlign: "left",
                    fontSize: "0.74rem",
                    textTransform: "uppercase",
                    color: "var(--ms-text-muted, #66564A)",
                    borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                  }}
                >
                  <th style={{ padding: "10px 8px" }}>Student</th>
                  <th style={{ padding: "10px 8px" }}>Status</th>
                  <th style={{ padding: "10px 8px" }}>Paid</th>
                  <th style={{ padding: "10px 8px" }}>Due</th>
                  <th style={{ padding: "10px 8px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredSectionStudents.map((student) => (
                  <tr
                    key={student.id}
                    className="neo-review-row"
                    style={{
                      borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
                      fontSize: "0.86rem",
                      transition: "background 120ms ease",
                    }}
                  >
                    <td style={{ padding: "12px 8px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        {student.avatar_url ? (
                          <img
                            src={student.avatar_url}
                            alt={student.full_name || "Student"}
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: "50%",
                              objectFit: "cover",
                              flexShrink: 0,
                              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: "50%",
                              background: "var(--theme-transparent, rgba(211, 84, 0, 0.12))",
                              color: "var(--theme-color-900, #D35400)",
                              fontSize: "0.74rem",
                              fontWeight: 800,
                              display: "grid",
                              placeItems: "center",
                              flexShrink: 0,
                            }}
                          >
                            {(student.full_name || "ST").slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div style={{ fontWeight: 700 }}>{student.full_name || "Unnamed Student"}</div>
                          <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)" }}>
                            {student.student_id ? `ID: ${student.student_id}` : "No ID"}
                            {student.email ? ` · ${student.email}` : ""}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: "12px 8px" }}>
                      <StatusPill status={student.paymentStatus} />
                    </td>
                    <td
                      style={{
                        padding: "12px 8px",
                        fontWeight: 700,
                        color: "#047857",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatTaka(student.totalPaid, false)}
                    </td>
                    <td
                      style={{
                        padding: "12px 8px",
                        fontWeight: 700,
                        color: student.totalDue > 0 ? "#B91C1C" : "var(--ms-text-muted, #66564A)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatTaka(student.totalDue, false)}
                    </td>
                    <td style={{ padding: "12px 8px", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          onClick={() => setInspectingStudentId(student.id)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "6px 10px",
                            borderRadius: 8,
                            border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.45))",
                            background: "transparent",
                            color: "var(--ms-text-main, #241A14)",
                            fontSize: "0.76rem",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          <Eye size={13} /> Inspect
                        </button>

                        {student.hasPendingPartial && (
                          <button
                            type="button"
                            onClick={onOpenPartialApplications}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              padding: "6px 10px",
                              borderRadius: 8,
                              border: "1px solid rgba(245, 158, 11, 0.45)",
                              background: "rgba(245, 158, 11, 0.14)",
                              color: "#B45309",
                              fontSize: "0.76rem",
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            <Clock size={13} /> Review Partial
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            openAlertModal({
                              mode: "individual",
                              targetId: student.id,
                              label: student.full_name || "Student",
                              ...(student.email ? { email: student.email } : {}),
                            })
                          }
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "6px 10px",
                            borderRadius: 8,
                            border: 0,
                            background: "var(--theme-color-900, #D35400)",
                            color: "#fff",
                            fontSize: "0.76rem",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          <Send size={13} /> Alert
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {filteredSectionStudents.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      style={{
                        padding: 32,
                        textAlign: "center",
                        color: "var(--ms-text-muted, #66564A)",
                      }}
                    >
                      <Users size={22} style={{ marginBottom: 6, opacity: 0.6 }} />
                      <div>No matching students in this section.</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* STUDENT FINANCIAL DOSSIER MODAL */}
      {inspectingStudent && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectingStudentId(null);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 900,
            background: "rgba(17, 14, 12, 0.65)",
            backdropFilter: "blur(4px)",
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: 520,
              height: "100%",
              overflowY: "auto",
              background: "var(--ms-surface, #FFFFFF)",
              color: "var(--ms-text-main, #241A14)",
              padding: 24,
              display: "flex",
              flexDirection: "column",
              gap: 18,
              boxShadow: "-12px 0 40px rgba(0, 0, 0, 0.25)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                {inspectingStudent.avatar_url ? (
                  <img
                    src={inspectingStudent.avatar_url}
                    alt={inspectingStudent.full_name || "Student"}
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: "50%",
                      objectFit: "cover",
                      border: "2px solid var(--theme-color-900, #D35400)",
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: "50%",
                      background: "var(--theme-color-900, #D35400)",
                      color: "#fff",
                      fontWeight: 800,
                      fontSize: "1.1rem",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    {(inspectingStudent.full_name || "S").slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 800 }}>
                    {inspectingStudent.full_name || "Student Dossier"}
                  </h2>
                  <div style={{ fontSize: "0.78rem", color: "var(--ms-text-muted, #66564A)", marginTop: 2 }}>
                    {inspectingStudent.student_id ? `Unique ID: ${inspectingStudent.student_id}` : "No Student ID"}
                  </div>
                  <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)", marginTop: 2 }}>
                    {[
                      inspectingStudent.department,
                      inspectingStudent.semester,
                      inspectingStudent.session_year,
                      inspectingStudent.section ? `Section ${inspectingStudent.section}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Placement pending"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectingStudentId(null)}
                style={{
                  border: 0,
                  background: "transparent",
                  cursor: "pointer",
                  color: "var(--ms-text-muted, #66564A)",
                }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: "0.78rem" }}>
              <StatusPill status={inspectingStudent.paymentStatus} />
              {inspectingStudent.email && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "var(--ms-text-muted, #66564A)" }}>
                  <Mail size={13} /> {inspectingStudent.email}
                </span>
              )}
              {inspectingStudent.phone && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "var(--ms-text-muted, #66564A)" }}>
                  <Phone size={13} /> {inspectingStudent.phone}
                </span>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
              <div style={{ ...cardStyle, padding: 12 }}>
                <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--ms-text-muted, #66564A)", display: "flex", alignItems: "center", gap: 4 }}>
                  <Wallet size={12} /> WALLET
                </div>
                <div style={{ fontSize: "1.1rem", fontWeight: 800, marginTop: 2 }}>
                  {staffDocsQ.isLoading
                    ? "..."
                    : formatTaka(staffDocsQ.data?.walletBalance ?? 0, false)}
                </div>
              </div>
              <div style={{ ...cardStyle, padding: 12 }}>
                <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--ms-text-muted, #66564A)" }}>
                  TOTAL PAID
                </div>
                <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "#047857", marginTop: 2 }}>
                  {formatTaka(inspectingStudent.totalPaid, false)}
                </div>
              </div>
              <div style={{ ...cardStyle, padding: 12 }}>
                <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--ms-text-muted, #66564A)" }}>
                  TOTAL DUE
                </div>
                <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "#B91C1C", marginTop: 2 }}>
                  {formatTaka(inspectingStudent.totalDue, false)}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const s = inspectingStudent;
                setInspectingStudentId(null);
                openAlertModal({
                  mode: "individual",
                  targetId: s.id,
                  label: s.full_name || "Student",
                  ...(s.email ? { email: s.email } : {}),
                });
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                padding: "11px 14px",
                borderRadius: 10,
                border: 0,
                background: "var(--theme-color-900, #D35400)",
                color: "#fff",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              <Send size={15} /> Send Individual Alert (Popup + Gmail)
            </button>

            {/* UPLOADED DOCUMENTS (ALL RECORDS — INCLUDING AUTO-APPROVED PARTIALS) */}
            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: "0.95rem", fontWeight: 800, display: "flex", alignItems: "center", gap: 6 }}>
                <FileText size={15} style={{ color: "var(--theme-color-900, #D35400)" }} />
                Uploaded Documents ({staffDocsQ.data?.documents.length ?? 0})
              </h3>
              {staffDocsQ.isLoading ? (
                <div style={{ fontSize: "0.82rem", color: "var(--ms-text-muted, #66564A)", display: "flex", alignItems: "center", gap: 6 }}>
                  <Loader2 size={14} className="animate-spin" /> Loading documents...
                </div>
              ) : staffDocsQ.isError ? (
                <div style={{ fontSize: "0.82rem", color: "#B91C1C" }}>
                  Could not load documents. Please retry.
                </div>
              ) : (staffDocsQ.data?.documents.length ?? 0) === 0 ? (
                <div style={{ ...cardStyle, padding: 12, fontSize: "0.82rem", color: "var(--ms-text-muted, #66564A)" }}>
                  No documents uploaded by this student yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {staffDocsQ.data!.documents.map((doc) => {
                    const label =
                      doc.docType === "student_identity"
                        ? doc.identityDocKind === "birth_registration"
                          ? "Student Birth Registration"
                          : "Student NID"
                        : doc.docType === "guardian_id_card"
                          ? "Guardian NID"
                          : "Signed Application Form";
                    const isImage = /\.(png|jpe?g|webp|gif)$/i.test(doc.fileName);
                    return (
                      <div
                        key={doc.id}
                        style={{
                          ...cardStyle,
                          padding: 12,
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: "0.84rem" }}>{label}</div>
                            <div style={{ fontSize: "0.72rem", color: "var(--ms-text-muted, #66564A)" }}>
                              {doc.fileName}
                              {doc.uploadedAt ? ` · ${fmtDate(doc.uploadedAt)}` : ""}
                              {doc.partialAppId ? " · Partial Application" : " · Profile Identity"}
                            </div>
                          </div>
                          <a
                            href={doc.url}
                            target="_blank"
                            rel="noreferrer"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "5px 10px",
                              borderRadius: 8,
                              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.45))",
                              color: "var(--theme-color-900, #D35400)",
                              fontSize: "0.74rem",
                              fontWeight: 700,
                              textDecoration: "none",
                              whiteSpace: "nowrap",
                            }}
                          >
                            Open <ExternalLink size={12} />
                          </a>
                        </div>
                        {isImage && (
                          <img
                            src={doc.url}
                            alt={label}
                            style={{
                              width: "100%",
                              maxHeight: 160,
                              objectFit: "cover",
                              borderRadius: 8,
                              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Fees */}
            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: "0.95rem", fontWeight: 800 }}>
                Assigned Fees ({inspectingStudent.fees.length})
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {inspectingStudent.fees.map((fee) => (
                  <div
                    key={fee.id}
                    style={{
                      ...cardStyle,
                      padding: 12,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>{fee.title}</div>
                      <div style={{ fontSize: "0.74rem", color: "var(--ms-text-muted, #66564A)" }}>
                        {fee.status === "paid"
                          ? `Paid on ${fmtDate(fee.paid_date)}`
                          : `Due: ${fmtDate(fee.due_date)}`}
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontWeight: 800 }}>{formatTaka(Number(fee.amount), false)}</div>
                      <span
                        style={{
                          fontSize: "0.72rem",
                          fontWeight: 700,
                          color: fee.status === "paid" ? "#047857" : "#B91C1C",
                          textTransform: "uppercase",
                        }}
                      >
                        {fee.status}
                      </span>
                    </div>
                  </div>
                ))}
                {inspectingStudent.fees.length === 0 && (
                  <div style={{ fontSize: "0.82rem", color: "var(--ms-text-muted, #66564A)" }}>
                    No fees assigned yet.
                  </div>
                )}
              </div>
            </div>

            {/* Recent Transactions */}
            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: "0.95rem", fontWeight: 800 }}>
                Transactions ({inspectingStudent.transactions.length})
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {inspectingStudent.transactions.slice(0, 10).map((txn) => (
                  <div
                    key={txn.id}
                    style={{
                      ...cardStyle,
                      padding: 12,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>
                        {txn.title || txn.type || "Transaction"}
                      </div>
                      <div style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #66564A)" }}>
                        {[
                          fmtDate(txn.occurred_at || txn.created_at),
                          txn.payment_method,
                          txn.receipt_number,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <div style={{ fontWeight: 800, color: "#047857" }}>
                      {formatTaka(Number(txn.amount), false)}
                    </div>
                  </div>
                ))}
                {inspectingStudent.transactions.length === 0 && (
                  <div style={{ fontSize: "0.82rem", color: "var(--ms-text-muted, #66564A)" }}>
                    No transactions recorded yet.
                  </div>
                )}
              </div>
            </div>

            {/* Partial Applications */}
            {inspectingStudent.partialApps.length > 0 && (
              <div>
                <h3 style={{ margin: "0 0 8px", fontSize: "0.95rem", fontWeight: 800 }}>
                  Partial Payment Applications ({inspectingStudent.partialApps.length})
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {inspectingStudent.partialApps.map((app) => (
                    <div key={app.id} style={{ ...cardStyle, padding: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <strong style={{ fontSize: "0.85rem" }}>{app.fee_title || "Fee"}</strong>
                        <span
                          style={{
                            fontSize: "0.7rem",
                            fontWeight: 800,
                            textTransform: "uppercase",
                            padding: "2px 7px",
                            borderRadius: 999,
                            background:
                              app.approval_source === "guardian_signature_ai"
                                ? "rgba(16, 185, 129, 0.14)"
                                : "rgba(245, 158, 11, 0.14)",
                            color:
                              app.approval_source === "guardian_signature_ai"
                                ? "#047857"
                                : "#B45309",
                          }}
                        >
                          {app.approval_source === "guardian_signature_ai"
                            ? "AI Auto-Approved"
                            : app.status}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "var(--ms-text-muted, #66564A)", marginTop: 4 }}>
                        Requested: {formatTaka(Number(app.requested_amount ?? 0), false)}
                        {app.approved_amount != null
                          ? ` · Approved: ${formatTaka(Number(app.approved_amount), false)}`
                          : ""}
                        {app.new_deadline ? ` · Deadline: ${fmtDate(app.new_deadline)}` : ""}
                      </div>
                      {(app.guardian_name || app.ai_match_score != null) && (
                        <div style={{ fontSize: "0.73rem", color: "var(--ms-text-muted, #66564A)", marginTop: 3 }}>
                          {app.guardian_name ? `Guardian: ${app.guardian_name}` : ""}
                          {app.guardian_phone ? ` (${app.guardian_phone})` : ""}
                          {app.ai_match_score != null ? ` · AI Score: ${app.ai_match_score}%` : ""}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ALERT COMPOSER MODAL */}
      {alertTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !sendingAlert) setAlertTarget(null);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 950,
            background: "rgba(17, 14, 12, 0.7)",
            backdropFilter: "blur(5px)",
            display: "grid",
            placeItems: "center",
            padding: 16,
          }}
        >
          <form
            onSubmit={(e) => void handleSendAlert(e)}
            style={{
              ...cardStyle,
              width: "100%",
              maxWidth: 460,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.35)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800 }}>
                  Send Popup &amp; Gmail Alert
                </h3>
                <p style={{ margin: "3px 0 0", fontSize: "0.78rem", color: "var(--ms-text-muted, #66564A)" }}>
                  Target: <strong>{alertTarget.label}</strong>
                  {alertTarget.email ? ` (${alertTarget.email})` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAlertTarget(null)}
                style={{ border: 0, background: "transparent", cursor: "pointer", color: "var(--ms-text-muted, #66564A)" }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {[
                {
                  kind: "payment_reminder" as const,
                  label: "Payment Reminder",
                  title: "Upcoming Fee Payment Reminder",
                  body: "Please complete your pending institutional fee payment before the due date to avoid late fees.",
                  urgent: false,
                  accent: "#D35400",
                },
                {
                  kind: "overdue_alert" as const,
                  label: "Overdue Red Alert",
                  title: "Overdue Fee Notice",
                  body: "Your institutional fee is overdue. Please settle it immediately on Neo Cash or contact the Admin office.",
                  urgent: true,
                  accent: "#B91C1C",
                },
                {
                  kind: "partial_followup" as const,
                  label: "Partial Follow-up",
                  title: "Partial Payment Follow-up",
                  body: "Please check your partial payment plan status and remaining installment deadline on your Neo Cash dashboard.",
                  urgent: false,
                  accent: "#1D4ED8",
                },
              ].map((preset) => {
                const isSelected = alertKind === preset.kind;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setAlertTitle(preset.title);
                      setAlertBody(preset.body);
                      setAlertUrgent(preset.urgent);
                      setAlertKind(preset.kind);
                    }}
                    style={{
                      padding: "5px 10px",
                      borderRadius: 999,
                      border: `1px solid ${isSelected ? preset.accent : "var(--ms-border, rgba(196, 154, 108, 0.4))"}`,
                      background: isSelected ? preset.accent : "transparent",
                      color: isSelected ? "#FFFFFF" : "var(--ms-text-main, #241A14)",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <label style={{ display: "grid", gap: 5, fontSize: "0.78rem", fontWeight: 700 }}>
              Title
              <input
                required
                value={alertTitle}
                onChange={(e) => setAlertTitle(e.target.value)}
                maxLength={160}
                style={{
                  padding: "9px 11px",
                  borderRadius: 9,
                  border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.5))",
                  background: "var(--ms-surface, #fff)",
                  color: "var(--ms-text-main, #241A14)",
                }}
              />
            </label>

            <label style={{ display: "grid", gap: 5, fontSize: "0.78rem", fontWeight: 700 }}>
              Message
              <textarea
                required
                rows={4}
                value={alertBody}
                onChange={(e) => setAlertBody(e.target.value)}
                maxLength={2000}
                style={{
                  padding: "9px 11px",
                  borderRadius: 9,
                  border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.5))",
                  background: "var(--ms-surface, #fff)",
                  color: "var(--ms-text-main, #241A14)",
                  resize: "vertical",
                }}
              />
            </label>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: "0.82rem",
                fontWeight: 700,
                color: alertUrgent ? "#B91C1C" : "var(--ms-text-main, #241A14)",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={alertUrgent}
                onChange={(e) => setAlertUrgent(e.target.checked)}
              />
              {alertUrgent ? <ShieldAlert size={15} /> : <AlertTriangle size={15} />}
              Mark as Urgent Red Alert (highlights in red popup + [URGENT] email)
            </label>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                disabled={sendingAlert}
                onClick={() => setAlertTarget(null)}
                style={{
                  padding: "9px 14px",
                  borderRadius: 9,
                  border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.45))",
                  background: "transparent",
                  color: "var(--ms-text-main, #241A14)",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sendingAlert || !alertTitle.trim() || !alertBody.trim()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "9px 16px",
                  borderRadius: 9,
                  border: 0,
                  background: alertUrgent ? "#B91C1C" : "var(--theme-color-900, #D35400)",
                  color: "#fff",
                  fontWeight: 800,
                  cursor: sendingAlert ? "wait" : "pointer",
                }}
              >
                {sendingAlert ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                {sendingAlert ? "Sending..." : "Send Alert Now"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
