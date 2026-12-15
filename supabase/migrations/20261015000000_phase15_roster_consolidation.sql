-- =============================================================================
-- Neo Cash AI — Phase 15: Roster Schema Consolidation & Admission Security
-- =============================================================================

-- 1. Preserve roster academic grouping
ALTER TABLE public.student_roster 
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments(id),
  ADD COLUMN IF NOT EXISTS class_id uuid REFERENCES public.classes(id),
  ADD COLUMN IF NOT EXISTS section_id uuid REFERENCES public.sections(id);

-- Migrate any data from Phase 10 'student_rosters' to Phase 2 'student_roster'
-- Safely copy all existing relationships before dropping
DO $$
DECLARE
  r record;
  target record;
  v_claimed_by uuid;
  v_claimed_at timestamptz;
BEGIN
  FOR r IN SELECT * FROM public.student_rosters LOOP
    -- If it's linked in Phase 10, the user's ID is in profiles
    v_claimed_by := NULL;
    v_claimed_at := NULL;
    DECLARE
      v_match_count int;
    BEGIN
      IF r.is_linked THEN
        SELECT COUNT(id) INTO v_match_count
        FROM public.profiles
        WHERE institution_id = r.institution_id 
          AND student_id = r.student_id 
          AND role = 'student';

        IF v_match_count = 1 THEN
          SELECT id, updated_at INTO v_claimed_by, v_claimed_at
          FROM public.profiles
          WHERE institution_id = r.institution_id 
            AND student_id = r.student_id 
            AND role = 'student';
        ELSIF v_match_count > 1 THEN
          RAISE EXCEPTION 'Multiple distinct users found for linked roster row. Student ID % in institution %', r.student_id, r.institution_id;
        ELSE
          -- 0 matches: safe policy, do not invent an owner.
          v_claimed_by := NULL;
          v_claimed_at := NULL;
        END IF;
      END IF;
    END;

    SELECT * INTO target FROM public.student_roster 
    WHERE institution_id = r.institution_id AND student_id = r.student_id;
    
    IF FOUND THEN
      -- Conflict handling
      IF target.is_claimed AND r.is_linked AND v_claimed_by IS NOT NULL AND target.claimed_by IS NOT NULL AND target.claimed_by IS DISTINCT FROM v_claimed_by THEN
        RAISE EXCEPTION 'Contradictory claims for student % in institution %: User % vs User %', r.student_id, r.institution_id, target.claimed_by, v_claimed_by;
      END IF;
      
      UPDATE public.student_roster SET
        department_id = COALESCE(target.department_id, r.department_id),
        class_id = COALESCE(target.class_id, r.class_id),
        section_id = COALESCE(target.section_id, r.section_id),
        is_claimed = target.is_claimed OR r.is_linked,
        claimed_by = COALESCE(target.claimed_by, v_claimed_by),
        claimed_at = COALESCE(target.claimed_at, v_claimed_at)
      WHERE id = target.id;
    ELSE
      INSERT INTO public.student_roster (
        id, institution_id, student_id, email, full_name, is_claimed, created_at,
        department_id, class_id, section_id, claimed_by, claimed_at
      ) VALUES (
        r.id, r.institution_id, r.student_id, r.email, r.full_name, r.is_linked, r.created_at,
        r.department_id, r.class_id, r.section_id, v_claimed_by, v_claimed_at
      );
    END IF;
  END LOOP;
END;
$$;

-- Now drop the redundant Phase 10 table
DROP TABLE IF EXISTS public.student_rosters CASCADE;

-- Create an audit table for admission reviews
CREATE TABLE IF NOT EXISTS public.admission_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL,
  target_user_id uuid NOT NULL,
  institution_id text NOT NULL,
  previous_status text,
  new_status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admission_audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_select ON public.admission_audit_logs FOR SELECT USING (
  institution_id = public.current_profile_institution() AND public.current_profile_role() IN ('admin', 'head')
);
-- No insert/update/delete policy for clients; handled securely by security definer functions.

-- 3. Replace the submit_admission_request RPC with a secure version
CREATE OR REPLACE FUNCTION public.submit_admission_request(
  p_institution_id text,
  p_student_id text,
  p_full_name text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_current_status text;
  v_current_role text;
  v_current_inst text;
  v_roster_row record;
  v_roster_match boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  -- Reliable email check via auth.users
  SELECT email, email_confirmed_at INTO v_user_email, v_email_confirmed_at 
  FROM auth.users WHERE id = v_user_id;

  -- Ensure caller is not staff or attached to another institution
  SELECT admission_status, role, institution_id 
  INTO v_current_status, v_current_role, v_current_inst 
  FROM public.profiles WHERE id = v_user_id;
  
  IF v_current_role IN ('admin', 'head', 'teacher', 'provisioner', 'demo_controller') THEN
    RAISE EXCEPTION 'Staff accounts cannot submit student admission requests.';
  END IF;

  IF v_current_status = 'approved' THEN
    RAISE EXCEPTION 'You are already approved for an institution.';
  END IF;

  IF v_current_inst IS NOT NULL AND v_current_inst != p_institution_id THEN
    RAISE EXCEPTION 'Your account is already associated with another institution.';
  END IF;

  -- Security check: Match strictly by verified email and student ID
  SELECT * INTO v_roster_row 
  FROM public.student_roster 
  WHERE institution_id = p_institution_id 
    AND student_id = p_student_id
  FOR UPDATE; -- Row-level lock for atomic claim

  IF FOUND THEN
    IF v_roster_row.is_claimed THEN
      RAISE EXCEPTION 'This student ID is already claimed.';
    END IF;

    -- Require exact email match and confirmed email
    IF v_roster_row.email IS NOT NULL 
       AND lower(v_roster_row.email) = lower(v_user_email) 
       AND v_email_confirmed_at IS NOT NULL 
    THEN
      v_roster_match := true;
      
      -- Mark roster as claimed atomically
      UPDATE public.student_roster 
      SET is_claimed = true,
          claimed_by = v_user_id,
          claimed_at = now()
      WHERE id = v_roster_row.id;
    END IF;
  END IF;

  -- Update Profile Safely.
  UPDATE public.profiles SET
    institution_id = p_institution_id,
    student_id = p_student_id,
    full_name = COALESCE(p_full_name, full_name),
    role = 'student',
    admission_status = CASE WHEN v_roster_match THEN 'approved'::public.admission_status_type ELSE 'pending'::public.admission_status_type END,
    is_verified = v_roster_match
  WHERE id = v_user_id;

  RETURN jsonb_build_object(
    'success', true,
    'status', CASE WHEN v_roster_match THEN 'approved' ELSE 'pending' END
  );
END;
$$;

-- 4. Secure admin_review_admission (must enforce same-institution logic and status transitions)
DROP FUNCTION IF EXISTS public.admin_review_admission(uuid, public.admission_status_type);

CREATE OR REPLACE FUNCTION public.admin_review_admission(
  p_target_user_id uuid,
  p_status public.admission_status_type
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_admin_role text := public.current_profile_role();
  v_admin_inst text := public.current_profile_institution();
  v_target_inst text;
  v_target_role text;
  v_target_status text;
BEGIN
  IF v_admin_id IS NULL OR v_admin_role NOT IN ('admin', 'head') THEN
    RAISE EXCEPTION 'Unauthorized: Only admins or heads can review admissions.';
  END IF;

  SELECT institution_id, role, admission_status 
  INTO v_target_inst, v_target_role, v_target_status 
  FROM public.profiles 
  WHERE id = p_target_user_id
  FOR UPDATE; -- lock the target profile

  IF v_target_inst IS NULL OR v_target_inst != v_admin_inst THEN
    RAISE EXCEPTION 'Unauthorized: Student belongs to a different institution.';
  END IF;

  IF v_target_role != 'student' THEN
    RAISE EXCEPTION 'Unauthorized: Target is not a student.';
  END IF;

  IF v_target_status != 'pending' THEN
    RAISE EXCEPTION 'Invalid transition: Target is not in pending state.';
  END IF;

  IF p_status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid review decision. Must be approved or rejected.';
  END IF;

  UPDATE public.profiles 
  SET admission_status = p_status, 
      is_verified = (p_status = 'approved'),
      updated_at = now()
  WHERE id = p_target_user_id;

  INSERT INTO public.admission_audit_logs (admin_user_id, target_user_id, institution_id, previous_status, new_status)
  VALUES (v_admin_id, p_target_user_id, v_admin_inst, v_target_status, p_status::text);

  RETURN jsonb_build_object('success', true);
END;
$$;
