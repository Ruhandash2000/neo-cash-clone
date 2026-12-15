-- Phase 33: Seed the institution catalog used by student onboarding and align
-- invitation reservations with the one-admin / one-head institution policy.
-- Forward-only. Apply to a local database for verification before any remote rollout.

INSERT INTO public.institutions (id, name, type, location, is_verified, is_active)
VALUES
  ('dhaka-university', 'University of Dhaka', 'University', 'Dhaka, Dhaka Division', false, false),
  ('buet', 'Bangladesh University of Engineering & Technology', 'University', 'Dhaka, Dhaka Division', false, false),
  ('brac-university', 'BRAC University', 'University', 'Dhaka, ঢাকা', false, false),
  ('nsu', 'North South University', 'University', 'Dhaka, Dhaka Division', false, false),
  ('aust', 'Ahsanullah University of Science & Technology', 'University', 'Dhaka, Dhaka Division', false, false),
  ('iub', 'Independent University Bangladesh', 'University', 'Dhaka, Dhaka Division', false, false),
  ('diu', 'Daffodil International University', 'University', 'Dhaka, ঢাকা', false, false),
  ('east-west', 'East West University', 'University', 'Dhaka, Dhaka Division', false, false),
  ('aiub', 'American International University Bangladesh', 'University', 'Dhaka, Dhaka Division', false, false),
  ('stamford', 'Stamford University Bangladesh', 'University', 'Dhaka, Dhaka Division', false, false),
  ('duet', 'Dhaka University of Engineering & Technology', 'University', 'Gazipur, Dhaka Division', false, false),
  ('dhaka-international', 'Dhaka International University', 'University', 'Dhaka, Dhaka Division', false, false),
  ('dhaka-city-college', 'Dhaka City College', 'College', 'Dhaka, Dhaka Division', false, false),
  ('dhaka-college', 'Dhaka College', 'College', 'ঢাকা, Dhaka Division', false, false),
  ('dhaka-model-degree', 'Dhaka Model Degree College', 'College', 'Dhaka, Dhaka Division', false, false),
  ('dn-degree', 'D N Degree College (ডি এন ডিগ্রি কেলজ)', 'College', 'রাণীশংকেল', false, false),
  ('mirpur-mdc', 'মিরপুর ডেভেলপমেন্ট কমিটি (এম.ডি.পি) মডেল স্কুল অ্যান্ড কলেজ', 'College', 'ঢাকা, ঢাকা বিভাগ', false, false),
  ('pfda-vocational', 'P F D A Vocational Training Centre', 'College', 'Dhaka', false, false),
  ('rajuk-college', 'Rajuk Uttara Model College', 'College', 'Dhaka, Dhaka Division', false, false),
  ('milestone-college', 'Milestone College', 'College', 'Dhaka, Dhaka Division', false, false),
  ('govt-shahid-suhrawardy', 'Government Shahid Suhrawardy College, Dhaka', 'College', 'Dhaka', false, false),
  ('chittagong-university', 'University of Chittagong', 'University', 'Chittagong, Chittagong Division', false, false),
  ('cuet', 'Chittagong University of Engineering & Technology', 'University', 'Chittagong, Chittagong Division', false, false),
  ('premier-university', 'Premier University', 'University', 'Chittagong, Chittagong Division', false, false),
  ('rajshahi-university', 'University of Rajshahi', 'University', 'Rajshahi, Rajshahi Division', false, false),
  ('ruet', 'Rajshahi University of Engineering & Technology', 'University', 'Rajshahi, Rajshahi Division', false, false),
  ('khulna-university', 'Khulna University', 'University', 'Khulna, Khulna Division', false, false),
  ('kuet', 'Khulna University of Engineering & Technology', 'University', 'Khulna, Khulna Division', false, false),
  ('dhaka-polytechnic', 'Dhaka Polytechnic Institute', 'Polytechnic', 'Dhaka, C', false, false),
  ('dinajpur-polytechnic', 'Dinajpur Polytechnic Institute', 'Polytechnic', 'Dinajpur, Rangpur Division', false, false),
  ('viqarunnisa', 'Viqarunnisa Noon School & College', 'School', 'Dhaka, Dhaka Division', false, false),
  ('motijheel-girls', 'Motijheel Govt. Girls High School', 'School', 'Dhaka, Dhaka Division', false, false),
  ('scholastica', 'Scholastica School', 'School', 'Dhaka, Dhaka Division', false, false),
  ('sunnydale', 'Sunnydale School', 'School', 'Dhaka, Dhaka Division', false, false)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    type = EXCLUDED.type,
    location = EXCLUDED.location;

-- Existing demo seed rows are not open to students unless exactly one real
-- Admin and one real Head account already belong to that institution.
UPDATE public.institutions AS institution
SET is_active = (
  SELECT COUNT(*) FILTER (WHERE profile.role = 'admin') = 1
     AND COUNT(*) FILTER (WHERE profile.role = 'head') = 1
  FROM public.profiles AS profile
  WHERE profile.institution_id = institution.id
)
WHERE institution.id IN (
  'dhaka-university', 'buet', 'brac-university', 'nsu', 'aust', 'iub', 'diu',
  'east-west', 'aiub', 'stamford', 'duet', 'dhaka-international',
  'dhaka-city-college', 'dhaka-college', 'dhaka-model-degree', 'dn-degree',
  'mirpur-mdc', 'pfda-vocational', 'rajuk-college', 'milestone-college',
  'govt-shahid-suhrawardy', 'chittagong-university', 'cuet', 'premier-university',
  'rajshahi-university', 'ruet', 'khulna-university', 'kuet', 'dhaka-polytechnic',
  'dinajpur-polytechnic', 'viqarunnisa', 'motijheel-girls', 'scholastica', 'sunnydale'
);

-- An institution cannot accept student applications without both designated
-- staff roles. Preserve already-active institutions; new catalog rows remain
-- inactive until their real staff invitations are accepted and activated.
ALTER TABLE public.staff_invitations
  ADD COLUMN IF NOT EXISTS auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

UPDATE public.staff_invitations
SET status = 'expired', updated_at = now()
WHERE status = 'pending' AND expires_at <= now();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.staff_invitations
    WHERE status = 'pending'
    GROUP BY lower(btrim(email))
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot normalize staff invitations: duplicate pending email addresses exist.';
  END IF;
END;
$$;

UPDATE public.staff_invitations
SET email = lower(btrim(email))
WHERE email IS DISTINCT FROM lower(btrim(email));

UPDATE public.staff_invitations AS invitation
SET auth_user_id = auth_user.id
FROM auth.users AS auth_user
WHERE invitation.auth_user_id IS NULL
  AND lower(auth_user.email) = lower(invitation.email);

DROP INDEX IF EXISTS public.staff_invitations_email_pending_idx;
CREATE UNIQUE INDEX IF NOT EXISTS staff_invitations_email_pending_lower_idx
  ON public.staff_invitations (lower(email))
  WHERE status = 'pending';

CREATE OR REPLACE FUNCTION public.create_staff_invitation(
  p_email text,
  p_role text,
  p_inst_id text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_invite_id uuid;
  v_existing_id uuid;
  v_caller_role text;
  v_caller_inst text;
  v_slot_count integer;
BEGIN
  IF v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'A valid staff email address is required.';
  END IF;
  IF p_inst_id IS NULL OR btrim(p_inst_id) = '' THEN
    RAISE EXCEPTION 'A valid institution is required.';
  END IF;
  IF p_role NOT IN ('admin', 'head', 'teacher') THEN
    RAISE EXCEPTION 'Invalid role. Only admin, head, or teacher can be invited.';
  END IF;

  v_caller_role := public.current_profile_role();
  v_caller_inst := public.current_profile_institution();
  IF v_caller_role = 'provisioner' THEN
    IF p_role = 'teacher' THEN
      RAISE EXCEPTION 'Provisioner should not create teachers directly.';
    END IF;
  ELSIF v_caller_role = 'admin' THEN
    IF p_role <> 'teacher' THEN
      RAISE EXCEPTION 'Admin can only create teachers.';
    END IF;
    IF p_inst_id <> v_caller_inst THEN
      RAISE EXCEPTION 'Cannot assign staff to another institution.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  -- Serializes every reservation for the same institution before counting slots.
  PERFORM id FROM public.institutions WHERE id = p_inst_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Institution not found.';
  END IF;

  UPDATE public.staff_invitations
     SET status = 'expired', updated_at = now()
   WHERE lower(email) = v_email
     AND status = 'pending'
     AND expires_at <= now();

  SELECT id INTO v_existing_id
    FROM public.staff_invitations
   WHERE lower(email) = v_email
     AND status = 'pending'
     AND expires_at > now()
   FOR UPDATE;

  IF FOUND THEN
    UPDATE public.staff_invitations
       SET expires_at = now() + interval '7 days', updated_at = now()
     WHERE id = v_existing_id
       AND role = p_role
       AND institution_id = p_inst_id
    RETURNING id INTO v_invite_id;
    IF v_invite_id IS NULL THEN
      RAISE EXCEPTION 'A pending invitation for this email already exists with a different role or institution.';
    END IF;
    RETURN v_invite_id;
  END IF;

  IF p_role IN ('admin', 'head') THEN
    SELECT COUNT(*) INTO v_slot_count
      FROM (
        SELECT id
          FROM public.profiles
         WHERE institution_id = p_inst_id AND role = p_role
        UNION ALL
        SELECT id
          FROM public.staff_invitations
         WHERE institution_id = p_inst_id
           AND role = p_role
           AND status = 'pending'
           AND expires_at > now()
      ) AS occupied_slots;
    IF v_slot_count >= 1 THEN
      RAISE EXCEPTION 'Institution already has maximum 1 %.', p_role;
    END IF;
  END IF;

  INSERT INTO public.staff_invitations (email, role, institution_id, invited_by, expires_at)
  VALUES (v_email, p_role, p_inst_id, auth.uid(), now() + interval '7 days')
  RETURNING id INTO v_invite_id;
  RETURN v_invite_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_staff_invitation(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_staff_invitation(text, text, text) TO authenticated;

-- Every student registration must wait for the selected institution's Admin.
-- Roster matches are retained for review and only claimed after an Admin approves.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admission_submitted_at timestamptz;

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
  v_submitted_at timestamptz;
  v_institution_active boolean;
  v_roster_count integer;
  v_roster_row public.student_roster%ROWTYPE;
  v_existing_claim uuid;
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

  SELECT admission_status::text, role, institution_id, admission_submitted_at
  INTO v_current_status, v_current_role, v_current_inst, v_submitted_at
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
  IF v_current_inst IS NOT NULL AND v_current_inst <> p_institution_id THEN
    RAISE EXCEPTION 'Your account is already associated with another institution.';
  END IF;
  IF v_current_status = 'pending' AND v_submitted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Your admission application is already pending review.';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_institution_id || ':' || lower(btrim(p_student_id)), 0)
  );

  SELECT count(*) INTO v_roster_count
  FROM public.student_roster
  WHERE institution_id = p_institution_id
    AND lower(btrim(student_id)) = lower(btrim(p_student_id));
  IF v_roster_count > 1 THEN
    RAISE EXCEPTION 'This registration number needs institution review before it can be submitted.';
  END IF;

  IF v_roster_count = 1 THEN
    SELECT * INTO v_roster_row
    FROM public.student_roster
    WHERE institution_id = p_institution_id
      AND lower(btrim(student_id)) = lower(btrim(p_student_id))
    FOR UPDATE;

    IF v_roster_row.is_claimed AND v_roster_row.claimed_by IS DISTINCT FROM v_user_id THEN
      RAISE EXCEPTION 'This student ID is already claimed.';
    END IF;
  END IF;

  SELECT id INTO v_existing_claim
  FROM public.profiles
  WHERE institution_id = p_institution_id
    AND lower(btrim(student_id)) = lower(btrim(p_student_id))
    AND id <> v_user_id
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'This student ID is already claimed.';
  END IF;

  BEGIN
    UPDATE public.profiles
    SET institution_id = p_institution_id,
        student_id = btrim(p_student_id),
        full_name = btrim(p_full_name),
        role = 'student',
        admission_status = 'pending'::public.admission_status_type,
        admission_submitted_at = now(),
        is_verified = false,
        updated_at = now()
    WHERE id = v_user_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This student ID is already claimed.';
  END;

  -- The profile may already have had pending status before a school was chosen,
  -- so the status trigger alone cannot reliably notify the institution Admin.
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

-- Approval, not submission, claims a matching uploaded roster row.
DROP FUNCTION IF EXISTS public.admin_review_admission(uuid, public.admission_status_type);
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
  v_roster_row public.student_roster%ROWTYPE;
BEGIN
  IF v_admin_id IS NULL OR v_admin_role <> 'admin' THEN
    RAISE EXCEPTION 'Unauthorized: Only an institution Admin can review admissions.';
  END IF;
  IF p_status NOT IN ('approved', 'rejected') THEN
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
  IF v_target_role <> 'student' THEN
    RAISE EXCEPTION 'Unauthorized: Target is not a student.';
  END IF;
  IF v_target_status <> 'pending' THEN
    RAISE EXCEPTION 'Invalid transition: Target is not in pending state.';
  END IF;

  IF p_status = 'approved' THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended(v_target_inst || ':' || lower(btrim(v_target_student_id)), 0)
    );
    SELECT * INTO v_roster_row
    FROM public.student_roster
    WHERE institution_id = v_target_inst
      AND lower(btrim(student_id)) = lower(btrim(v_target_student_id))
    FOR UPDATE;
    IF FOUND THEN
      IF v_roster_row.is_claimed AND v_roster_row.claimed_by IS DISTINCT FROM p_target_user_id THEN
        RAISE EXCEPTION 'This registration number is already claimed.';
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

-- Pending notifications are sent explicitly by submit_admission_request so a
-- profile created with a default pending state still notifies the institution.
CREATE OR REPLACE FUNCTION public.trigger_admission_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD IS NULL OR NEW.admission_status IS DISTINCT FROM OLD.admission_status THEN
    IF NEW.admission_status = 'approved' THEN
      PERFORM public.create_notification(
        NEW.id, 'admission_approved', 'Admission Approved',
        'Your institution approved your student application.', '✅', NULL, 'profile', NEW.id
      );
    ELSIF NEW.admission_status = 'rejected' THEN
      PERFORM public.create_notification(
        NEW.id, 'admission_rejected', 'Admission Rejected',
        'Your institution did not approve your application. Contact the institution for next steps.',
        '❌', NULL, 'profile', NEW.id
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
