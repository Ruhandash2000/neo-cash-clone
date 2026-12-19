import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "9px 11px",
  borderRadius: 8,
  border: "1px solid rgba(196,154,108,.55)",
  background: "#FFFDF9",
  color: "#241A14",
  font: "inherit",
};
const labelStyle: React.CSSProperties = {
  display: "grid",
  gap: 5,
  color: "#66564A",
  fontSize: 12,
  fontWeight: 700,
};

export function StudentAcademicProfileEditor({
  userId,
  institutionId,
  institutionName,
  mode = "edit",
  onSignOut,
}: {
  userId: string;
  institutionId: string;
  institutionName?: string;
  mode?: "edit" | "required-placement";
  onSignOut?: () => void;
}) {
  const qc = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [phone, setPhone] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [saving, setSaving] = useState(false);

  const profileQuery = useQuery({
    queryKey: ["student-academic-profile", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select(
          "id,full_name,student_id,phone,department_id,class_id,section_id,semester,session_year,admission_status",
        )
        .eq("id", userId)
        .single();
      if (error) throw error;
      return data;
    },
  });
  const departmentsQuery = useQuery({
    queryKey: ["academic", "departments", institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("departments")
        .select("id,name,is_archived")
        .eq("institution_id", institutionId)
        .eq("is_archived", false)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const classesQuery = useQuery({
    queryKey: ["academic", "classes", institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("classes")
        .select("id,department_id,name,semester,session_year,is_archived")
        .eq("institution_id", institutionId)
        .eq("is_archived", false)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const sectionsQuery = useQuery({
    queryKey: ["academic", "sections", institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sections")
        .select("id,class_id,name,is_archived")
        .eq("institution_id", institutionId)
        .eq("is_archived", false)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const activeDepartmentIds = new Set((departmentsQuery.data ?? []).map((item) => item.id));
  const availableClasses = (classesQuery.data ?? []).filter(
    (item) => item.department_id === null || activeDepartmentIds.has(item.department_id),
  );
  const selectedClass = availableClasses.find((item) => item.id === classId);

  useEffect(() => {
    const profile = profileQuery.data;
    if (!profile) return;
    setFullName(profile.full_name ?? "");
    setStudentId(profile.student_id ?? "");
    setPhone(profile.phone ?? "");
    setDepartmentId(profile.department_id ?? "");
    setClassId(profile.class_id ?? "");
    setSectionId(profile.section_id ?? "");
  }, [profileQuery.data]);

  const departmentClasses = availableClasses.filter(
    (item) => !departmentId || item.department_id === departmentId,
  );
  const classSections = (sectionsQuery.data ?? []).filter((item) => item.class_id === classId);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (mode === "required-placement") {
      if (!classId) {
        toast.error("Choose your class or academic cohort.");
        return;
      }
      if (classSections.length > 0 && !sectionId) {
        toast.error("Choose the section configured for your class.");
        return;
      }

      setSaving(true);
      try {
        const { error } = await supabase.rpc("complete_student_academic_placement", {
          p_department_id: departmentId || null,
          p_class_id: classId,
          p_section_id: sectionId || null,
        });
        if (error) {
          toast.error("Your selection could not be confirmed. Refresh and try again.");
          return;
        }
        toast.success("Your academic group is confirmed.");
        window.location.reload();
      } catch {
        toast.error("Your selection could not be confirmed. Check your connection and retry.");
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!fullName.trim() || !studentId.trim()) {
      toast.error("Enter your name and student ID.");
      return;
    }
    setSaving(true);
    const { error } = await supabase.rpc("update_student_academic_profile", {
      p_full_name: fullName.trim(),
      p_student_id: studentId.trim(),
      p_phone: phone.trim() || null,
      p_department_id: departmentId || null,
      p_class_id: classId || null,
      p_section_id: sectionId || null,
      p_semester: selectedClass?.semester ?? null,
      p_session_year: selectedClass?.session_year ?? null,
    });
    setSaving(false);
    if (error) {
      toast.error(
        "Your profile could not be saved. Check the selected academic group and try again.",
      );
      return;
    }
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["student-academic-profile", userId] }),
      qc.invalidateQueries({ queryKey: ["profile"] }),
      qc.invalidateQueries({ queryKey: ["academic", "students", institutionId] }),
    ]);
    toast.success("Academic profile updated.");
  };

  if (!userId) return null;
  if (profileQuery.isLoading)
    return <p style={{ color: "#8C7A6A", fontSize: 13 }}>Loading academic profile…</p>;
  if (profileQuery.isError || !profileQuery.data)
    return (
      <p role="alert" style={{ color: "#9F2D16", fontSize: 13 }}>
        Could not load your academic profile.
      </p>
    );
  if (profileQuery.data.admission_status !== "approved")
    return (
      <p style={{ color: "#8C7A6A", fontSize: 13 }}>
        Profile editing becomes available after the institution approves your admission.
      </p>
    );

  if (mode === "required-placement") {
    const retryAcademicOptions = () => {
      void qc.invalidateQueries({ queryKey: ["academic", "departments", institutionId] });
      void qc.invalidateQueries({ queryKey: ["academic", "classes", institutionId] });
      void qc.invalidateQueries({ queryKey: ["academic", "sections", institutionId] });
    };
    const academicOptionsFailed =
      departmentsQuery.isError || classesQuery.isError || sectionsQuery.isError;
    const academicOptionsLoading =
      departmentsQuery.isLoading || classesQuery.isLoading || sectionsQuery.isLoading;
    const pageStyle: React.CSSProperties = {
      minHeight: "100vh",
      display: "grid",
      placeItems: "center",
      padding: 24,
      background: "#FFF7E6",
    };
    const cardStyle: React.CSSProperties = {
      width: "min(100%, 540px)",
      boxSizing: "border-box",
      padding: 28,
      borderRadius: 18,
      background: "#FFFFFF",
      border: "1px solid rgba(196,154,108,.35)",
      boxShadow: "0 18px 48px rgba(36,26,20,.08)",
      color: "#241A14",
    };

    if (!institutionId) {
      return (
        <main style={pageStyle}>
          <section style={cardStyle}>
            <h1>Institution account unavailable</h1>
            <p role="alert">Contact your institution administrator before continuing.</p>
            <button type="button" onClick={() => onSignOut?.()}>
              Sign out
            </button>
          </section>
        </main>
      );
    }

    if (academicOptionsFailed) {
      return (
        <main style={pageStyle}>
          <section style={cardStyle}>
            <h1>Could not load academic options</h1>
            <p role="alert" style={{ color: "#66564A", lineHeight: 1.6 }}>
              Your dashboard stays locked until your institution's options can be loaded.
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button type="button" onClick={retryAcademicOptions}>
                Retry
              </button>
              <button type="button" onClick={() => onSignOut?.()}>
                Sign out
              </button>
            </div>
          </section>
        </main>
      );
    }

    if (!academicOptionsLoading && availableClasses.length === 0) {
      return (
        <main style={pageStyle}>
          <section style={cardStyle}>
            <p style={{ margin: "0 0 8px", color: "#D35400", fontWeight: 800 }}>
              {institutionName || "Your institution"}
            </p>
            <h1 style={{ margin: "0 0 10px", fontSize: 24 }}>Your admission is approved</h1>
            <p style={{ color: "#66564A", lineHeight: 1.65 }}>
              The institution administrator has not added any active classes or cohorts yet. Your
              dashboard will open after those options are set up.
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button type="button" onClick={retryAcademicOptions}>
                Check again
              </button>
              <button type="button" onClick={() => onSignOut?.()}>
                Sign out
              </button>
            </div>
          </section>
        </main>
      );
    }

    return (
      <main style={pageStyle}>
        <section style={cardStyle}>
          <p style={{ margin: "0 0 8px", color: "#D35400", fontWeight: 800 }}>
            {institutionName || "Your institution"}
          </p>
          <h1 style={{ margin: "0 0 10px", fontSize: 24 }}>Choose your academic group</h1>
          <p style={{ margin: "0 0 18px", color: "#66564A", lineHeight: 1.65 }}>
            Your admission is approved. Select the department, class or semester, and section set up
            by your institution, then confirm once to open your dashboard.
          </p>
          <form onSubmit={save} style={{ display: "grid", gap: 12 }}>
            {(departmentsQuery.data ?? []).length > 0 && (
              <label style={labelStyle}>
                Department (if applicable)
                <select
                  style={inputStyle}
                  value={departmentId}
                  onChange={(e) => {
                    setDepartmentId(e.target.value);
                    setClassId("");
                    setSectionId("");
                  }}
                >
                  <option value="">Choose a department or general class</option>
                  {(departmentsQuery.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label style={labelStyle}>
              Class / cohort *
              <select
                required
                style={inputStyle}
                value={classId}
                onChange={(e) => {
                  const nextClassId = e.target.value;
                  const nextClass = availableClasses.find((item) => item.id === nextClassId);
                  setClassId(nextClassId);
                  setDepartmentId(nextClass?.department_id ?? "");
                  setSectionId("");
                }}
              >
                <option value="">Select your class or cohort</option>
                {departmentClasses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {[
                      departmentsQuery.data?.find(
                        (department) => department.id === item.department_id,
                      )?.name,
                      item.name,
                      item.semester,
                      item.session_year,
                    ]
                      .filter(Boolean)
                      .join(" • ")}
                  </option>
                ))}
              </select>
            </label>
            {selectedClass && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label style={labelStyle}>
                  Semester / term
                  <input
                    readOnly
                    style={inputStyle}
                    value={selectedClass.semester ?? ""}
                    placeholder="Not specified"
                  />
                </label>
                <label style={labelStyle}>
                  Session
                  <input
                    readOnly
                    style={inputStyle}
                    value={selectedClass.session_year ?? ""}
                    placeholder="Not specified"
                  />
                </label>
              </div>
            )}
            <label style={labelStyle}>
              Section{classSections.length > 0 ? " *" : " (if applicable)"}
              <select
                required={classSections.length > 0}
                style={inputStyle}
                value={sectionId}
                disabled={!classId || academicOptionsLoading}
                onChange={(e) => setSectionId(e.target.value)}
              >
                <option value="">
                  {classId
                    ? classSections.length > 0
                      ? "Select your section"
                      : "No section configured for this class"
                    : "Select a class first"}
                </option>
                {classSections.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              disabled={saving || academicOptionsLoading || !classId}
              style={{
                marginTop: 4,
                padding: "12px 16px",
                border: 0,
                borderRadius: 9,
                background: "#D35400",
                color: "#fff",
                fontWeight: 800,
                cursor: saving ? "wait" : "pointer",
              }}
            >
              {saving ? "Confirming…" : "Confirm and open dashboard"}
            </button>
          </form>
          <p style={{ margin: "14px 0 0", color: "#8C7A6A", fontSize: 12, lineHeight: 1.6 }}>
            Your selection is checked against this institution's active academic groups. If your
            class is missing, contact the institution administrator.
          </p>
          <button
            type="button"
            onClick={() => onSignOut?.()}
            style={{
              marginTop: 14,
              padding: 0,
              border: 0,
              background: "transparent",
              color: "#66564A",
              textDecoration: "underline",
              cursor: "pointer",
            }}
          >
            Sign out
          </button>
        </section>
      </main>
    );
  }

  return (
    <details
      style={{
        width: "100%",
        margin: 0,
        boxSizing: "border-box",
        padding: "12px 14px",
        border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.3))",
        borderRadius: "12px",
        background: "var(--theme-color-50, #FDF9F3)",
      }}
    >
      <summary
        style={{
          cursor: "pointer",
          color: "var(--ms-text-main, #241A14)",
          fontWeight: 700,
          fontSize: "0.9rem",
        }}
      >
        Edit academic profile
      </summary>
      <form onSubmit={save} style={{ display: "grid", gap: 10, marginTop: 12 }}>
        <label style={labelStyle}>
          Full name
          <input
            required
            maxLength={120}
            style={inputStyle}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </label>
        <label style={labelStyle}>
          Student ID / roll
          <input
            required
            maxLength={80}
            style={inputStyle}
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
          />
        </label>
        <label style={labelStyle}>
          Phone
          <input
            maxLength={32}
            style={inputStyle}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <label style={labelStyle}>
          Department
          <select
            style={inputStyle}
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              setClassId("");
              setSectionId("");
            }}
          >
            <option value="">Not selected</option>
            {(departmentsQuery.data ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Class / cohort
          <select
            style={inputStyle}
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              setSectionId("");
            }}
          >
            <option value="">Not selected</option>
            {departmentClasses.map((item) => (
              <option key={item.id} value={item.id}>
                {[item.name, item.semester, item.session_year].filter(Boolean).join(" • ")}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Section
          <select
            style={inputStyle}
            value={sectionId}
            disabled={!classId}
            onChange={(e) => setSectionId(e.target.value)}
          >
            <option value="">Not selected</option>
            {classSections.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <label style={labelStyle}>
            Semester / term
            <input
              readOnly
              style={inputStyle}
              value={selectedClass?.semester ?? ""}
              placeholder="Defined by selected cohort"
            />
          </label>
          <label style={labelStyle}>
            Session
            <input
              readOnly
              style={inputStyle}
              value={selectedClass?.session_year ?? ""}
              placeholder="Defined by selected cohort"
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={
            saving ||
            departmentsQuery.isLoading ||
            classesQuery.isLoading ||
            sectionsQuery.isLoading
          }
          style={{
            padding: "9px 12px",
            border: 0,
            borderRadius: 8,
            background: "var(--theme-color-900)",
            color: "#fff",
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          {saving ? "Saving…" : "Save academic profile"}
        </button>
      </form>
    </details>
  );
}
