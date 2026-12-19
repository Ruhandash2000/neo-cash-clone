import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BookOpen, Layers3, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { runFeeRemindersNow } from "@/lib/fee-reminders.functions";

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
  | { kind: "class"; id: string; name: string; semester: string; sessionYear: string }
  | { kind: "section"; id: string; name: string };

const emptyScope = (): Scope => ({
  departmentId: "",
  classId: "",
  sectionId: "",
  sessionYear: "",
  semester: "",
});
const card: React.CSSProperties = {
  background: "var(--ms-surface, #fff)",
  border: "1px solid var(--ms-border, rgba(196,154,108,.35))",
  borderRadius: 14,
  padding: 18,
  color: "var(--ms-text-main, #241A14)",
};
const field: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  color: "var(--ms-text-main, #241A14)",
  background: "var(--ms-surface, #FFFDF9)",
  border: "1px solid var(--ms-border, rgba(196,154,108,.55))",
  borderRadius: 9,
  font: "inherit",
};
const label: React.CSSProperties = {
  display: "grid",
  gap: 6,
  color: "var(--ms-text-muted, #66564A)",
  fontSize: 13,
  fontWeight: 700,
};
const button: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 7,
  padding: "9px 13px",
  border: 0,
  borderRadius: 9,
  background: "var(--theme-color-900)",
  color: "#fff",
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
  const [className, setClassName] = useState("");
  const [classDepartment, setClassDepartment] = useState("");
  const [classSemester, setClassSemester] = useState("");
  const [classSession, setClassSession] = useState("");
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
  const [showArchived, setShowArchived] = useState(false);
  const [saving, setSaving] = useState(false);
  const [assigningFee, setAssigningFee] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [runningReminders, setRunningReminders] = useState(false);
  const [lastFeeNotice, setLastFeeNotice] = useState<string | null>(null);
  const [reviewingStudentId, setReviewingStudentId] = useState<string | null>(null);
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

  const reviewAdmission = async (studentId: string, status: "approved" | "rejected") => {
    setReviewingStudentId(studentId);
    try {
      const { error } = await supabase.rpc("admin_review_admission", {
        p_target_user_id: studentId,
        p_status: status,
      });
      if (error) {
        toast.error("Admission review could not be saved. Refresh and try again.");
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
      toast.error("Could not create cohort. Check for a duplicate name/session/semester.");
      return;
    }
    setClassName("");
    await invalidate();
    toast.success("Class or cohort created.");
  };
  const createSection = async (e: FormEvent) => {
    e.preventDefault();
    if (!sectionName.trim() || !sectionClass) return;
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
        .update({ name: editor.name.trim() })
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
      name: x.name,
      semester: x.semester ?? "",
      sessionYear: x.session_year ?? "",
    });
  const openSectionEditor = (x: AcademicSection) =>
    setEditor({ kind: "section", id: x.id, name: x.name });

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

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))",
          gap: 12,
        }}
      >
        {[
          ["Departments", activeDepts.length],
          ["Cohorts", activeClasses.length],
          ["Sections", activeSections.length],
          ["Approved students", students.filter((x) => x.admission_status === "approved").length],
          ["Pending review", students.filter((x) => x.admission_status === "pending").length],
        ].map(([name, count]) => (
          <div key={String(name)} style={card}>
            <div style={{ color: "var(--ms-text-muted, #66564A)", fontSize: 13, fontWeight: 700 }}>
              {name}
            </div>
            <div
              style={{
                marginTop: 6,
                color: "var(--ms-text-main, #241A14)",
                fontSize: 24,
                fontWeight: 800,
              }}
            >
              {loading ? "…" : count}
            </div>
          </div>
        ))}
      </div>

      {!readOnly && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(250px,1fr))",
            gap: 14,
          }}
        >
          <form onSubmit={createDept} style={{ ...card, display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0 }}>Add department</h3>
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
            <button style={button} disabled={saving}>
              <Plus size={16} /> Create department
            </button>
          </form>
          <form onSubmit={createClass} style={{ ...card, display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0 }}>Add class or cohort</h3>
            <label style={label}>
              Department
              <select
                style={field}
                value={classDepartment}
                onChange={(e) => setClassDepartment(e.target.value)}
              >
                <option value="">Institution-wide / school class</option>
                {activeDepts.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={label}>
              Class, year, or programme
              <input
                required
                maxLength={100}
                style={field}
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder="Class XI or CSE — Year 1"
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label style={label}>
                Semester / term
                <input
                  maxLength={40}
                  style={field}
                  value={classSemester}
                  onChange={(e) => setClassSemester(e.target.value)}
                  placeholder="1st Semester"
                />
              </label>
              <label style={label}>
                Session
                <input
                  maxLength={40}
                  style={field}
                  value={classSession}
                  onChange={(e) => setClassSession(e.target.value)}
                  placeholder="2026–2027"
                />
              </label>
            </div>
            <button style={button} disabled={saving}>
              <Plus size={16} /> Create cohort
            </button>
          </form>
          <form onSubmit={createSection} style={{ ...card, display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0 }}>Add section</h3>
            <label style={label}>
              Parent cohort
              <select
                required
                style={field}
                value={sectionClass}
                onChange={(e) => setSectionClass(e.target.value)}
              >
                <option value="">Choose cohort</option>
                {activeClasses.map((x) => (
                  <option key={x.id} value={x.id}>
                    {[x.name, x.semester, x.session_year].filter(Boolean).join(" • ")}
                  </option>
                ))}
              </select>
            </label>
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
            <button style={button} disabled={saving || !sectionClass}>
              <Plus size={16} /> Create section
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
            gap: 12,
          }}
        >
          <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
            <BookOpen size={18} /> Institution structure
          </h3>
          <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />{" "}
            Show archived
          </label>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))",
            gap: 12,
            marginTop: 14,
          }}
        >
          <StructureList
            title="Departments"
            readOnly={readOnly}
            items={departments.filter((x) => showArchived || !x.is_archived)}
            labelText={(x) => x.name}
            onEdit={(x) => openDeptEditor(x as Department)}
            onArchive={(x) => void archiveItem("department", x.id, x.is_archived)}
          />
          <StructureList
            title="Classes / cohorts"
            readOnly={readOnly}
            items={classes.filter((x) => showArchived || !x.is_archived)}
            labelText={(x) => [x.name, x.semester, x.session_year].filter(Boolean).join(" • ")}
            onEdit={(x) => openClassEditor(x as AcademicClass)}
            onArchive={(x) => void archiveItem("class", x.id, x.is_archived)}
          />
          <StructureList
            title="Sections"
            readOnly={readOnly}
            items={sections.filter((x) => showArchived || !x.is_archived)}
            labelText={(x) => {
              const parent = classById((x as AcademicSection).class_id);
              return parent ? x.name + " • " + parent.name : x.name;
            }}
            onEdit={(x) => openSectionEditor(x as AcademicSection)}
            onArchive={(x) => void archiveItem("section", x.id, x.is_archived)}
          />
        </div>
      </div>

      <div style={card}>
        <h3 style={{ margin: "0 0 12px", display: "flex", alignItems: "center", gap: 8 }}>
          <Users size={18} /> Student directory
        </h3>
        <label style={{ ...label, maxWidth: 440 }}>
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
                {["Student", "ID", "Academic group", "Admission", "Review"].map((x) => (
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
              {visibleStudents.map((s) => {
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
                return (
                  <tr key={s.id}>
                    <td style={{ padding: 9, borderBottom: "1px solid var(--ms-border, #F1E8DD)" }}>
                      <strong style={{ color: "var(--ms-text-main, inherit)" }}>
                        {s.full_name || "Name not set"}
                      </strong>
                      <div style={{ color: "var(--ms-text-dim, #8C7A6A)", fontSize: 12 }}>
                        {s.email || "Email unavailable"}
                      </div>
                    </td>
                    <td
                      style={{
                        padding: 9,
                        borderBottom: "1px solid var(--ms-border, #F1E8DD)",
                        color: "var(--ms-text-main, inherit)",
                      }}
                    >
                      {s.student_id || "—"}
                    </td>
                    <td
                      style={{
                        padding: 9,
                        borderBottom: "1px solid var(--ms-border, #F1E8DD)",
                        color: "var(--ms-text-muted, inherit)",
                      }}
                    >
                      {placement || "Placement not set"}
                    </td>
                    <td
                      style={{
                        padding: 9,
                        borderBottom: "1px solid var(--ms-border, #F1E8DD)",
                        color: "var(--ms-text-main, inherit)",
                      }}
                    >
                      {s.admission_status || "pending"}
                    </td>
                    <td style={{ padding: 9, borderBottom: "1px solid var(--ms-border, #F1E8DD)" }}>
                      {s.admission_status === "pending" ? (
                        readOnly ? (
                          "Awaiting admin review"
                        ) : (
                          <div style={{ display: "flex", gap: 6 }}>
                            <button
                              type="button"
                              style={{ ...button, padding: "6px 8px" }}
                              disabled={reviewingStudentId === s.id}
                              onClick={() => void reviewAdmission(s.id, "approved")}
                            >
                              {reviewingStudentId === s.id ? "Saving…" : "Approve"}
                            </button>
                            <button
                              type="button"
                              style={{ ...button, padding: "6px 8px", background: "#9F2D16" }}
                              disabled={reviewingStudentId === s.id}
                              onClick={() => void reviewAdmission(s.id, "rejected")}
                            >
                              Reject
                            </button>
                          </div>
                        )
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
              {!loading && visibleStudents.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    style={{
                      padding: 18,
                      color: "var(--ms-text-dim, #8C7A6A)",
                      textAlign: "center",
                    }}
                  >
                    No students found for this institution yet.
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
              Target: {scopeLabel(feeScope)}. Approved & newly placed students in this scope receive
              this fee automatically.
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
                Target: {scopeLabel(alertScope)}.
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
            <h3 style={{ margin: "0 0 10px", color: "var(--ms-text-main, inherit)" }}>Recent alerts</h3>
            {(alertQ.data ?? []).length === 0 ? (
              <p style={{ margin: 0, color: "var(--ms-text-dim, #8C7A6A)" }}>No alerts have been sent.</p>
            ) : (
              <ul style={{ listStyle: "none", display: "grid", gap: 9, margin: 0, padding: 0 }}>
                {(alertQ.data ?? []).map((x) => (
                  <li
                    key={x.id}
                    style={{
                      borderTop: "1px solid var(--ms-border, #F1E8DD)",
                      paddingTop: 8,
                    }}
                  >
                    <strong style={{ color: "var(--ms-text-main, inherit)" }}>{x.title}</strong>
                    <p style={{ margin: "4px 0", fontSize: 13, color: "var(--ms-text-muted, #66564A)" }}>
                      {x.body}
                    </p>
                    <small style={{ color: "var(--ms-text-dim, #8C7A6A)" }}>
                      {x.recipient_count} recipients • {new Date(x.created_at).toLocaleString()}
                    </small>
                  </li>
                ))}
              </ul>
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
            <h3 style={{ margin: 0, color: "var(--ms-text-main, inherit)" }}>Edit {editor.kind}</h3>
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
            {editor.kind === "class" && (
              <>
                <label style={label}>
                  Semester / term
                  <input
                    maxLength={40}
                    style={field}
                    value={editor.semester}
                    onChange={(e) => setEditor({ ...editor, semester: e.target.value })}
                  />
                </label>
                <label style={label}>
                  Session
                  <input
                    maxLength={40}
                    style={field}
                    value={editor.sessionYear}
                    onChange={(e) => setEditor({ ...editor, sessionYear: e.target.value })}
                  />
                </label>
              </>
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
        <strong style={{ color: "var(--ms-text-main, #241A14)", fontSize: 14 }}>
          {title} ({items.length})
        </strong>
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
                <span style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                  <button
                    type="button"
                    style={{ ...button, padding: "4px 8px", fontSize: 11 }}
                    onClick={() => onEdit(x)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    style={{
                      ...button,
                      padding: "4px 8px",
                      fontSize: 11,
                      background: x.is_archived
                        ? "#047857"
                        : "var(--ms-surface, #66564A)",
                      color: x.is_archived
                        ? "#ffffff"
                        : "var(--ms-text-main, #ffffff)",
                      border: x.is_archived
                        ? "none"
                        : "1px solid var(--ms-border, rgba(196,154,108,.35))",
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
  const cohorts = classes.filter(
    (x) => !scope.departmentId || x.department_id === scope.departmentId,
  );
  const classSections = sections.filter((x) => !scope.classId || x.class_id === scope.classId);
  const sessions = Array.from(
    new Set(cohorts.map((x) => x.session_year).filter(Boolean)),
  ) as string[];
  const semesters = Array.from(new Set(cohorts.map((x) => x.semester).filter(Boolean))) as string[];
  return (
    <div
      style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 8 }}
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
        Class / cohort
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
