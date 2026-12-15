-- Phase 35: require an approved student to choose the institution's configured
-- academic placement before opening the dashboard. Forward-only; local project only.

CREATE OR REPLACE FUNCTION public.complete_student_academic_placement(
  p_department_id uuid,
  p_class_id uuid,
  p_section_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_class public.classes%ROWTYPE;
  v_has_sections boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT *
  INTO v_profile
  FROM public.profiles
  WHERE id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND
     OR v_profile.role <> 'student'
     OR v_profile.admission_status <> 'approved'
     OR v_profile.institution_id IS NULL THEN
    RAISE EXCEPTION 'Only an approved student can complete academic placement.';
  END IF;

  -- A lost response may be retried safely, but this RPC cannot change placement
  -- after the first successful confirmation.
  IF v_profile.onboarding_completed THEN
    IF v_profile.department_id IS NOT DISTINCT FROM p_department_id
       AND v_profile.class_id IS NOT DISTINCT FROM p_class_id
       AND v_profile.section_id IS NOT DISTINCT FROM p_section_id THEN
      RETURN jsonb_build_object('completed', true, 'already_completed', true);
    END IF;
    RAISE EXCEPTION 'Academic placement has already been completed.';
  END IF;

  IF p_class_id IS NULL THEN
    RAISE EXCEPTION 'Select an academic class or cohort.';
  END IF;

  SELECT *
  INTO v_class
  FROM public.classes
  WHERE id = p_class_id
    AND institution_id = v_profile.institution_id
    AND NOT is_archived;

  IF NOT FOUND OR v_class.department_id IS DISTINCT FROM p_department_id THEN
    RAISE EXCEPTION 'The selected class is not available in that department.';
  END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.departments
    WHERE id = p_department_id
      AND institution_id = v_profile.institution_id
      AND NOT is_archived
  ) THEN
    RAISE EXCEPTION 'The selected department is not available in your institution.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.sections
    WHERE institution_id = v_profile.institution_id
      AND class_id = p_class_id
      AND NOT is_archived
  )
  INTO v_has_sections;

  IF v_has_sections AND p_section_id IS NULL THEN
    RAISE EXCEPTION 'Select a section for the chosen class.';
  END IF;

  IF p_section_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.sections
    WHERE id = p_section_id
      AND institution_id = v_profile.institution_id
      AND class_id = p_class_id
      AND NOT is_archived
  ) THEN
    RAISE EXCEPTION 'The selected section is not available for that class.';
  END IF;

  PERFORM public.update_student_academic_profile(
    COALESCE(NULLIF(trim(v_profile.full_name), ''), v_profile.username),
    v_profile.student_id,
    v_profile.phone,
    p_department_id,
    p_class_id,
    p_section_id,
    v_class.semester,
    v_class.session_year
  );

  UPDATE public.profiles
  SET onboarding_completed = true,
      onboarding_completed_at = now(),
      updated_at = now()
  WHERE id = auth.uid();

  RETURN jsonb_build_object(
    'completed', true,
    'already_completed', false,
    'department_id', p_department_id,
    'class_id', p_class_id,
    'section_id', p_section_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_student_academic_placement(uuid, uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_student_academic_placement(uuid, uuid, uuid)
  TO authenticated;
