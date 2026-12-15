-- Phase 30: enforce cohort hierarchy and safe student placement edits.
-- Forward-only. This migration must be applied to local Supabase only during this task.

CREATE OR REPLACE FUNCTION public.validate_academic_parent_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parent_institution text;
BEGIN
  IF TG_TABLE_NAME = 'classes' THEN
    IF NEW.department_id IS NOT NULL THEN
      SELECT institution_id
      INTO v_parent_institution
      FROM public.departments
      WHERE id = NEW.department_id;

      IF NOT FOUND OR v_parent_institution IS DISTINCT FROM NEW.institution_id THEN
        RAISE EXCEPTION 'The selected department must belong to the same institution.';
      END IF;
    END IF;
  ELSE
    SELECT institution_id
    INTO v_parent_institution
    FROM public.classes
    WHERE id = NEW.class_id;

    IF NOT FOUND OR v_parent_institution IS DISTINCT FROM NEW.institution_id THEN
      RAISE EXCEPTION 'The selected class must belong to the same institution.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_academic_parent_scope() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS validate_class_department_scope ON public.classes;
CREATE TRIGGER validate_class_department_scope
  BEFORE INSERT OR UPDATE OF institution_id, department_id ON public.classes
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_academic_parent_scope();

DROP TRIGGER IF EXISTS validate_section_class_scope ON public.sections;
CREATE TRIGGER validate_section_class_scope
  BEFORE INSERT OR UPDATE OF institution_id, class_id ON public.sections
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_academic_parent_scope();

-- Create a zero-balance wallet exactly when a student becomes approved. This
-- covers both roster auto-approval and manual institution-admin review.
CREATE OR REPLACE FUNCTION public.bootstrap_approved_student_wallet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'student'
     AND NEW.admission_status = 'approved'
     AND NEW.institution_id IS NOT NULL THEN
    INSERT INTO public.wallets (user_id, institution_id, available_balance, wallet_balance)
    VALUES (NEW.id, NEW.institution_id, 0, 0)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_approved_student_wallet() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bootstrap_approved_student_wallet ON public.profiles;
CREATE TRIGGER bootstrap_approved_student_wallet
  AFTER INSERT OR UPDATE OF role, institution_id, admission_status ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.bootstrap_approved_student_wallet();
-- Students must use the validated RPC to change cohort placement. Admins can still
-- manage student placement under the existing same-institution profile RLS policy.
CREATE OR REPLACE FUNCTION public.protect_student_academic_placement()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon', 'authenticator')
     AND auth.uid() = OLD.id
     AND OLD.role = 'student'
     AND (
       OLD.student_id IS DISTINCT FROM NEW.student_id
       OR OLD.department_id IS DISTINCT FROM NEW.department_id
       OR OLD.class_id IS DISTINCT FROM NEW.class_id
       OR OLD.section_id IS DISTINCT FROM NEW.section_id
       OR OLD.department IS DISTINCT FROM NEW.department
       OR OLD.class_year IS DISTINCT FROM NEW.class_year
       OR OLD.section IS DISTINCT FROM NEW.section
       OR OLD.semester IS DISTINCT FROM NEW.semester
       OR OLD.session_year IS DISTINCT FROM NEW.session_year
     ) THEN
    RAISE EXCEPTION 'Use the validated student academic profile workflow to change placement.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_student_academic_placement() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_student_academic_placement_fields ON public.profiles;
CREATE TRIGGER protect_student_academic_placement_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_student_academic_placement();

-- The selected class/cohort is the source of truth for semester and session.
-- Ignore client-provided labels and derive them from the institution-scoped class.
CREATE OR REPLACE FUNCTION public.update_student_academic_profile(
  p_full_name text,
  p_student_id text,
  p_phone text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_class_id uuid DEFAULT NULL,
  p_section_id uuid DEFAULT NULL,
  p_semester text DEFAULT NULL,
  p_session_year text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile record;
  v_class_department uuid;
  v_class_semester text;
  v_class_session_year text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT role, institution_id, admission_status
  INTO v_profile
  FROM public.profiles
  WHERE id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND OR v_profile.role <> 'student' OR v_profile.admission_status <> 'approved' THEN
    RAISE EXCEPTION 'Only admitted students can update their academic profile.';
  END IF;

  IF NULLIF(trim(p_full_name), '') IS NULL OR length(trim(p_full_name)) > 120 THEN
    RAISE EXCEPTION 'Enter a valid full name.';
  END IF;
  IF NULLIF(trim(p_student_id), '') IS NULL OR length(trim(p_student_id)) > 80 THEN
    RAISE EXCEPTION 'Enter a valid student ID.';
  END IF;
  IF p_phone IS NOT NULL AND length(trim(p_phone)) > 32 THEN
    RAISE EXCEPTION 'Phone number is too long.';
  END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.departments
    WHERE id = p_department_id
      AND institution_id = v_profile.institution_id
      AND NOT is_archived
  ) THEN
    RAISE EXCEPTION 'Selected department is not available in your institution.';
  END IF;

  IF p_class_id IS NOT NULL THEN
    SELECT department_id, semester, session_year
    INTO v_class_department, v_class_semester, v_class_session_year
    FROM public.classes
    WHERE id = p_class_id
      AND institution_id = v_profile.institution_id
      AND NOT is_archived;

    IF NOT FOUND OR v_class_department IS DISTINCT FROM p_department_id THEN
      RAISE EXCEPTION 'Selected class does not belong to the selected department.';
    END IF;
  END IF;

  IF p_section_id IS NOT NULL AND (
    p_class_id IS NULL
    OR NOT EXISTS (
      SELECT 1
      FROM public.sections
      WHERE id = p_section_id
        AND institution_id = v_profile.institution_id
        AND class_id = p_class_id
        AND NOT is_archived
    )
  ) THEN
    RAISE EXCEPTION 'Selected section does not belong to the selected class.';
  END IF;

  BEGIN
    UPDATE public.profiles
    SET full_name = trim(p_full_name),
        student_id = trim(p_student_id),
        phone = NULLIF(trim(p_phone), ''),
        department_id = p_department_id,
        class_id = p_class_id,
        section_id = p_section_id,
        department = (SELECT name FROM public.departments WHERE id = p_department_id),
        class_year = (SELECT name FROM public.classes WHERE id = p_class_id),
        section = (SELECT name FROM public.sections WHERE id = p_section_id),
        semester = v_class_semester,
        session_year = v_class_session_year,
        updated_at = now()
    WHERE id = auth.uid();

    UPDATE public.student_roster
    SET student_id = trim(p_student_id),
        department_id = p_department_id,
        class_id = p_class_id,
        section_id = p_section_id,
        semester = v_class_semester,
        session_year = v_class_session_year
    WHERE claimed_by = auth.uid();
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Student ID is already in use in this institution.';
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.update_student_academic_profile(text, text, text, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_student_academic_profile(text, text, text, uuid, uuid, uuid, text, text) TO authenticated;
