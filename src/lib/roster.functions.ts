import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const validateAndImportRoster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = data as {
      institutionId: string;
      departmentId?: string;
      classId?: string;
      sectionId?: string;
      rosterData: Array<{ studentId: string; email: string; fullName: string }>;
      isPreview: boolean;
    };
    if (!d?.institutionId || !d?.rosterData || !Array.isArray(d.rosterData)) {
      throw new Error("Invalid payload: Missing institutionId or rosterData");
    }
    return d;
  })
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;

    // 1. Authorization
    const { data: caller } = await db
      .from("profiles")
      .select("role, institution_id")
      .eq("id", context.userId)
      .single();
    if (!["admin", "head", "provisioner"].includes(caller?.role)) {
      throw new Error("Unauthorized");
    }
    if (caller?.role !== "provisioner" && caller?.institution_id !== data.institutionId) {
      throw new Error("Unauthorized: Cross-tenant roster management is blocked.");
    }

    // 2. Row-Level Validation
    const errors: Array<{ row: number; studentId: string; error: string }> = [];
    const validRows: Array<{
      institution_id: string;
      student_id: string;
      email: string | null;
      full_name: string | null;
      department_id: string | null;
      class_id: string | null;
      section_id: string | null;
    }> = [];

    // Check for duplicates within the uploaded file itself
    const seenIds = new Set<string>();

    data.rosterData.forEach((row, index) => {
      const rowNum = index + 1;

      // Basic checks
      if (!row.studentId?.trim()) {
        errors.push({ row: rowNum, studentId: "N/A", error: "Missing Student ID" });
        return;
      }

      // Prevent internal duplicates
      if (seenIds.has(row.studentId)) {
        errors.push({
          row: rowNum,
          studentId: row.studentId,
          error: "Duplicate Student ID in file",
        });
        return;
      }
      seenIds.add(row.studentId);

      // Validate email if present
      if (row.email && !/^\S+@\S+\.\S+$/.test(row.email)) {
        errors.push({ row: rowNum, studentId: row.studentId, error: "Malformed email address" });
        return;
      }

      validRows.push({
        institution_id: data.institutionId,
        student_id: row.studentId.trim(),
        email: row.email?.trim() || null,
        full_name: row.fullName?.trim() || null,
        department_id: data.departmentId || null,
        class_id: data.classId || null,
        section_id: data.sectionId || null,
      });
    });

    // 3. Database Duplicate Checks
    if (validRows.length > 0) {
      const studentIds = validRows.map((r) => r.student_id);
      const { data: existingRows } = await db
        .from("student_roster")
        .select("student_id")
        .eq("institution_id", data.institutionId)
        .in("student_id", studentIds);

      if (existingRows && existingRows.length > 0) {
        const existingSet = new Set(existingRows.map((r: { student_id: string }) => r.student_id));

        // Mark DB duplicates as errors and remove from validRows
        for (let i = validRows.length - 1; i >= 0; i--) {
          const row = validRows[i];
          if (!row) continue;
          if (existingSet.has(row.student_id)) {
            errors.push({
              row: -1, // Cannot map easily to original row, but we know the ID
              studentId: row.student_id,
              error: "Student ID already exists in database roster",
            });
            validRows.splice(i, 1);
          }
        }
      }
    }

    if (data.isPreview) {
      return {
        success: true,
        previewMode: true,
        validCount: validRows.length,
        errorCount: errors.length,
        errors,
        message: `Preview ready: ${validRows.length} valid rows, ${errors.length} errors.`,
      };
    }

    // 4. Import Valid Rows (Atomic)
    if (validRows.length > 0) {
      const { error: insertError } = await db.from("student_roster").insert(validRows);

      if (insertError) {
        throw new Error("Failed to insert roster data: " + insertError.message);
      }

      // Audit Log
      await db.from("activity_history").insert({
        user_id: context.userId,
        institution_id: data.institutionId,
        actor_user_id: context.userId,
        action: "ROSTER_IMPORTED",
        details: { inserted_count: validRows.length, error_count: errors.length },
      });
    }

    return {
      success: true,
      previewMode: false,
      insertedCount: validRows.length,
      errorCount: errors.length,
      errors,
      message: `Successfully imported ${validRows.length} students.`,
    };
  });
