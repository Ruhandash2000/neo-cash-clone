import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Layers3,
  LayoutGrid,
  Plus,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { runFeeRemindersNow } from "@/lib/fee-reminders.functions";
import { adminUpdatePendingStudentId } from "@/lib/college-identity.functions";
import {
  MAX_SECTIONS_PER_SEMESTER,
  SEMESTER_OPTIONS,
  SESSION_OPTIONS,
  YEAR_OPTIONS,
  defaultSemesterForYear,
  matchApprovedStudentsForScope,
  sortByOrdinalThenAlpha,
} from "@/lib/academic-hierarchy";

type Department = { id: string; name: string; is_archived: boolean };
type AcademicClass = {
  id: string;
  department_id: string | null;
  name: string;
  semester: string | null;
  session_year: string | null;
  is_archived: boolean;
};
type AcademicSection = { id: string; class_id: string; name: string; is_archived: boolean };
type Student = {
  id: string;
  email: string | null;
  full_name: string | null;
  student_id: string | null;
  department_id: string | null;
  class_id: string | null;
  section_id: string | null;
  semester: string | null;
  session_year: string | null;
  admission_status: string | null;
};
type Scope = {
  departmentId: string;
  classId: string;
  sectionId: string;
  sessionYear: string;
  semester: string;
};
type Editor =
  | { kind: "department"; id: string; name: string }
  | {
      kind: "class";
      id: string;
      departmentId: string;
      name: string;
      semester: string;
      sessionYear: string;
    }
  | { kind: "section"; id: string; classId: string; name: string };

type AnnouncementItem = {
  id: string;
  title: string;
  body: string;
  recipient_count: number;
  created_at: string;
};

const emptyScope = (): Scope => ({
  departmentId: "",
  classId: "",
  sectionId: "",
  sessionYear: "",
  semester: "",
});
const card: React.CSSProperties = {
  background: "var(--ms-surface, #fff)",
  border: "1px solid var(--ms-border, rgba(196,154,108,.28))",
  borderRadius: 16,
  padding: 20,
  color: "var(--ms-text-main, #241A14)",
  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
};
const field: React.CSSProperties = {
  width: "100%",
  height: 40,
  boxSizing: "border-box",
  padding: "0 12px",
  color: "var(--ms-text-main, #241A14)",
  background: "var(--ms-surface, #FFFDF9)",
  border: "1px solid var(--ms-border, rgba(196,154,108,.45))",
  borderRadius: 10,
  fontFamily: "inherit",
  fontSize: 13.5,
  outline: "none",
};
const label: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 5,
  color: "var(--ms-text-muted, #66564A)",
  fontSize: 12.5,
  fontWeight: 700,
};
const button: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 7,
  height: 40,
  padding: "0 14px",
  border: 0,
  borderRadius: 10,
  background: "var(--theme-color-900)",
  color: "#fff",
  fontSize: 13.5,
  fontWeight: 700,
  cursor: "pointer",
};

export function AcademicOperationsPanel({
  institutionId,
  readOnly = false,
}: {
  institutionId: string;
  readOnly?: boolean;
}) {
  const qc = useQueryClient();
  const [departmentName, setDepartmentName] = useState("");
  const [className, setClassName] = useState<string>("1st Year");
  const [classDepartment, setClassDepartment] = useState("");
  const [classSemester, setClassSemester] = useState<string>("1st Semester");
  const [classSession, setClassSession] = useState<string>("2026–2027");
  const [sectionName, setSectionName] = useState("");
  const [sectionClass, setSectionClass] = useState("");
  const [feeTitle, setFeeTitle] = useState("");
  const [feeAmount, setFeeAmount] = useState("");
  const [feeDate, setFeeDate] = useState("");
  const [feeCategory, setFeeCategory] = useState("Tuition");
  const [feeScope, setFeeScope] = useState<Scope>(emptyScope);
  const [alertTitle, setAlertTitle] = useState("");
  const [alertBody, setAlertBody] = useState("");
  const [alertScope, setAlertScope] = useState<Scope>(emptyScope);
  const [search, setSearch] = useState("");
  const [directoryTab, setDirectoryTab] = useState<"pending" | "approved" | "all">("pending");
  const [showArchived, setShowArchived] = useState(false);
  const [selectedDeptId, setSelectedDeptId] = useState<string | null>(null);
  const [selectedYearKey, setSelectedYearKey] = useState<string | null>(null);
  const [selectedSemesterId, setSelectedSemesterId] = useState<string | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [selectedAlert, setSelectedAlert] = useState<AnnouncementItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [assigningFee, setAssigningFee] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [runningReminders, setRunningReminders] = useState(false);
  const [lastFeeNotice, setLastFeeNotice] = useState<string | null>(null);
  const [reviewingStudentId, setReviewingStudentId] = useState<string | null>(null);
  const [editingStudentIdFor, setEditingStudentIdFor] = useState<string | null>(null);
  const [editingStudentIdValue, setEditingStudentIdValue] = useState("");
  const [savingStudentIdFor, setSavingStudentIdFor] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);

  const deptQ = useQuery({
    queryKey: ["academic", "departments", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("departments")
        .select("id,name,is_archived")
        .eq("institution_id", institutionId)
        .order("name");
      if (error) throw error;
      return (data ?? []) as Department[];
    },
  });
  const classQ = useQuery({
    queryKey: ["academic", "classes", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("classes")
        .select("id,department_id,name,semester,session_year,is_archived")
        .eq("institution_id", institutionId)
        .order("name");
      if (error) throw error;
      return (data ?? []) as AcademicClass[];
    },
  });
  const sectionQ = useQuery({
    queryKey: ["academic", "sections", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sections")
        .select("id,class_id,name,is_archived")
        .eq("institution_id", institutionId)
        .order("name");
      if (error) throw error;
      return (data ?? []) as AcademicSection[];
    },
  });
  const studentQ = useQuery({
    queryKey: ["academic", "students", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const [{ data: profiles, error: profilesError }, { data: directory, error: directoryError }] =
        await Promise.all([
          supabase
            .from("profiles")
            .select(
              "id,full_name,student_id,department_id,class_id,section_id,semester,session_year,admission_status",
            )
            .eq("institution_id", institutionId)
            .eq("role", "student")
            .order("full_name")
            .limit(500),
          supabase.from("student_directory").select("id,email").eq("institution_id", institutionId),
        ]);
      if (profilesError) throw profilesError;
      if (directoryError) throw directoryError;
      const emails = new Map((directory ?? []).map((entry) => [entry.id, entry.email]));
      return (profiles ?? []).map((profile) => ({
        ...profile,
        email: emails.get(profile.id) ?? null,
      }));
    },
  });
  const alertQ = useQuery({
    queryKey: ["institution-announcements", institutionId],
    enabled: !!institutionId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institution_announcements")
        .select("id,title,body,recipient_count,created_at")
        .eq("institution_id", institutionId)
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return data ?? [];
    },
  });

  const departments = deptQ.data ?? [];
  const classes = classQ.data ?? [];
  const sections = sectionQ.data ?? [];
  const students = useMemo(() => studentQ.data ?? [], [studentQ.data]);
  const activeDepts = departments.filter((x) => !x.is_archived);
  const activeClasses = classes.filter((x) => !x.is_archived);
  const activeSections = sections.filter((x) => !x.is_archived);
  const visibleStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter(
      (s) =>
        !q ||
        [s.full_name, s.email, s.student_id]
          .filter(Boolean)
          .some((v) => v!.toLowerCase().includes(q)),
    );
  }, [students, search]);
  const loading = deptQ.isLoading || classQ.isLoading || sectionQ.isLoading || studentQ.isLoading;
  const failed = deptQ.isError || classQ.isError || sectionQ.isError || studentQ.isError;
  const invalidate = async () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["academic"] }),
      qc.invalidateQueries({ queryKey: ["institution-announcements", institutionId] }),
      qc.invalidateQueries({ queryKey: ["fees"] }),
      qc.invalidateQueries({ queryKey: ["notifications"] }),
    ]);
  const classById = (id: string | null) => classes.find((x) => x.id === id);
  const deptName = (id: string | null) => departments.find((x) => x.id === id)?.name ?? "";
  const sectionNameById = (id: string | null) => sections.find((x) => x.id === id)?.name ?? "";
  const scopeLabel = (s: Scope) => {
    const c = classById(s.classId);
    return (
      [
        deptName(s.departmentId),
        c?.name,
        s.semester || c?.semester,
        s.sessionYear || c?.session_year,
        sectionNameById(s.sectionId),
      ]
        .filter(Boolean)
        .join(" • ") || "All approved students"
    );
  };
  const updateScope = (old: Scope, key: keyof Scope, value: string): Scope => {
    if (key === "departmentId") return { ...emptyScope(), departmentId: value };
    if (key === "classId") {
      const c = classes.find((x) => x.id === value);
      return {
        ...old,
        classId: value,
        sectionId: "",
        semester: c?.semester ?? "",
        sessionYear: c?.session_year ?? "",
      };
    }
    return { ...old, [key]: value };
  };

  const getSafeAdmissionError = (rawMessage: string | undefined, targetStudentId?: string) => {
    const msg = (rawMessage ?? "").trim();
    const normalizedId = targetStudentId?.trim().toLowerCase() ?? "";
    const conflict = normalizedId ? approvedByStudentId.get(normalizedId) : undefined;
    if (msg.toLowerCase().includes("already claimed")) {
      return conflict?.full_name
        ? `Cannot approve: Student ID "${targetStudentId}" is already claimed by ${conflict.full_name}. Click "Edit ID" to assign a unique ID.`
        : "Cannot approve: This Student ID is already claimed by another approved student. Click \"Edit ID\" to assign a unique ID.";
    }
    const allowlisted = [
      "Unauthorized:",
      "Invalid review decision",
      "Invalid transition:",
      "This registration number needs institution review",
    ];
    if (allowlisted.some((prefix) => msg.startsWith(prefix))) {
      return msg;
    }
    return "Admission review could not be saved. Refresh and try again.";
  };

  const reviewAdmission = async (
    studentId: string,
    status: "approved" | "rejected",
    registrationId?: string | null,
  ) => {
    setReviewingStudentId(studentId);
    try {
      const { error } = await supabase.rpc("admin_review_admission", {
        p_target_user_id: studentId,
        p_status: status,
      });
      if (error) {
        toast.error(getSafeAdmissionError(error.message, registrationId ?? undefined));
        return;
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["academic", "students", institutionId] }),
        qc.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
      toast.success(
        status === "approved" ? "Student admission approved." : "Student admission rejected.",
      );
    } catch {
      toast.error("Admission review could not be saved. Check your connection and try again.");
    } finally {
      setReviewingStudentId(null);
    }
  };

  const savePendingStudentId = async (targetUserId: string) => {
    const trimmed = editingStudentIdValue.trim();
    if (!trimmed) {
      toast.error("Enter a valid Student ID.");
      return;
    }
    setSavingStudentIdFor(targetUserId);
    try {
      await adminUpdatePendingStudentId({
        data: { targetUserId, studentId: trimmed },
      });
      await qc.invalidateQueries({ queryKey: ["academic", "students", institutionId] });
      setEditingStudentIdFor(null);
      setEditingStudentIdValue("");
      toast.success("Student ID updated. You can now approve this request.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update Student ID.");
    } finally {
      setSavingStudentIdFor(null);
    }
  };

  // Real-time listener for live admission requests and reviews
  useEffect(() => {
    if (!institutionId) return;
    const channel = supabase
      .channel(`academic-ops-live-${institutionId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
        },
        (payload) => {
          const type = (payload.new as { type?: string })?.type;
          if (
            type === "admission_pending" ||
            type === "admission_approved" ||
            type === "admission_rejected"
          ) {
            void qc.invalidateQueries({ queryKey: ["academic", "students", institutionId] });
            void qc.invalidateQueries({ queryKey: ["notifications"] });
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [institutionId, qc]);
  const createDept = async (e: FormEvent) => {
    e.preventDefault();
    if (!departmentName.trim()) return;
    setSaving(true);
    const { error } = await supabase
      .from("departments")
      .insert({ institution_id: institutionId, name: departmentName.trim() });
    setSaving(false);
    if (error) {
      toast.error("Could not create department. Check its name and try again.");
      return;
    }
    setDepartmentName("");
    await invalidate();
    toast.success("Department created.");
  };
  const createClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!className.trim()) return;
    setSaving(true);
    const { error } = await supabase.from("classes").insert({
      institution_id: institutionId,
      department_id: classDepartment || null,
      name: className.trim(),
      semester: classSemester.trim() || null,
      session_year: classSession.trim() || null,
    });
    setSaving(false);
    if (error) {
      toast.error("Could not create semester cohort. Check for a duplicate.");
      return;
    }
    await invalidate();
    toast.success(`${className} · ${classSemester} created.`);
  };

  const quickCreateYearSemesters = async (semCount: 2 | 3) => {
    if (!className.trim()) return;
    const startIdx = SEMESTER_OPTIONS.indexOf(
      defaultSemesterForYear(className) as (typeof SEMESTER_OPTIONS)[number],
    );
    const baseIdx = startIdx >= 0 ? startIdx : 0;
    const toCreate = SEMESTER_OPTIONS.slice(baseIdx, baseIdx + semCount);
    setSaving(true);
    let created = 0;
    for (const sem of toCreate) {
      const exists = classes.some(
        (c) =>
          (c.department_id ?? "") === classDepartment &&
          c.name === className &&
          (c.semester ?? "") === sem &&
          (c.session_year ?? "") === classSession &&
          !c.is_archived,
      );
      if (exists) continue;
      const { error } = await supabase.from("classes").insert({
        institution_id: institutionId,
        department_id: classDepartment || null,
        name: className.trim(),
        semester: sem,
        session_year: classSession.trim() || null,
      });
      if (!error) created++;
    }
    setSaving(false);
    await invalidate();
    if (created > 0) {
      toast.success(`Created ${created} semester(s) under ${className}.`);
    } else {
      toast.info(`Those semesters already exist under ${className}.`);
    }
  };

  const createSection = async (e: FormEvent) => {
    e.preventDefault();
    if (!sectionName.trim() || !sectionClass) return;
    const existingCount = activeSections.filter((s) => s.class_id === sectionClass).length;
    if (existingCount >= MAX_SECTIONS_PER_SEMESTER) {
      toast.error(`Maximum ${MAX_SECTIONS_PER_SEMESTER} sections allowed per semester.`);
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("sections")
      .insert({ institution_id: institutionId, class_id: sectionClass, name: sectionName.trim() });
    setSaving(false);
    if (error) {
      toast.error("Could not create section. Check the selected cohort and name.");
      return;
    }
    setSectionName("");
    await invalidate();
    toast.success("Section created.");
  };
  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editor || !editor.name.trim()) return;
    setSaving(true);
    let error: { message: string } | null = null;
    if (editor.kind === "department") {
      const r = await supabase
        .from("departments")
        .update({ name: editor.name.trim() })
        .eq("id", editor.id)
        .eq("institution_id", institutionId);
      error = r.error;
    } else if (editor.kind === "class") {
      const r = await supabase
        .from("classes")
        .update({
          department_id: editor.departmentId || null,
          name: editor.name.trim(),
          semester: editor.semester.trim() || null,
          session_year: editor.sessionYear.trim() || null,
        })
        .eq("id", editor.id)
        .eq("institution_id", institutionId);
      error = r.error;
    } else {
      const r = await supabase
        .from("sections")
        .update({
          name: editor.name.trim(),
          class_id: editor.classId,
        })
        .eq("id", editor.id)
        .eq("institution_id", institutionId);
      error = r.error;
    }
    setSaving(false);
    if (error) {
      toast.error("Could not update this item. Check for a duplicate.");
      return;
    }
    setEditor(null);
    await invalidate();
    toast.success("Academic structure updated.");
  };
  const archiveItem = async (kind: Editor["kind"], id: string, archived: boolean) => {
    setSaving(true);
    const values = { is_archived: !archived };
    const r =
      kind === "department"
        ? await supabase
            .from("departments")
            .update(values)
            .eq("id", id)
            .eq("institution_id", institutionId)
        : kind === "class"
          ? await supabase
              .from("classes")
              .update(values)
              .eq("id", id)
              .eq("institution_id", institutionId)
          : await supabase
              .from("sections")
              .update(values)
              .eq("id", id)
              .eq("institution_id", institutionId);
    setSaving(false);
    if (r.error) {
      toast.error("Could not update archive status.");
      return;
    }
    await invalidate();
  };

  const assignFee = async (e: FormEvent) => {
    e.preventDefault();
    if (assigningFee) return;
    const amount = Number(feeAmount);
    if (!feeTitle.trim() || !Number.isFinite(amount) || amount <= 0 || !feeDate) {
      toast.error("Enter a fee name, positive amount, and due date.");
      return;
    }
    const cleanTitle = feeTitle.trim();
    setAssigningFee(true);
    setLastFeeNotice(null);
    try {
      const { data, error } = await supabase.rpc("assign_cohort_fee", {
        p_institution_id: institutionId,
        p_title: cleanTitle,
        p_amount: amount,
        p_due_date: feeDate,
        p_category: feeCategory,
        p_department_id: feeScope.departmentId || null,
        p_class_id: feeScope.classId || null,
        p_section_id: feeScope.sectionId || null,
        p_session_year: feeScope.sessionYear || null,
        p_semester: feeScope.semester || null,
      });
      if (error) {
        toast.error("Fee assignment failed. Check the target and try again.");
        return;
      }
      const result = data as { assigned_count?: number } | null;
      const count = result?.assigned_count ?? 0;
      setFeeTitle("");
      setFeeAmount("");
      setFeeDate("");
      await invalidate();
      setLastFeeNotice(
        `Assigned "${cleanTitle}" (৳${amount}) to ${count} student(s). Late-joining students in this cohort will also receive it automatically.`,
      );
      toast.success("Fee assigned to " + count + " students.");
    } catch {
      toast.error("Fee assignment failed. Please try again.");
    } finally {
      setAssigningFee(false);
    }
  };

  const sendAlert = async (e: FormEvent) => {
    e.preventDefault();
    if (sendingAlert) return;
    if (!alertTitle.trim() || !alertBody.trim()) {
      toast.error("Enter an alert title and message.");
      return;
    }
    setSendingAlert(true);
    try {
      const { data, error } = await supabase.rpc("send_cohort_announcement", {
        p_title: alertTitle.trim(),
        p_body: alertBody.trim(),
        p_department_id: alertScope.departmentId || null,
        p_class_id: alertScope.classId || null,
        p_section_id: alertScope.sectionId || null,
        p_session_year: alertScope.sessionYear || null,
        p_semester: alertScope.semester || null,
      });
      if (error) {
        toast.error("The alert could not be sent. Check its target and try again.");
        return;
      }
      const result = data as { recipient_count?: number } | null;
      await invalidate();
      setAlertTitle("");
      setAlertBody("");
      toast.success("Alert sent to " + (result?.recipient_count ?? 0) + " students.");
    } catch {
      toast.error("The alert could not be sent. Please try again.");
    } finally {
      setSendingAlert(false);
    }
  };

  const handleRunReminders = async () => {
    if (runningReminders) return;
    setRunningReminders(true);
    try {
      const res = await runFeeRemindersNow();
      await invalidate();
      toast.success(
        `Reminders processed: ${res.student_alerts ?? 0} student alert(s), ${res.admin_alerts ?? 0} overdue admin red alert(s), ${res.emails?.sent ?? 0} email(s) sent.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to run reminders.");
    } finally {
      setRunningReminders(false);
    }
  };

  const pendingStudents = useMemo(
    () => students.filter((s) => (s.admission_status || "pending") === "pending"),
    [students],
  );
  const approvedStudents = useMemo(
    () => students.filter((s) => s.admission_status === "approved"),
    [students],
  );
  const approvedByStudentId = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of approvedStudents) {
      const key = s.student_id?.trim().toLowerCase();
      if (key && !map.has(key)) {
        map.set(key, s);
      }
    }
    return map;
  }, [approvedStudents]);
  const duplicatePendingCount = useMemo(
    () =>
      pendingStudents.filter((s) => {
        const key = s.student_id?.trim().toLowerCase();
        return Boolean(key && approvedByStudentId.has(key));
      }).length,
    [pendingStudents, approvedByStudentId],
  );
  const directoryStudents = useMemo(() => {
    const base =
      directoryTab === "pending"
        ? pendingStudents
        : directoryTab === "approved"
          ? approvedStudents
          : students;
    const q = search.trim().toLowerCase();
    return base.filter(
      (s) =>
        !q ||
        [s.full_name, s.email, s.student_id]
          .filter(Boolean)
          .some((v) => v!.toLowerCase().includes(q)),
    );
  }, [directoryTab, pendingStudents, approvedStudents, students, search]);

  const feeTargetStudents = useMemo(
    () => matchApprovedStudentsForScope(students, feeScope),
    [students, feeScope],
  );
  const alertTargetStudents = useMemo(
    () => matchApprovedStudentsForScope(students, alertScope),
    [students, alertScope],
  );

  if (!institutionId)
    return (
      <div style={card} role="alert">
        Your account is not linked to an institution. Ask the platform provisioner to complete
        setup.
      </div>
    );

  const openDeptEditor = (x: Department) =>
    setEditor({ kind: "department", id: x.id, name: x.name });
  const openClassEditor = (x: AcademicClass) =>
    setEditor({
      kind: "class",
      id: x.id,
      departmentId: x.department_id ?? "",
      name: x.name,
      semester: x.semester ?? "",
      sessionYear: x.session_year ?? "",
    });
  const openSectionEditor = (x: AcademicSection) =>
    setEditor({ kind: "section", id: x.id, classId: x.class_id, name: x.name });

  return (
    <section style={{ display: "grid", gap: 18 }}>
      <header style={{ ...card, display: "flex", alignItems: "center", gap: 14 }}>
        <div
          style={{
            width: 44,
            height: 44,
            display: "grid",
            placeItems: "center",
            borderRadius: 12,
            color: "var(--theme-color-900)",
            background: "var(--theme-transparent, rgba(251,146,60,0.12))",
            border: "1px solid var(--ms-border, rgba(196,154,108,0.25))",
          }}
        >
          <Layers3 size={22} />
        </div>
        <div>
          <h2 style={{ margin: 0, color: "var(--ms-text-main, #241A14)", fontSize: 22 }}>
            Academic operations
          </h2>
          <p style={{ margin: "4px 0 0", color: "var(--ms-text-muted, #66564A)", fontSize: 14 }}>
            {readOnly
              ? "Institution-scoped academic and student overview. Read-only access for the Head."
              : "Manage this institution's cohorts, student placement, fees, and alerts."}
          </p>
        </div>
      </header>
      {failed && (
        <div style={{ ...card, color: "#9F2D16" }} role="alert">
          Could not load this institution's records. Refresh or check your access.
        </div>
      )}

      {/* KPI SUMMARY STRIP */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(165px, 1fr))",
          gap: 12,
        }}
      >
        {(() => {
          const approvedCount = students.filter((x) => x.admission_status === "approved").length;
          const pendingCount = students.filter((x) => x.admission_status === "pending").length;
          const kpis = [
            {
              name: "Departments",
              count: activeDepts.length,
              icon: <Building2 size={16} />,
              accent: "var(--theme-color-900)",
              tint: "var(--theme-transparent, rgba(211, 84, 0, 0.08))",
            },
            {
              name: "Cohorts",
              count: activeClasses.length,
              icon: <Layers3 size={16} />,
              accent: "var(--theme-color-900)",
              tint: "var(--theme-transparent, rgba(211, 84, 0, 0.08))",
            },
            {
              name: "Sections",
              count: activeSections.length,
              icon: <LayoutGrid size={16} />,
              accent: "var(--theme-color-900)",
              tint: "var(--theme-transparent, rgba(211, 84, 0, 0.08))",
            },
            {
              name: "Approved Students",
              count: approvedCount,
              icon: <UserCheck size={16} />,
              accent: "#047857",
              tint: "rgba(4, 120, 87, 0.1)",
            },
            {
              name: "Pending Review",
              count: pendingCount,
              icon: <Clock size={16} />,
              accent: pendingCount > 0 ? "#B45309" : "var(--ms-text-muted, #66564A)",
              tint: pendingCount > 0 ? "rgba(180, 83, 9, 0.1)" : "rgba(102, 86, 74, 0.08)",
            },
          ];
          return kpis.map((kpi) => (
            <div
              key={kpi.name}
              style={{
                ...card,
                padding: "16px 18px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span
                  style={{
                    color: "var(--ms-text-muted, #66564A)",
                    fontSize: 11.5,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  {kpi.name}
                </span>
                <span
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 8,
                    background: kpi.tint,
                    color: kpi.accent,
                    display: "grid",
                    placeItems: "center",
                    flexShrink: 0,
                  }}
                >
                  {kpi.icon}
                </span>
              </div>
              <div
                style={{
                  color: kpi.name === "Approved Students" || (kpi.name === "Pending Review" && kpi.count > 0)
                    ? kpi.accent
                    : "var(--ms-text-main, #241A14)",
                  fontSize: 26,
                  fontWeight: 800,
                  lineHeight: 1.1,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {loading ? "…" : kpi.count}
              </div>
            </div>
          ));
        })()}
      </div>

      {/* CREATION FORMS (Uniform Flex Columns with Pinned 40px CTAs) */}
      {!readOnly && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: 14,
            alignItems: "stretch",
          }}
        >
          <form
            onSubmit={createDept}
            style={{
              ...card,
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 800 }}>Add department</h3>
              <p style={{ margin: "3px 0 0", fontSize: 12.5, color: "var(--ms-text-muted, #8C7A6A)" }}>
                Create a faculty or academic department.
              </p>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1 }}>
              <label style={label}>
                Department name
                <input
                  required
                  maxLength={100}
                  style={field}
                  value={departmentName}
                  onChange={(e) => setDepartmentName(e.target.value)}
                  placeholder="Computer Science"
                />
              </label>
            </div>
            <button style={{ ...button, width: "100%", marginTop: "auto" }} disabled={saving}>
              <Plus size={15} /> Create department
            </button>
          </form>

          <form
            onSubmit={createClass}
            style={{
              ...card,
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 800 }}>Add year &amp; semester</h3>
              <p style={{ margin: "3px 0 0", fontSize: 12.5, color: "var(--ms-text-muted, #8C7A6A)" }}>
                Select Department, Year (1st–5th), and Semester (1st–10th).
              </p>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
              <label style={label}>
                Department
                <select
                  style={field}
                  value={classDepartment}
                  onChange={(e) => setClassDepartment(e.target.value)}
                >
                  <option value="">Institution-wide</option>
                  {activeDepts.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={label}>
                  Academic Year
                  <select
                    style={field}
                    value={className}
                    onChange={(e) => {
                      const yr = e.target.value;
                      setClassName(yr);
                      setClassSemester(defaultSemesterForYear(yr));
                    }}
                  >
                    {YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={label}>
                  Session
                  <select
                    style={field}
                    value={classSession}
                    onChange={(e) => setClassSession(e.target.value)}
                  >
                    {SESSION_OPTIONS.map((ses) => (
                      <option key={ses} value={ses}>
                        {ses}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label style={label}>
                Semester
                <select
                  style={field}
                  value={classSemester}
                  onChange={(e) => setClassSemester(e.target.value)}
                >
                  {SEMESTER_OPTIONS.map((sem) => (
                    <option key={sem} value={sem}>
                      {sem}
                    </option>
                  ))}
                </select>
              </label>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void quickCreateYearSemesters(2)}
                  style={{
                    flex: 1,
                    padding: "6px 8px",
                    fontSize: 11.5,
                    fontWeight: 700,
                    borderRadius: 8,
                    border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                    background: "var(--theme-color-50, #FDF9F3)",
                    color: "var(--ms-text-main, #241A14)",
                    cursor: "pointer",
                  }}
                >
                  + Add 2 Semesters
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void quickCreateYearSemesters(3)}
                  style={{
                    flex: 1,
                    padding: "6px 8px",
                    fontSize: 11.5,
                    fontWeight: 700,
                    borderRadius: 8,
                    border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                    background: "var(--theme-color-50, #FDF9F3)",
                    color: "var(--ms-text-main, #241A14)",
                    cursor: "pointer",
                  }}
                >
                  + Add 3 Semesters
                </button>
              </div>
            </div>
            <button style={{ ...button, width: "100%", marginTop: "auto" }} disabled={saving}>
              <Plus size={15} /> Create semester
            </button>
          </form>

          <form
            onSubmit={createSection}
            style={{
              ...card,
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 800 }}>Add section</h3>
              <p style={{ margin: "3px 0 0", fontSize: 12.5, color: "var(--ms-text-muted, #8C7A6A)" }}>
                Up to {MAX_SECTIONS_PER_SEMESTER} sections per semester.
              </p>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 11, flex: 1 }}>
              <label style={label}>
                Parent Semester Cohort
                <select
                  required
                  style={field}
                  value={sectionClass}
                  onChange={(e) => setSectionClass(e.target.value)}
                >
                  <option value="">Choose semester</option>
                  {[...activeClasses]
                    .sort((a, b) => {
                      const dCmp = (deptName(a.department_id) || "General").localeCompare(
                        deptName(b.department_id) || "General",
                      );
                      if (dCmp !== 0) return dCmp;
                      const yCmp = sortByOrdinalThenAlpha(a.name, b.name);
                      return yCmp !== 0
                        ? yCmp
                        : sortByOrdinalThenAlpha(a.semester ?? "", b.semester ?? "");
                    })
                    .map((x) => {
                      const secCount = activeSections.filter((s) => s.class_id === x.id).length;
                      return (
                        <option key={x.id} value={x.id}>
                          {[deptName(x.department_id) || "General", x.name, x.semester, x.session_year]
                            .filter(Boolean)
                            .join(" › ")}{" "}
                          ({secCount}/{MAX_SECTIONS_PER_SEMESTER})
                        </option>
                      );
                    })}
                </select>
              </label>
              {(() => {
                const pickedCohort = activeClasses.find((c) => c.id === sectionClass);
                if (!pickedCohort) return null;
                return (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "7px 10px",
                      borderRadius: 10,
                      background: "var(--theme-color-50, #FDF9F3)",
                      border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
                      fontSize: 12,
                    }}
                  >
                    <span
                      style={{
                        color: "var(--ms-text-muted, #66564A)",
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Manage selected cohort
                    </span>
                    <div style={{ display: "inline-flex", gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => openClassEditor(pickedCohort)}
                        style={{
                          padding: "4px 10px",
                          borderRadius: 7,
                          border: "1px solid var(--theme-color-500, rgba(211, 84, 0, 0.4))",
                          background: "var(--ms-surface, #fff)",
                          color: "var(--theme-color-900, #D35400)",
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        Edit cohort
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void archiveItem("class", pickedCohort.id, pickedCohort.is_archived);
                          setSectionClass("");
                        }}
                        style={{
                          padding: "4px 9px",
                          borderRadius: 7,
                          border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                          background: "transparent",
                          color: "var(--ms-text-muted, #66564A)",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        Archive
                      </button>
                    </div>
                  </div>
                );
              })()}
              <label style={label}>
                Section name
                <input
                  required
                  maxLength={80}
                  style={field}
                  value={sectionName}
                  onChange={(e) => setSectionName(e.target.value)}
                  placeholder="Section A"
                />
              </label>
            </div>
            <button
              style={{
                ...button,
                width: "100%",
                marginTop: "auto",
                opacity: saving || !sectionClass ? 0.55 : 1,
                cursor: saving || !sectionClass ? "not-allowed" : "pointer",
              }}
              disabled={saving || !sectionClass}
            >
              <Plus size={15} /> Create section
            </button>
          </form>
        </div>
      )}

      <div style={card}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}>
            <BookOpen size={18} style={{ color: "var(--theme-color-900)" }} /> Institution structure
          </h3>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              fontSize: 12.5,
              fontWeight: 600,
              color: "var(--ms-text-muted, #66564A)",
              padding: "5px 11px",
              borderRadius: 999,
              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
              background: "var(--theme-color-50, #FDF9F3)",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              style={{ accentColor: "var(--theme-color-900)" }}
            />{" "}
            Show archived
          </label>
        </div>
        {/* INTERACTIVE HIERARCHICAL TREE EXPLORER: Department → Year → Semester → Section → Students */}
        {(() => {
          const visibleDepts = departments.filter((x) => showArchived || !x.is_archived);
          const visibleClasses = classes.filter((x) => showArchived || !x.is_archived);
          const visibleSections = sections.filter((x) => showArchived || !x.is_archived);

          const activeDeptObj = visibleDepts.find((d) => d.id === selectedDeptId) ?? null;
          const deptClasses = activeDeptObj
            ? visibleClasses.filter((c) => c.department_id === activeDeptObj.id)
            : [];
          const yearGroups = Array.from(new Set(deptClasses.map((c) => c.name))).sort(
            sortByOrdinalThenAlpha,
          );
          const yearClasses = selectedYearKey
            ? deptClasses
                .filter((c) => c.name === selectedYearKey)
                .sort((a, b) => sortByOrdinalThenAlpha(a.semester ?? "", b.semester ?? ""))
            : [];
          const semSections = selectedSemesterId
            ? visibleSections.filter((s) => s.class_id === selectedSemesterId)
            : [];
          const sectionStudents = selectedSectionId
            ? students.filter((st) => st.section_id === selectedSectionId)
            : [];

          const smallEditBtn: React.CSSProperties = {
            padding: "3px 9px",
            fontSize: 11,
            fontWeight: 700,
            borderRadius: 7,
            cursor: "pointer",
            background: "var(--ms-surface, #FFFFFF)",
            color: "var(--ms-text-main, #241A14)",
            border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
          };
          const smallArchiveBtn = (archived: boolean): React.CSSProperties => ({
            padding: "3px 9px",
            fontSize: 11,
            fontWeight: 600,
            borderRadius: 7,
            cursor: "pointer",
            background: archived ? "#047857" : "transparent",
            color: archived ? "#FFFFFF" : "var(--ms-text-muted, #66564A)",
            border: archived
              ? "1px solid #047857"
              : "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
          });

          return (
            <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 14 }}>
              <p style={{ margin: 0, fontSize: 12.5, color: "var(--ms-text-muted, #66564A)" }}>
                Click a <strong>Department</strong> → <strong>Year</strong> →{" "}
                <strong>Semester</strong> → <strong>Section</strong> to inspect and edit every
                level and see its enrolled students.
              </p>

              {/* Level 1: Department Cards */}
              {visibleDepts.length === 0 ? (
                <div style={{ padding: 18, textAlign: "center", color: "var(--ms-text-muted, #8C7A6A)", fontSize: 13 }}>
                  No departments created yet. Use &ldquo;Add department&rdquo; above to get started.
                </div>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: 10,
                  }}
                >
                  {visibleDepts.map((dept) => {
                    const isSelected = selectedDeptId === dept.id;
                    const dClasses = visibleClasses.filter((c) => c.department_id === dept.id);
                    const dYears = new Set(dClasses.map((c) => c.name)).size;
                    const dStudents = students.filter((s) => s.department_id === dept.id).length;
                    return (
                      <div
                        key={dept.id}
                        style={{
                          padding: "13px 14px",
                          borderRadius: 12,
                          border: isSelected
                            ? "1.5px solid var(--theme-color-900)"
                            : "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
                          background: isSelected
                            ? "var(--theme-transparent, rgba(211, 84, 0, 0.06))"
                            : "var(--theme-color-50, #FDF9F3)",
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isSelected) {
                              setSelectedDeptId(null);
                              setSelectedYearKey(null);
                              setSelectedSemesterId(null);
                              setSelectedSectionId(null);
                            } else {
                              setSelectedDeptId(dept.id);
                              setSelectedYearKey(null);
                              setSelectedSemesterId(null);
                              setSelectedSectionId(null);
                            }
                          }}
                          style={{
                            background: "none",
                            border: "none",
                            padding: 0,
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            textAlign: "left",
                            width: "100%",
                          }}
                        >
                          <div>
                            <div style={{ fontSize: 14.5, fontWeight: 800, color: "var(--ms-text-main, #241A14)" }}>
                              {dept.name}
                              {dept.is_archived && (
                                <span style={{ fontSize: 11, fontWeight: 500, marginLeft: 6, opacity: 0.7 }}>
                                  (archived)
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 11.5, color: "var(--ms-text-muted, #66564A)", marginTop: 2 }}>
                              {dYears} yr · {dClasses.length} sem · {dStudents} student(s)
                            </div>
                          </div>
                          {isSelected ? (
                            <ChevronDown size={16} color="var(--theme-color-900)" />
                          ) : (
                            <ChevronRight size={16} color="var(--ms-text-muted, #8C7A6A)" />
                          )}
                        </button>
                        {!readOnly && (
                          <div style={{ display: "flex", gap: 6 }}>
                            <button type="button" style={smallEditBtn} onClick={() => openDeptEditor(dept)}>
                              Edit
                            </button>
                            <button
                              type="button"
                              style={smallArchiveBtn(dept.is_archived)}
                              onClick={() => void archiveItem("department", dept.id, dept.is_archived)}
                            >
                              {dept.is_archived ? "Restore" : "Archive"}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Level 2: Years inside Selected Department */}
              {activeDeptObj && (
                <div
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
                    background: "var(--ms-surface, #FFFFFF)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 800, color: "var(--ms-text-main, #241A14)" }}>
                    {activeDeptObj.name} › Academic Years ({yearGroups.length})
                  </div>
                  {yearGroups.length === 0 ? (
                    <p style={{ margin: 0, fontSize: 12.5, color: "var(--ms-text-muted, #8C7A6A)" }}>
                      No years configured under {activeDeptObj.name} yet.
                    </p>
                  ) : (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {yearGroups.map((yr) => {
                        const yrSelected = selectedYearKey === yr;
                        const semCount = deptClasses.filter((c) => c.name === yr).length;
                        return (
                          <button
                            key={yr}
                            type="button"
                            onClick={() => {
                              setSelectedYearKey(yrSelected ? null : yr);
                              setSelectedSemesterId(null);
                              setSelectedSectionId(null);
                            }}
                            style={{
                              padding: "8px 14px",
                              borderRadius: 10,
                              cursor: "pointer",
                              border: yrSelected
                                ? "1.5px solid var(--theme-color-900)"
                                : "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                              background: yrSelected
                                ? "var(--theme-color-900)"
                                : "var(--theme-color-50, #FDF9F3)",
                              color: yrSelected ? "#FFFFFF" : "var(--ms-text-main, #241A14)",
                              fontSize: 13,
                              fontWeight: 700,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 8,
                            }}
                          >
                            <span>{yr}</span>
                            <span
                              style={{
                                fontSize: 11,
                                opacity: 0.85,
                                padding: "1px 6px",
                                borderRadius: 999,
                                background: yrSelected
                                  ? "rgba(255,255,255,0.2)"
                                  : "rgba(102,86,74,0.1)",
                              }}
                            >
                              {semCount} sem
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Level 3: Semesters inside Selected Year */}
                  {selectedYearKey && (
                    <div
                      style={{
                        marginTop: 4,
                        paddingTop: 12,
                        borderTop: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 800, color: "var(--ms-text-main, #241A14)" }}>
                        {selectedYearKey} › Semesters ({yearClasses.length})
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
                          gap: 9,
                        }}
                      >
                        {yearClasses.map((sem) => {
                          const semSelected = selectedSemesterId === sem.id;
                          const secCount = visibleSections.filter((s) => s.class_id === sem.id).length;
                          const stCount = students.filter((s) => s.class_id === sem.id).length;
                          return (
                            <div
                              key={sem.id}
                              style={{
                                padding: "10px 12px",
                                borderRadius: 10,
                                border: semSelected
                                  ? "1.5px solid var(--theme-color-900)"
                                  : "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
                                background: semSelected
                                  ? "var(--theme-transparent, rgba(211, 84, 0, 0.06))"
                                  : "var(--theme-color-50, #FDF9F3)",
                                display: "flex",
                                flexDirection: "column",
                                gap: 7,
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedSemesterId(semSelected ? null : sem.id);
                                  setSelectedSectionId(null);
                                }}
                                style={{
                                  background: "none",
                                  border: "none",
                                  padding: 0,
                                  cursor: "pointer",
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  textAlign: "left",
                                  width: "100%",
                                }}
                              >
                                <div>
                                  <div style={{ fontSize: 13.5, fontWeight: 800, color: "var(--ms-text-main, #241A14)" }}>
                                    {sem.semester || sem.name}
                                  </div>
                                  <div style={{ fontSize: 11.5, color: "var(--ms-text-muted, #66564A)" }}>
                                    {sem.session_year || "No session"} · {secCount}/{MAX_SECTIONS_PER_SEMESTER} sec · {stCount} student(s)
                                  </div>
                                </div>
                                {semSelected ? (
                                  <ChevronDown size={15} color="var(--theme-color-900)" />
                                ) : (
                                  <ChevronRight size={15} color="var(--ms-text-muted, #8C7A6A)" />
                                )}
                              </button>
                              {!readOnly && (
                                <div style={{ display: "flex", gap: 6 }}>
                                  <button type="button" style={smallEditBtn} onClick={() => openClassEditor(sem)}>
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    style={smallArchiveBtn(sem.is_archived)}
                                    onClick={() => void archiveItem("class", sem.id, sem.is_archived)}
                                  >
                                    {sem.is_archived ? "Restore" : "Archive"}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Level 4: Sections & Student Roster inside Selected Semester */}
                  {selectedSemesterId && (
                    <div
                      style={{
                        marginTop: 4,
                        paddingTop: 12,
                        borderTop: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 800, color: "var(--ms-text-main, #241A14)" }}>
                        Sections ({semSections.length} / {MAX_SECTIONS_PER_SEMESTER} max)
                      </div>
                      {semSections.length === 0 ? (
                        <p style={{ margin: 0, fontSize: 12.5, color: "var(--ms-text-muted, #8C7A6A)" }}>
                          No sections added to this semester yet. Use &ldquo;Add section&rdquo; above.
                        </p>
                      ) : (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                          {semSections.map((sec) => {
                            const secSelected = selectedSectionId === sec.id;
                            const count = students.filter((st) => st.section_id === sec.id).length;
                            return (
                              <div
                                key={sec.id}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 8,
                                  padding: "7px 10px",
                                  borderRadius: 10,
                                  border: secSelected
                                    ? "1.5px solid var(--theme-color-900)"
                                    : "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
                                  background: secSelected
                                    ? "var(--theme-transparent, rgba(211, 84, 0, 0.08))"
                                    : "var(--theme-color-50, #FDF9F3)",
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={() => setSelectedSectionId(secSelected ? null : sec.id)}
                                  style={{
                                    background: "none",
                                    border: "none",
                                    padding: 0,
                                    cursor: "pointer",
                                    fontSize: 13,
                                    fontWeight: 800,
                                    color: "var(--ms-text-main, #241A14)",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 6,
                                  }}
                                >
                                  <span>{sec.name}</span>
                                  <span style={{ fontSize: 11, fontWeight: 600, color: "var(--ms-text-muted, #66564A)" }}>
                                    ({count} student{count === 1 ? "" : "s"})
                                  </span>
                                </button>
                                {!readOnly && (
                                  <>
                                    <button type="button" style={smallEditBtn} onClick={() => openSectionEditor(sec)}>
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      style={smallArchiveBtn(sec.is_archived)}
                                      onClick={() => void archiveItem("section", sec.id, sec.is_archived)}
                                    >
                                      {sec.is_archived ? "Restore" : "Archive"}
                                    </button>
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {selectedSectionId && (
                        <div
                          style={{
                            marginTop: 4,
                            padding: 12,
                            borderRadius: 10,
                            background: "var(--theme-color-50, #FDF9F3)",
                            border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                          }}
                        >
                          <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 8 }}>
                            Enrolled Students in {sectionNameById(selectedSectionId)} ({sectionStudents.length})
                          </div>
                          {sectionStudents.length === 0 ? (
                            <p style={{ margin: 0, fontSize: 12.5, color: "var(--ms-text-muted, #8C7A6A)" }}>
                              No students assigned to this section yet.
                            </p>
                          ) : (
                            <div style={{ display: "grid", gap: 6 }}>
                              {sectionStudents.map((st) => (
                                <div
                                  key={st.id}
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 10,
                                    padding: "7px 10px",
                                    borderRadius: 8,
                                    background: "var(--ms-surface, #FFFFFF)",
                                    border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
                                    fontSize: 12.5,
                                  }}
                                >
                                  <div>
                                    <strong>{st.full_name || "Unnamed"}</strong>{" "}
                                    <span style={{ color: "var(--ms-text-muted, #8C7A6A)" }}>
                                      · ID: {st.student_id || "—"}
                                    </span>
                                    <div style={{ fontSize: 11.5, color: "var(--ms-text-muted, #8C7A6A)" }}>
                                      {st.email || "No email"}
                                    </div>
                                  </div>
                                  <span
                                    style={{
                                      fontSize: 11,
                                      fontWeight: 700,
                                      padding: "2px 8px",
                                      borderRadius: 999,
                                      background:
                                        st.admission_status === "approved"
                                          ? "rgba(4, 120, 87, 0.12)"
                                          : "rgba(217, 119, 6, 0.12)",
                                      color: st.admission_status === "approved" ? "#047857" : "#B45309",
                                      textTransform: "capitalize",
                                    }}
                                  >
                                    {st.admission_status || "pending"}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* PROFESSIONAL STUDENT DIRECTORY (Pop-out Pending Queue + Approved Tab) */}
      <div style={card}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}>
              <Users size={18} style={{ color: "var(--theme-color-900)" }} /> Student directory
            </h3>
            <p style={{ margin: "3px 0 0", fontSize: 12.5, color: "var(--ms-text-muted, #8C7A6A)" }}>
              Pending admission requests pop out first; approved students stay neatly organized in their own tab.
            </p>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(
              [
                { id: "pending", label: `Pending Review (${pendingStudents.length})` },
                { id: "approved", label: `Approved (${approvedStudents.length})` },
                { id: "all", label: `All (${students.length})` },
              ] as const
            ).map((tab) => {
              const active = directoryTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDirectoryTab(tab.id)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    border: active
                      ? "1.5px solid var(--theme-color-900)"
                      : "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                    background: active ? "var(--theme-color-900)" : "var(--theme-color-50, #FDF9F3)",
                    color: active ? "#FFFFFF" : "var(--ms-text-main, #241A14)",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Highlighted Pending Queue Pop-Out Banner */}
        {!readOnly && pendingStudents.length > 0 && directoryTab !== "pending" && (
          <div
            style={{
              marginBottom: 12,
              padding: "10px 14px",
              borderRadius: 12,
              background: "rgba(217, 119, 6, 0.09)",
              border: "1px solid rgba(217, 119, 6, 0.3)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
              fontSize: 13,
            }}
          >
            <span style={{ color: "#92400E", fontWeight: 700 }}>
              {pendingStudents.length} student admission request(s) waiting for your approval.
              {duplicatePendingCount > 0 && (
                <span style={{ color: "#B91C1C", marginLeft: 8 }}>
                  ({duplicatePendingCount} duplicate Student ID conflict
                  {duplicatePendingCount > 1 ? "s" : ""} — click Edit ID to resolve)
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setDirectoryTab("pending")}
              style={{
                padding: "5px 12px",
                borderRadius: 8,
                border: "none",
                background: "#B45309",
                color: "#FFFFFF",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Review Pending
            </button>
          </div>
        )}

        <label style={{ ...label, maxWidth: 420 }}>
          Search by name, email, or student ID
          <input
            style={field}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search this institution"
          />
        </label>
        <div style={{ overflowX: "auto", marginTop: 12 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 740 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "var(--ms-text-muted, #66564A)", fontSize: 12 }}>
                {["Student", "ID", "Academic group", "Status", "Action"].map((x) => (
                  <th
                    key={x}
                    style={{
                      padding: "10px 8px",
                      borderBottom: "1px solid var(--ms-border, #E7D8C8)",
                    }}
                  >
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {directoryStudents.map((s) => {
                const c = classById(s.class_id);
                const placement = [
                  deptName(s.department_id),
                  c?.name,
                  s.semester || c?.semester,
                  s.session_year || c?.session_year,
                  sectionNameById(s.section_id),
                ]
                  .filter(Boolean)
                  .join(" • ");
                const stStatus = s.admission_status || "pending";
                const normalizedStudentId = s.student_id?.trim().toLowerCase() ?? "";
                const idConflict =
                  stStatus === "pending" && normalizedStudentId
                    ? approvedByStudentId.get(normalizedStudentId)
                    : undefined;
                const isEditingId = editingStudentIdFor === s.id;
                return (
                  <tr key={s.id}>
                    <td style={{ padding: 10, borderBottom: "1px solid var(--ms-border, #F1E8DD)" }}>
                      <strong style={{ color: "var(--ms-text-main, inherit)" }}>
                        {s.full_name || "Name not set"}
                      </strong>
                      <div style={{ color: "var(--ms-text-dim, #8C7A6A)", fontSize: 12 }}>
                        {s.email || "Email unavailable"}
                      </div>
                    </td>
                    <td
                      style={{
                        padding: 10,
                        borderBottom: "1px solid var(--ms-border, #F1E8DD)",
                        color: "var(--ms-text-main, inherit)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {isEditingId ? (
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <input
                            style={{ ...field, width: 150, height: 32, padding: "0 8px", fontSize: 12.5 }}
                            value={editingStudentIdValue}
                            onChange={(e) => setEditingStudentIdValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void savePendingStudentId(s.id);
                              } else if (e.key === "Escape") {
                                setEditingStudentIdFor(null);
                                setEditingStudentIdValue("");
                              }
                            }}
                            placeholder="Unique Student ID"
                            maxLength={128}
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={savingStudentIdFor === s.id}
                            onClick={() => void savePendingStudentId(s.id)}
                            style={{ ...button, height: 30, padding: "0 10px", fontSize: 11.5, background: "#047857" }}
                          >
                            {savingStudentIdFor === s.id ? "Saving…" : "Save"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStudentIdFor(null);
                              setEditingStudentIdValue("");
                            }}
                            style={{
                              ...button,
                              height: 30,
                              padding: "0 10px",
                              fontSize: 11.5,
                              background: "transparent",
                              color: "var(--ms-text-muted, #66564A)",
                              border: "1px solid var(--ms-border, #E7D8C8)",
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <span style={{ fontWeight: idConflict ? 700 : 500 }}>
                            {s.student_id || "—"}
                          </span>
                          {idConflict && (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                width: "fit-content",
                                fontSize: 11,
                                fontWeight: 700,
                                color: "#B91C1C",
                                background: "rgba(185, 28, 28, 0.12)",
                                border: "1px solid rgba(185, 28, 28, 0.3)",
                                borderRadius: 999,
                                padding: "2px 8px",
                              }}
                            >
                              Claimed by {idConflict.full_name || "approved student"}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td
                      style={{
                        padding: 10,
                        borderBottom: "1px solid var(--ms-border, #F1E8DD)",
                        color: "var(--ms-text-muted, inherit)",
                        fontSize: 13,
                      }}
                    >
                      {placement || "Placement not set"}
                    </td>
                    <td style={{ padding: 10, borderBottom: "1px solid var(--ms-border, #F1E8DD)" }}>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "2px 9px",
                          borderRadius: 999,
                          fontSize: 11.5,
                          fontWeight: 700,
                          textTransform: "capitalize",
                          background:
                            stStatus === "approved"
                              ? "rgba(4, 120, 87, 0.12)"
                              : stStatus === "rejected"
                                ? "rgba(185, 28, 28, 0.1)"
                                : "rgba(217, 119, 6, 0.14)",
                          color:
                            stStatus === "approved"
                              ? "#047857"
                              : stStatus === "rejected"
                                ? "#B91C1C"
                                : "#B45309",
                        }}
                      >
                        {stStatus === "approved" && <CheckCircle2 size={12} />}
                        {stStatus}
                      </span>
                    </td>
                    <td style={{ padding: 10, borderBottom: "1px solid var(--ms-border, #F1E8DD)" }}>
                      {stStatus === "pending" ? (
                        readOnly ? (
                          "Awaiting admin review"
                        ) : (
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {!isEditingId && (
                              <button
                                type="button"
                                style={{
                                  ...button,
                                  height: 32,
                                  padding: "0 10px",
                                  fontSize: 12,
                                  background: idConflict ? "#B45309" : "rgba(140, 122, 106, 0.22)",
                                  color: idConflict ? "#FFFFFF" : "var(--ms-text-main, inherit)",
                                }}
                                onClick={() => {
                                  setEditingStudentIdFor(s.id);
                                  setEditingStudentIdValue(s.student_id ?? "");
                                }}
                              >
                                Edit ID
                              </button>
                            )}
                            <button
                              type="button"
                              style={{
                                ...button,
                                height: 32,
                                padding: "0 12px",
                                fontSize: 12,
                                background: idConflict ? "rgba(4, 120, 87, 0.35)" : "#047857",
                                opacity: idConflict ? 0.6 : 1,
                                cursor: idConflict || reviewingStudentId === s.id ? "not-allowed" : "pointer",
                              }}
                              title={
                                idConflict
                                  ? `Student ID already claimed by ${idConflict.full_name || "an approved student"}. Click Edit ID first.`
                                  : "Approve student admission"
                              }
                              disabled={reviewingStudentId === s.id || Boolean(idConflict)}
                              onClick={() => void reviewAdmission(s.id, "approved", s.student_id)}
                            >
                              {reviewingStudentId === s.id ? "Saving…" : "Approve"}
                            </button>
                            <button
                              type="button"
                              style={{ ...button, height: 32, padding: "0 12px", fontSize: 12, background: "#B91C1C" }}
                              disabled={reviewingStudentId === s.id}
                              onClick={() => void reviewAdmission(s.id, "rejected", s.student_id)}
                            >
                              Reject
                            </button>
                          </div>
                        )
                      ) : (
                        <span style={{ fontSize: 12, color: "var(--ms-text-muted, #8C7A6A)" }}>
                          Verified
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!loading && directoryStudents.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    style={{
                      padding: 20,
                      color: "var(--ms-text-dim, #8C7A6A)",
                      textAlign: "center",
                    }}
                  >
                    {directoryTab === "pending"
                      ? "All caught up! No pending admission requests."
                      : "No students found matching your filter."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))",
          gap: 14,
        }}
      >
        {!readOnly && (
          <form onSubmit={assignFee} style={{ ...card, display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0 }}>Assign a cohort fee</h3>
            <label style={label}>
              Fee title
              <input
                required
                maxLength={160}
                style={field}
                value={feeTitle}
                onChange={(e) => setFeeTitle(e.target.value)}
                placeholder="Semester tuition fee"
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label style={label}>
                Amount (BDT)
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  style={field}
                  value={feeAmount}
                  onChange={(e) => setFeeAmount(e.target.value)}
                />
              </label>
              <label style={label}>
                Due date
                <input
                  required
                  type="date"
                  style={field}
                  value={feeDate}
                  onChange={(e) => setFeeDate(e.target.value)}
                />
              </label>
            </div>
            <label style={label}>
              Category
              <select
                style={field}
                value={feeCategory}
                onChange={(e) => setFeeCategory(e.target.value)}
              >
                {["Tuition", "Lab & Tech", "Library", "Exam", "Hostel", "Transport"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <ScopeFields
              scope={feeScope}
              departments={activeDepts}
              classes={activeClasses}
              sections={activeSections}
              onChange={(key, value) => setFeeScope((s) => updateScope(s, key, value))}
            />
            <p style={{ margin: 0, color: "var(--ms-text-dim, #8C7A6A)", fontSize: 12 }}>
              Target: <strong style={{ color: "var(--ms-text-main, #241A14)" }}>{scopeLabel(feeScope)}</strong>{" "}
              ·{" "}
              <span
                style={{
                  fontWeight: 700,
                  color: feeTargetStudents.length > 0 ? "#047857" : "#B45309",
                }}
              >
                Matches {feeTargetStudents.length} approved student(s)
              </span>
            </p>
            <button
              type="submit"
              style={{
                ...button,
                opacity: assigningFee ? 0.65 : 1,
                cursor: assigningFee ? "not-allowed" : "pointer",
              }}
              disabled={assigningFee}
            >
              <Plus size={16} /> {assigningFee ? "Assigning fee..." : "Assign fee"}
            </button>
            {lastFeeNotice && (
              <p
                role="status"
                style={{
                  margin: 0,
                  padding: "8px 10px",
                  borderRadius: 8,
                  background: "rgba(4, 120, 87, 0.1)",
                  color: "#047857",
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {lastFeeNotice}
              </p>
            )}
          </form>
        )}
        <div style={{ display: "grid", gap: 14 }}>
          {!readOnly && (
            <form onSubmit={sendAlert} style={{ ...card, display: "grid", gap: 10 }}>
              <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                <Bell size={18} /> Send an alert
              </h3>
              <label style={label}>
                Alert title
                <input
                  required
                  maxLength={120}
                  style={field}
                  value={alertTitle}
                  onChange={(e) => setAlertTitle(e.target.value)}
                />
              </label>
              <label style={label}>
                Message
                <textarea
                  required
                  maxLength={2000}
                  style={{ ...field, minHeight: 86 }}
                  value={alertBody}
                  onChange={(e) => setAlertBody(e.target.value)}
                />
              </label>
              <ScopeFields
                scope={alertScope}
                departments={activeDepts}
                classes={activeClasses}
                sections={activeSections}
                onChange={(key, value) => setAlertScope((s) => updateScope(s, key, value))}
              />
              <p style={{ margin: 0, color: "var(--ms-text-dim, #8C7A6A)", fontSize: 12 }}>
                Target: <strong style={{ color: "var(--ms-text-main, #241A14)" }}>{scopeLabel(alertScope)}</strong>{" "}
                ·{" "}
                <span
                  style={{
                    fontWeight: 700,
                    color: alertTargetStudents.length > 0 ? "#047857" : "#B45309",
                  }}
                >
                  Matches {alertTargetStudents.length} approved student(s)
                </span>
              </p>
              <button
                type="submit"
                style={{
                  ...button,
                  opacity: sendingAlert ? 0.65 : 1,
                  cursor: sendingAlert ? "not-allowed" : "pointer",
                }}
                disabled={sendingAlert}
              >
                <Bell size={16} /> {sendingAlert ? "Sending alert..." : "Send alert"}
              </button>
              <button
                type="button"
                onClick={() => void handleRunReminders()}
                disabled={runningReminders}
                style={{
                  ...button,
                  background: "rgba(220, 38, 38, 0.1)",
                  color: "#B91C1C",
                  border: "1px solid rgba(220, 38, 38, 0.28)",
                  opacity: runningReminders ? 0.65 : 1,
                  cursor: runningReminders ? "not-allowed" : "pointer",
                }}
              >
                <Bell size={16} />{" "}
                {runningReminders ? "Processing reminders..." : "Run due fee reminders now"}
              </button>
            </form>
          )}

          <div style={card}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: "var(--ms-text-main, inherit)" }}>
                Recent alerts
              </h3>
              <span style={{ fontSize: 11.5, color: "var(--ms-text-muted, #8C7A6A)" }}>
                Click any alert to inspect
              </span>
            </div>
            {(alertQ.data ?? []).length === 0 ? (
              <p style={{ margin: 0, color: "var(--ms-text-dim, #8C7A6A)", fontSize: 13 }}>
                No alerts have been sent yet.
              </p>
            ) : (
              <div style={{ display: "grid", gap: 8 }}>
                {(alertQ.data ?? []).map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    onClick={() => setSelectedAlert(x as AnnouncementItem)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "11px 13px",
                      borderRadius: 11,
                      border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
                      background: "var(--theme-color-50, #FDF9F3)",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <strong style={{ fontSize: 13.5, color: "var(--ms-text-main, #241A14)" }}>
                        {x.title}
                      </strong>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: "rgba(4, 120, 87, 0.12)",
                          color: "#047857",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {x.recipient_count} recipient(s)
                      </span>
                    </div>
                    <p
                      style={{
                        margin: 0,
                        fontSize: 12.5,
                        color: "var(--ms-text-muted, #66564A)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {x.body}
                    </p>
                    <small style={{ color: "var(--ms-text-dim, #8C7A6A)", fontSize: 11 }}>
                      {new Date(x.created_at).toLocaleString()} · View details →
                    </small>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {editor && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit academic structure"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(0, 0, 0, 0.65)",
            backdropFilter: "blur(4px)",
            display: "grid",
            placeItems: "center",
            padding: 18,
          }}
          onClick={(e) => e.target === e.currentTarget && setEditor(null)}
        >
          <form
            onSubmit={saveEdit}
            style={{
              ...card,
              width: "min(100%,430px)",
              display: "grid",
              gap: 12,
              boxShadow: "0 20px 45px rgba(0,0,0,0.5)",
            }}
          >
            <h3 style={{ margin: 0, color: "var(--ms-text-main, inherit)" }}>
              Edit {editor.kind === "class" ? "Semester Cohort" : editor.kind}
            </h3>
            {editor.kind === "class" ? (
              <>
                <label style={label}>
                  Department
                  <select
                    style={field}
                    value={editor.departmentId}
                    onChange={(e) => setEditor({ ...editor, departmentId: e.target.value })}
                  >
                    <option value="">General (Institution-wide)</option>
                    {activeDepts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={label}>
                  Academic Year
                  <select
                    required
                    style={field}
                    value={editor.name}
                    onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                  >
                    {!YEAR_OPTIONS.includes(editor.name as (typeof YEAR_OPTIONS)[number]) &&
                      editor.name && <option value={editor.name}>{editor.name} (current)</option>}
                    {YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={label}>
                  Semester / Term
                  <select
                    style={field}
                    value={editor.semester}
                    onChange={(e) => setEditor({ ...editor, semester: e.target.value })}
                  >
                    <option value="">None</option>
                    {!SEMESTER_OPTIONS.includes(
                      editor.semester as (typeof SEMESTER_OPTIONS)[number],
                    ) &&
                      editor.semester && (
                        <option value={editor.semester}>{editor.semester} (current)</option>
                      )}
                    {SEMESTER_OPTIONS.map((sem) => (
                      <option key={sem} value={sem}>
                        {sem}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={label}>
                  Session
                  <select
                    style={field}
                    value={editor.sessionYear}
                    onChange={(e) => setEditor({ ...editor, sessionYear: e.target.value })}
                  >
                    <option value="">None</option>
                    {!SESSION_OPTIONS.includes(
                      editor.sessionYear as (typeof SESSION_OPTIONS)[number],
                    ) &&
                      editor.sessionYear && (
                        <option value={editor.sessionYear}>{editor.sessionYear} (current)</option>
                      )}
                    {SESSION_OPTIONS.map((ses) => (
                      <option key={ses} value={ses}>
                        {ses}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <label style={label}>
                Name
                <input
                  required
                  maxLength={100}
                  style={field}
                  value={editor.name}
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                />
              </label>
            )}
            {editor.kind === "section" && (
              <label style={label}>
                Parent Year / Semester
                <select
                  style={field}
                  value={editor.classId}
                  onChange={(e) => setEditor({ ...editor, classId: e.target.value })}
                >
                  {activeClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {[deptName(c.department_id) || "General", c.name, c.semester, c.session_year]
                        .filter(Boolean)
                        .join(" › ")}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={() => setEditor(null)}
                style={{
                  ...button,
                  background: "var(--ms-surface, #66564A)",
                  color: "var(--ms-text-main, #fff)",
                  border: "1px solid var(--ms-border, rgba(196,154,108,.35))",
                }}
              >
                Cancel
              </button>
              <button type="submit" disabled={saving} style={button}>
                Save changes
              </button>
            </div>
          </form>
        </div>
      )}
      {/* ALERT DETAIL POP-OUT MODAL */}
      {selectedAlert && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Alert details"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(0, 0, 0, 0.6)",
            backdropFilter: "blur(4px)",
            display: "grid",
            placeItems: "center",
            padding: 18,
          }}
          onClick={(e) => e.target === e.currentTarget && setSelectedAlert(null)}
        >
          <div
            style={{
              ...card,
              width: "min(100%, 480px)",
              display: "flex",
              flexDirection: "column",
              gap: 12,
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.35)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Bell size={18} color="var(--theme-color-900)" />
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{selectedAlert.title}</h3>
              </div>
              <button
                type="button"
                aria-label="Close alert details"
                onClick={() => setSelectedAlert(null)}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--ms-text-muted, #66564A)",
                  cursor: "pointer",
                }}
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 12 }}>
              <span
                style={{
                  padding: "3px 10px",
                  borderRadius: 999,
                  background: "rgba(4, 120, 87, 0.12)",
                  color: "#047857",
                  fontWeight: 700,
                }}
              >
                Delivered to {selectedAlert.recipient_count} student(s)
              </span>
              <span style={{ color: "var(--ms-text-muted, #8C7A6A)", alignSelf: "center" }}>
                {new Date(selectedAlert.created_at).toLocaleString()}
              </span>
            </div>
            <div
              style={{
                padding: "12px 14px",
                borderRadius: 12,
                background: "var(--theme-color-50, #FDF9F3)",
                border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
                fontSize: 13.5,
                lineHeight: 1.55,
                whiteSpace: "pre-wrap",
              }}
            >
              {selectedAlert.body}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" style={button} onClick={() => setSelectedAlert(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function StructureList<T extends { id: string; is_archived: boolean }>({
  title,
  items,
  labelText,
  onEdit,
  onArchive,
  readOnly,
}: {
  title: string;
  items: T[];
  labelText: (item: T) => string;
  onEdit: (item: T) => void;
  onArchive: (item: T) => void;
  readOnly: boolean;
}) {
  return (
    <div
      style={{
        padding: 14,
        borderRadius: 12,
        background: "var(--ms-surface-blue, #FFF9F0)",
        border: "1px solid var(--ms-border, rgba(196,154,108,.25))",
        display: "flex",
        flexDirection: "column",
        minHeight: 200,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 10,
          paddingBottom: 8,
          borderBottom: "1px solid var(--ms-border, rgba(196,154,108,.2))",
        }}
      >
        <strong style={{ color: "var(--ms-text-main, #241A14)", fontSize: 13.5, fontWeight: 800 }}>
          {title}
        </strong>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: "var(--ms-text-muted, #66564A)",
            background: "var(--ms-surface, #FFFFFF)",
            border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
            padding: "2px 8px",
            borderRadius: 999,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p style={{ color: "var(--ms-text-dim, #8C7A6A)", fontSize: 13, margin: "8px 0" }}>
          Nothing configured yet.
        </p>
      ) : (
        <ul
          style={{
            listStyle: "none",
            padding: 0,
            margin: 0,
            display: "grid",
            gap: 8,
            maxHeight: 460,
            overflowY: "auto",
            paddingRight: 4,
          }}
        >
          {items.map((x) => (
            <li
              key={x.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 8,
                alignItems: "center",
                fontSize: 13,
                padding: "8px 10px",
                borderRadius: 8,
                background: "var(--ms-surface, rgba(255, 255, 255, 0.7))",
                border: "1px solid var(--ms-border, rgba(196,154,108,.2))",
              }}
            >
              <span
                style={{
                  color: "var(--ms-text-main, #241A14)",
                  fontWeight: 500,
                  wordBreak: "break-word",
                }}
              >
                {labelText(x)}
                {x.is_archived && (
                  <span
                    style={{
                      color: "var(--ms-text-dim, #8C7A6A)",
                      fontStyle: "italic",
                      fontSize: 11,
                      marginLeft: 6,
                    }}
                  >
                    • archived
                  </span>
                )}
              </span>
              {!readOnly && (
                <span style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    style={{
                      padding: "4px 10px",
                      fontSize: 11.5,
                      fontWeight: 700,
                      borderRadius: 7,
                      cursor: "pointer",
                      background: "var(--theme-color-50, #FDF9F3)",
                      color: "var(--ms-text-main, #241A14)",
                      border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                    }}
                    onClick={() => onEdit(x)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    style={{
                      padding: "4px 10px",
                      fontSize: 11.5,
                      fontWeight: 600,
                      borderRadius: 7,
                      cursor: "pointer",
                      background: x.is_archived ? "#047857" : "transparent",
                      color: x.is_archived ? "#FFFFFF" : "var(--ms-text-muted, #66564A)",
                      border: x.is_archived
                        ? "1px solid #047857"
                        : "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
                    }}
                    onClick={() => onArchive(x)}
                  >
                    {x.is_archived ? "Restore" : "Archive"}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ScopeFields({
  scope,
  departments,
  classes,
  sections,
  onChange,
}: {
  scope: Scope;
  departments: Department[];
  classes: AcademicClass[];
  sections: AcademicSection[];
  onChange: (key: keyof Scope, value: string) => void;
}) {
  const cohorts = classes
    .filter((x) => !scope.departmentId || x.department_id === scope.departmentId)
    .sort((a, b) => {
      const yrCmp = sortByOrdinalThenAlpha(a.name, b.name);
      return yrCmp !== 0 ? yrCmp : sortByOrdinalThenAlpha(a.semester ?? "", b.semester ?? "");
    });
  const classSections = sections.filter((x) => !scope.classId || x.class_id === scope.classId);
  const selectedCohort = scope.classId ? cohorts.find((x) => x.id === scope.classId) : undefined;
  const sessions = Array.from(
    new Set(
      (selectedCohort ? [selectedCohort] : cohorts)
        .map((x) => x.session_year)
        .filter((v): v is string => Boolean(v)),
    ),
  ).sort();
  const semesters = Array.from(
    new Set(
      (selectedCohort ? [selectedCohort] : cohorts)
        .map((x) => x.semester)
        .filter((v): v is string => Boolean(v)),
    ),
  ).sort(sortByOrdinalThenAlpha);

  return (
    <div
      style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 8 }}
    >
      <label style={label}>
        Department
        <select
          style={field}
          value={scope.departmentId}
          onChange={(e) => onChange("departmentId", e.target.value)}
        >
          <option value="">All departments</option>
          {departments.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label style={label}>
        Year / Semester
        <select
          style={field}
          value={scope.classId}
          onChange={(e) => onChange("classId", e.target.value)}
        >
          <option value="">All cohorts</option>
          {cohorts.map((x) => (
            <option key={x.id} value={x.id}>
              {[x.name, x.semester, x.session_year].filter(Boolean).join(" • ")}
            </option>
          ))}
        </select>
      </label>
      <label style={label}>
        Section
        <select
          style={field}
          value={scope.sectionId}
          onChange={(e) => onChange("sectionId", e.target.value)}
          disabled={!scope.classId}
        >
          <option value="">All sections</option>
          {classSections.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label style={label}>
        Session
        <select
          style={field}
          value={scope.sessionYear}
          onChange={(e) => onChange("sessionYear", e.target.value)}
          disabled={Boolean(selectedCohort?.session_year)}
        >
          <option value="">All sessions</option>
          {sessions.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </label>
      <label style={label}>
        Semester / term
        <select
          style={field}
          value={scope.semester}
          onChange={(e) => onChange("semester", e.target.value)}
          disabled={Boolean(selectedCohort?.semester)}
        >
          <option value="">All semesters</option>
          {semesters.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
