-- Phase 29: Fresh institution operations, cohort targeting, and safe student profile editing.
-- Forward-only: do not modify prior migrations or any remote Supabase project.

ALTER TABLE public.classes
  ADD COLUMN IF NOT EXISTS semester text,
  ADD COLUMN IF NOT EXISTS session_year text;

ALTER TABLE public.student_roster
  ADD COLUMN IF NOT EXISTS semester text,
  ADD COLUMN IF NOT EXISTS session_year text;

-- A class name may be reused across distinct academic sessions or semesters.
ALTER TABLE public.classes DROP CONSTRAINT IF EXISTS uq_class_name;
CREATE UNIQUE INDEX IF NOT EXISTS uq_class_cohort_name
  ON public.classes (
    institution_id,
    COALESCE(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(name),
    COALESCE(session_year, ''),
    COALESCE(semester, '')
  );

-- An admitted student may edit their own academic placement through the guarded RPC below.
-- Never allow direct client changes to role, institution, verification, admission state, or ID.
CREATE OR REPLACE FUNCTION public.check_institution_role_limits()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_admin_count integer;
  v_head_count integer;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.role IS NOT DISTINCT FROM OLD.role
     AND NEW.institution_id IS NOT DISTINCT FROM OLD.institution_id THEN
    RETURN NEW;
  END IF;

  IF NEW.role IN ('admin', 'head') AND NEW.institution_id IS NOT NULL THEN
    PERFORM 1 FROM public.institutions WHERE id = NEW.institution_id FOR UPDATE;

    IF NEW.role = 'admin' THEN
      SELECT COUNT(*) INTO v_admin_count
      FROM public.profiles
      WHERE institution_id = NEW.institution_id AND role = 'admin' AND id <> NEW.id;
      IF v_admin_count >= 1 THEN
        RAISE EXCEPTION 'Institution already has maximum 1 admin.';
      END IF;
    ELSIF NEW.role = 'head' THEN
      SELECT COUNT(*) INTO v_head_count
      FROM public.profiles
      WHERE institution_id = NEW.institution_id AND role = 'head' AND id <> NEW.id;
      IF v_head_count >= 1 THEN
        RAISE EXCEPTION 'Institution already has maximum 1 head.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Reserve the single admin slot across active profiles and pending invitations.
-- create_staff_invitation already locks the institution row before inserting;
-- this trigger also protects any trusted server-side insert path.
CREATE OR REPLACE FUNCTION public.enforce_single_admin_invitation_slot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  IF NEW.role = 'admin' THEN
    PERFORM 1 FROM public.institutions WHERE id = NEW.institution_id FOR UPDATE;
    SELECT
      (SELECT COUNT(*) FROM public.profiles p
        WHERE p.institution_id = NEW.institution_id AND p.role = 'admin')
      +
      (SELECT COUNT(*) FROM public.staff_invitations i
        WHERE i.institution_id = NEW.institution_id
          AND i.role = 'admin'
          AND i.status = 'pending'
          AND i.expires_at > now())
    INTO v_count;

    IF v_count >= 1 THEN
      RAISE EXCEPTION 'Institution already has maximum 1 admin.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_single_admin_invitation_slot ON public.staff_invitations;
CREATE TRIGGER enforce_single_admin_invitation_slot
  BEFORE INSERT ON public.staff_invitations
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_single_admin_invitation_slot();

-- Serialize acceptance and reservation on the same institution lock so an accepted
-- invitation cannot briefly free its slot while a second invitation is created.
CREATE OR REPLACE FUNCTION public.accept_staff_invitation()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_user record;
  v_invite record;
  v_institution_id text;
  v_current_role text;
BEGIN
  SELECT id, email, email_confirmed_at
    INTO v_auth_user
  FROM auth.users
  WHERE id = auth.uid();

  IF v_auth_user.id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.';
  END IF;
  IF v_auth_user.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Email must be confirmed before accepting an invitation.';
  END IF;

  SELECT role INTO v_current_role
  FROM public.profiles
  WHERE id = auth.uid()
  FOR UPDATE;
  IF v_current_role IS NOT NULL AND v_current_role <> 'student' THEN
    RAISE EXCEPTION 'User is already bound to a staff role.';
  END IF;

  SELECT institution_id INTO v_institution_id
  FROM public.staff_invitations
  WHERE email = lower(v_auth_user.email)
    AND status = 'pending'
    AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_institution_id IS NULL THEN
    RAISE EXCEPTION 'No valid pending invitation found for this email.';
  END IF;

  PERFORM 1 FROM public.institutions WHERE id = v_institution_id FOR UPDATE;

  SELECT * INTO v_invite
  FROM public.staff_invitations
  WHERE email = lower(v_auth_user.email)
    AND institution_id = v_institution_id
    AND status = 'pending'
    AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No valid pending invitation found for this email.';
  END IF;
  IF v_invite.role NOT IN ('admin', 'head', 'teacher') THEN
    RAISE EXCEPTION 'Invalid staff invitation role.';
  END IF;

  UPDATE public.staff_invitations
  SET status = 'accepted', updated_at = now()
  WHERE id = v_invite.id;

  UPDATE public.profiles
  SET role = v_invite.role,
      institution_id = v_invite.institution_id,
      is_verified = true
  WHERE id = auth.uid();

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_staff_invitation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_staff_invitation() TO authenticated;

-- Institutions activate only after their single admin and single head have accepted.
CREATE OR REPLACE FUNCTION public.activate_institution(p_inst_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_count integer;
  v_head_count integer;
BEGIN
  IF public.current_profile_role() <> 'provisioner' THEN
    RAISE EXCEPTION 'Only provisioners can activate institutions.';
  END IF;

  PERFORM 1 FROM public.institutions WHERE id = p_inst_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Institution not found.';
  END IF;

  SELECT COUNT(*) INTO v_admin_count
  FROM public.profiles WHERE institution_id = p_inst_id AND role = 'admin';
  SELECT COUNT(*) INTO v_head_count
  FROM public.profiles WHERE institution_id = p_inst_id AND role = 'head';

  IF v_admin_count <> 1 THEN
    RAISE EXCEPTION 'Institution must have exactly 1 Admin before activation.';
  END IF;
  IF v_head_count <> 1 THEN
    RAISE EXCEPTION 'Institution must have exactly 1 Head before activation.';
  END IF;

  UPDATE public.institutions SET is_active = true WHERE id = p_inst_id;
END;
$$;

REVOKE ALL ON FUNCTION public.activate_institution(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_institution(text) TO authenticated;

-- A student's placement is editable only after admission approval. IDs and hierarchy
-- are checked against the same institution, and the student cannot change their role,
-- institution, or admission/verification status through this function.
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
    SELECT 1 FROM public.departments
    WHERE id = p_department_id AND institution_id = v_profile.institution_id AND NOT is_archived
  ) THEN
    RAISE EXCEPTION 'Selected department is not available in your institution.';
  END IF;

  IF p_class_id IS NOT NULL THEN
    SELECT department_id INTO v_class_department
    FROM public.classes
    WHERE id = p_class_id AND institution_id = v_profile.institution_id AND NOT is_archived;
    IF NOT FOUND OR v_class_department IS DISTINCT FROM p_department_id THEN
      RAISE EXCEPTION 'Selected class does not belong to the selected department.';
    END IF;
  END IF;

  IF p_section_id IS NOT NULL AND (
    p_class_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.sections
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
        semester = NULLIF(trim(p_semester), ''),
        session_year = NULLIF(trim(p_session_year), ''),
        updated_at = now()
    WHERE id = auth.uid();

    UPDATE public.student_roster
    SET student_id = trim(p_student_id),
        department_id = p_department_id,
        class_id = p_class_id,
        section_id = p_section_id,
        semester = NULLIF(trim(p_semester), ''),
        session_year = NULLIF(trim(p_session_year), '')
    WHERE claimed_by = auth.uid();
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Student ID is already in use in this institution.';
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.update_student_academic_profile(text, text, text, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_student_academic_profile(text, text, text, uuid, uuid, uuid, text, text) TO authenticated;

-- Durable institution announcements are visible only to members of their institution.
CREATE TABLE IF NOT EXISTS public.institution_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  title text NOT NULL,
  body text NOT NULL,
  department_id uuid REFERENCES public.departments(id),
  class_id uuid REFERENCES public.classes(id),
  section_id uuid REFERENCES public.sections(id),
  session_year text,
  semester text,
  recipient_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institution_announcements_title_length CHECK (length(title) BETWEEN 1 AND 120),
  CONSTRAINT institution_announcements_body_length CHECK (length(body) BETWEEN 1 AND 2000)
);

ALTER TABLE public.institution_announcements ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.institution_announcements TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.institution_announcements FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS institution_announcements_member_read ON public.institution_announcements;
CREATE POLICY institution_announcements_member_read
  ON public.institution_announcements FOR SELECT TO authenticated
  USING (
    institution_id = public.current_profile_institution()
    AND (
      public.current_profile_role() IN ('admin', 'head')
      OR (
        public.current_profile_role() = 'student'
        AND EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid()
            AND p.admission_status = 'approved'
        )
      )
    )
  );

CREATE OR REPLACE FUNCTION public.send_cohort_announcement(
  p_title text,
  p_body text,
  p_department_id uuid DEFAULT NULL,
  p_class_id uuid DEFAULT NULL,
  p_section_id uuid DEFAULT NULL,
  p_session_year text DEFAULT NULL,
  p_semester text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_institution_id text := public.current_profile_institution();
  v_announcement_id uuid;
  v_student record;
  v_count integer := 0;
  v_class_department uuid;
BEGIN
  IF auth.uid() IS NULL OR public.current_profile_role() NOT IN ('admin', 'head') THEN
    RAISE EXCEPTION 'Only institution admins or heads can send announcements.';
  END IF;
  IF v_institution_id IS NULL THEN
    RAISE EXCEPTION 'Institution membership is required.';
  END IF;
  IF NULLIF(trim(p_title), '') IS NULL OR length(trim(p_title)) > 120 THEN
    RAISE EXCEPTION 'Title must contain 1 to 120 characters.';
  END IF;
  IF NULLIF(trim(p_body), '') IS NULL OR length(trim(p_body)) > 2000 THEN
    RAISE EXCEPTION 'Message must contain 1 to 2000 characters.';
  END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments
    WHERE id = p_department_id AND institution_id = v_institution_id AND NOT is_archived
  ) THEN
    RAISE EXCEPTION 'Selected department is not available in your institution.';
  END IF;

  IF p_class_id IS NOT NULL THEN
    SELECT department_id INTO v_class_department
    FROM public.classes
    WHERE id = p_class_id AND institution_id = v_institution_id AND NOT is_archived;
    IF NOT FOUND OR v_class_department IS DISTINCT FROM p_department_id THEN
      RAISE EXCEPTION 'Selected class does not belong to the selected department.';
    END IF;
  END IF;

  IF p_section_id IS NOT NULL AND (
    p_class_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.sections
      WHERE id = p_section_id AND institution_id = v_institution_id
        AND class_id = p_class_id AND NOT is_archived
    )
  ) THEN
    RAISE EXCEPTION 'Selected section does not belong to the selected class.';
  END IF;

  INSERT INTO public.institution_announcements (
    institution_id, created_by, title, body, department_id, class_id, section_id, session_year, semester
  ) VALUES (
    v_institution_id, auth.uid(), trim(p_title), trim(p_body),
    p_department_id, p_class_id, p_section_id,
    NULLIF(trim(p_session_year), ''), NULLIF(trim(p_semester), '')
  )
  RETURNING id INTO v_announcement_id;

  FOR v_student IN
    SELECT id
    FROM public.profiles
    WHERE institution_id = v_institution_id
      AND role = 'student'
      AND admission_status = 'approved'
      AND (p_department_id IS NULL OR department_id = p_department_id)
      AND (p_class_id IS NULL OR class_id = p_class_id)
      AND (p_section_id IS NULL OR section_id = p_section_id)
      AND (NULLIF(trim(p_session_year), '') IS NULL OR session_year = trim(p_session_year))
      AND (NULLIF(trim(p_semester), '') IS NULL OR semester = trim(p_semester))
    ORDER BY id
  LOOP
    PERFORM public.create_notification(
      v_student.id, 'admin_message', trim(p_title), trim(p_body), '🔔',
      NULL, 'announcement', v_announcement_id
    );
    v_count := v_count + 1;
  END LOOP;

  UPDATE public.institution_announcements
  SET recipient_count = v_count
  WHERE id = v_announcement_id;

  RETURN jsonb_build_object('announcement_id', v_announcement_id, 'recipient_count', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.send_cohort_announcement(text, text, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_cohort_announcement(text, text, uuid, uuid, uuid, text, text) TO authenticated;

-- Fee assignments use the same institution/cohort boundaries and send a notification
-- via the existing fee insert trigger. Per-student advisory locks make retries and
-- concurrent admin submissions safe against duplicate fee rows.
CREATE OR REPLACE FUNCTION public.assign_cohort_fee(
  p_institution_id text,
  p_title text,
  p_amount numeric,
  p_due_date date,
  p_category text DEFAULT 'Tuition',
  p_description text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_class_id uuid DEFAULT NULL,
  p_section_id uuid DEFAULT NULL,
  p_session_year text DEFAULT NULL,
  p_semester text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile record;
  v_assigned_count integer := 0;
  v_class_department uuid;
  v_lock_key bigint;
BEGIN
  IF auth.uid() IS NULL OR public.current_profile_role() NOT IN ('admin', 'head') THEN
    RAISE EXCEPTION 'Only institution admins or heads can assign fees.';
  END IF;
  IF p_institution_id IS DISTINCT FROM public.current_profile_institution() THEN
    RAISE EXCEPTION 'Cannot assign fees outside your institution.';
  END IF;
  IF NULLIF(trim(p_title), '') IS NULL OR length(trim(p_title)) > 160 THEN
    RAISE EXCEPTION 'Fee title must contain 1 to 160 characters.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Fee amount must be greater than zero.';
  END IF;
  IF p_due_date IS NULL THEN
    RAISE EXCEPTION 'Fee due date is required.';
  END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments
    WHERE id = p_department_id AND institution_id = p_institution_id AND NOT is_archived
  ) THEN
    RAISE EXCEPTION 'Selected department is not available in your institution.';
  END IF;
  IF p_class_id IS NOT NULL THEN
    SELECT department_id INTO v_class_department
    FROM public.classes
    WHERE id = p_class_id AND institution_id = p_institution_id AND NOT is_archived;
    IF NOT FOUND OR v_class_department IS DISTINCT FROM p_department_id THEN
      RAISE EXCEPTION 'Selected class does not belong to the selected department.';
    END IF;
  END IF;
  IF p_section_id IS NOT NULL AND (
    p_class_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.sections
      WHERE id = p_section_id AND institution_id = p_institution_id
        AND class_id = p_class_id AND NOT is_archived
    )
  ) THEN
    RAISE EXCEPTION 'Selected section does not belong to the selected class.';
  END IF;

  FOR v_profile IN
    SELECT id
    FROM public.profiles
    WHERE institution_id = p_institution_id
      AND role = 'student'
      AND admission_status = 'approved'
      AND (p_department_id IS NULL OR department_id = p_department_id)
      AND (p_class_id IS NULL OR class_id = p_class_id)
      AND (p_section_id IS NULL OR section_id = p_section_id)
      AND (NULLIF(trim(p_session_year), '') IS NULL OR session_year = trim(p_session_year))
      AND (NULLIF(trim(p_semester), '') IS NULL OR semester = trim(p_semester))
    ORDER BY id
  LOOP
    v_lock_key := hashtextextended(
      v_profile.id::text || '|' || trim(p_title) || '|' || p_amount::text || '|' || p_due_date::text,
      0
    );
    PERFORM pg_advisory_xact_lock(v_lock_key);

    IF NOT EXISTS (
      SELECT 1 FROM public.fees
      WHERE user_id = v_profile.id
        AND title = trim(p_title)
        AND amount = p_amount
        AND due_date = p_due_date
    ) THEN
      INSERT INTO public.fees (
        user_id, institution_id, title, amount, original_amount, due_date,
        issued_date, status, category, description
      ) VALUES (
        v_profile.id, p_institution_id, trim(p_title), p_amount, p_amount, p_due_date,
        CURRENT_DATE, 'due', COALESCE(NULLIF(trim(p_category), ''), 'Tuition'),
        NULLIF(trim(p_description), '')
      );
      v_assigned_count := v_assigned_count + 1;
    END IF;
  END LOOP;

  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (
    auth.uid(), p_institution_id, auth.uid(), 'COHORT_FEE_ASSIGNED',
    jsonb_build_object(
      'title', trim(p_title), 'amount', p_amount, 'due_date', p_due_date,
      'assigned_count', v_assigned_count,
      'department_id', p_department_id, 'class_id', p_class_id,
      'section_id', p_section_id, 'session_year', p_session_year, 'semester', p_semester
    )
  );

  RETURN jsonb_build_object('assigned_count', v_assigned_count);
END;
$$;

REVOKE ALL ON FUNCTION public.assign_cohort_fee(text, text, numeric, date, text, text, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_cohort_fee(text, text, numeric, date, text, text, uuid, uuid, uuid, text, text) TO authenticated;

