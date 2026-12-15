-- Phase 37: Student-submitted identity is reviewed by the institution Admin.
-- A non-roster or duplicate pending registration value must not prevent an application
-- from reaching the Admin queue. Identity uniqueness is enforced when an Admin approves.

CREATE OR REPLACE FUNCTION public.submit_admission_request(
  p_institution_id text,
  p_student_id text,
  p_full_name text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_current_status text;
  v_current_role text;
  v_current_inst text;
  v_current_student_id text;
  v_submitted_at timestamptz;
  v_institution_active boolean;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_institution_id IS NULL OR btrim(p_institution_id) = '' THEN
    RAISE EXCEPTION 'Select a valid institution.';
  END IF;
  IF p_student_id IS NULL OR length(btrim(p_student_id)) < 1 OR length(btrim(p_student_id)) > 128 THEN
    RAISE EXCEPTION 'Enter a valid registration number.';
  END IF;
  IF p_full_name IS NULL OR length(btrim(p_full_name)) < 2 OR length(btrim(p_full_name)) > 120 THEN
    RAISE EXCEPTION 'Enter your full name.';
  END IF;

  SELECT is_active INTO v_institution_active
  FROM public.institutions
  WHERE id = p_institution_id;
  IF NOT FOUND OR v_institution_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'This institution is not accepting student applications yet.';
  END IF;

  SELECT email, email_confirmed_at
  INTO v_user_email, v_email_confirmed_at
  FROM auth.users
  WHERE id = v_user_id;
  IF v_user_email IS NULL OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Email must be confirmed before submitting an admission request.';
  END IF;

  SELECT admission_status::text, role, institution_id, student_id, admission_submitted_at
  INTO v_current_status, v_current_role, v_current_inst, v_current_student_id, v_submitted_at
  FROM public.profiles
  WHERE id = v_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile could not be found.';
  END IF;
  IF v_current_role IN ('admin', 'head', 'teacher', 'provisioner', 'demo_controller') THEN
    RAISE EXCEPTION 'Staff accounts cannot submit student admission requests.';
  END IF;
  IF v_current_status = 'approved' THEN
    RAISE EXCEPTION 'You are already approved for an institution.';
  END IF;

  IF v_current_status = 'pending' AND v_submitted_at IS NOT NULL THEN
    IF v_current_inst = p_institution_id
       AND lower(btrim(v_current_student_id)) = lower(btrim(p_student_id)) THEN
      RETURN jsonb_build_object('success', true, 'status', 'pending', 'already_submitted', true);
    END IF;
    RAISE EXCEPTION 'An admission application is already pending review.';
  END IF;

  -- Serialize requests/reviews for this institution and submitted ID. Multiple
  -- students may submit the same unverified ID; uniqueness is decided at approval.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_institution_id || ':' || lower(btrim(p_student_id)), 0)
  );

  UPDATE public.profiles
  SET institution_id = p_institution_id,
      student_id = btrim(p_student_id),
      full_name = btrim(p_full_name),
      role = 'student',
      admission_status = 'pending'::public.admission_status_type,
      admission_submitted_at = now(),
      is_verified = false,
      onboarding_completed = false,
      updated_at = now()
  WHERE id = v_user_id;

  -- Keep notification creation in the same transaction as the pending request.
  PERFORM public.notify_institution_staff(
    p_institution_id,
    'admin',
    'admission_pending',
    'New Student Pending Verification',
    'Student ' || btrim(p_full_name) || ' submitted registration number ' || btrim(p_student_id) || '.',
    'profile',
    v_user_id
  );

  RETURN jsonb_build_object('success', true, 'status', 'pending');
END;
$$;

REVOKE ALL ON FUNCTION public.submit_admission_request(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_admission_request(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_review_admission(
  p_target_user_id uuid,
  p_status public.admission_status_type
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_admin_role text := public.current_profile_role();
  v_admin_inst text := public.current_profile_institution();
  v_target_inst text;
  v_target_role text;
  v_target_status text;
  v_target_student_id text;
  v_roster_count integer;
  v_roster_row public.student_roster%ROWTYPE;
  v_duplicate_profile uuid;
BEGIN
  IF v_admin_id IS NULL OR v_admin_role <> 'admin' THEN
    RAISE EXCEPTION 'Unauthorized: Only an institution Admin can review admissions.';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid review decision. Must be approved or rejected.';
  END IF;

  SELECT institution_id, role, admission_status::text, student_id
  INTO v_target_inst, v_target_role, v_target_status, v_target_student_id
  FROM public.profiles
  WHERE id = p_target_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_target_inst IS DISTINCT FROM v_admin_inst THEN
    RAISE EXCEPTION 'Unauthorized: Student belongs to a different institution.';
  END IF;
  IF v_target_role IS DISTINCT FROM 'student' THEN
    RAISE EXCEPTION 'Unauthorized: Target is not a student.';
  END IF;
  IF v_target_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Invalid transition: Target is not in pending state.';
  END IF;

  IF p_status = 'approved' THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended(v_target_inst || ':' || lower(btrim(v_target_student_id)), 0)
    );
    SELECT id INTO v_duplicate_profile
    FROM public.profiles
    WHERE institution_id = v_target_inst
      AND lower(btrim(student_id)) = lower(btrim(v_target_student_id))
      AND admission_status = 'approved'::public.admission_status_type
      AND id <> p_target_user_id
    LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'This student ID is already claimed.';
    END IF;

    SELECT count(*) INTO v_roster_count
    FROM public.student_roster
    WHERE institution_id = v_target_inst
      AND lower(btrim(student_id)) = lower(btrim(v_target_student_id));
    IF v_roster_count > 1 THEN
      RAISE EXCEPTION 'This registration number needs institution review before approval.';
    ELSIF v_roster_count = 1 THEN
      SELECT * INTO v_roster_row
      FROM public.student_roster
      WHERE institution_id = v_target_inst
        AND lower(btrim(student_id)) = lower(btrim(v_target_student_id))
      FOR UPDATE;
      IF (v_roster_row.is_claimed AND v_roster_row.claimed_by IS DISTINCT FROM p_target_user_id)
         OR (v_roster_row.claimed_by IS NOT NULL AND v_roster_row.claimed_by IS DISTINCT FROM p_target_user_id) THEN
        RAISE EXCEPTION 'This student ID is already claimed.';
      END IF;
      UPDATE public.student_roster
      SET is_claimed = true,
          claimed_by = p_target_user_id,
          claimed_at = COALESCE(claimed_at, now()),
          updated_at = now()
      WHERE id = v_roster_row.id;
    END IF;
  END IF;

  UPDATE public.profiles
  SET admission_status = p_status,
      is_verified = (p_status = 'approved'),
      updated_at = now()
  WHERE id = p_target_user_id;

  INSERT INTO public.admission_audit_logs
    (admin_user_id, target_user_id, institution_id, previous_status, new_status)
  VALUES (v_admin_id, p_target_user_id, v_admin_inst, v_target_status, p_status::text);

  RETURN jsonb_build_object('success', true, 'status', p_status::text);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_admission(uuid, public.admission_status_type) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_admission(uuid, public.admission_status_type) TO authenticated;