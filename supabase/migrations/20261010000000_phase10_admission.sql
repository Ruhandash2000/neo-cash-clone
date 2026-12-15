-- =============================================================================
-- Neo Cash AI — Phase 10: Admission & Roster Management
-- =============================================================================

-- 1. ADMISSION STATUS ENUM
CREATE TYPE public.admission_status_type AS ENUM ('pending', 'approved', 'rejected', 'changes_requested');

-- 2. PROFILE COLUMNS
ALTER TABLE public.profiles 
  ADD COLUMN IF NOT EXISTS admission_status public.admission_status_type DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS student_id text;

-- 3. STUDENT ROSTER TABLE (Uploaded by Admins)
CREATE TABLE public.student_rosters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL REFERENCES public.institutions(id),
  student_id text NOT NULL,
  email text,
  full_name text,
  is_linked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Prevent duplicate roster entries per institution
  CONSTRAINT uq_institution_student_id UNIQUE (institution_id, student_id)
);

-- 4. ROSTER RLS
ALTER TABLE public.student_rosters ENABLE ROW LEVEL SECURITY;

CREATE POLICY roster_admin_select ON public.student_rosters FOR SELECT USING (
  public.current_profile_role() IN ('admin', 'head', 'provisioner') AND
  (public.current_profile_role() = 'provisioner' OR institution_id = public.current_profile_institution())
);

CREATE POLICY roster_admin_insert ON public.student_rosters FOR INSERT WITH CHECK (
  public.current_profile_role() IN ('admin', 'head') AND
  institution_id = public.current_profile_institution()
);

CREATE POLICY roster_admin_update ON public.student_rosters FOR UPDATE USING (
  public.current_profile_role() IN ('admin', 'head') AND
  institution_id = public.current_profile_institution()
);

CREATE POLICY roster_admin_delete ON public.student_rosters FOR DELETE USING (
  public.current_profile_role() IN ('admin', 'head') AND
  institution_id = public.current_profile_institution()
);

-- 5. SECURE ADMISSION RPC
-- Replaces client-side upsert. Matches roster automatically.
CREATE OR REPLACE FUNCTION public.submit_admission_request(
  p_institution_id text,
  p_student_id text,
  p_full_name text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_current_status text;
  v_roster_match boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  -- Ensure user doesn't already have an active profile with a different institution
  SELECT admission_status INTO v_current_status FROM public.profiles WHERE id = v_user_id;
  
  IF v_current_status = 'approved' THEN
    RAISE EXCEPTION 'You are already approved for an institution.';
  END IF;

  -- Check Roster Match
  IF EXISTS (
    SELECT 1 FROM public.student_rosters 
    WHERE institution_id = p_institution_id 
      AND student_id = p_student_id
      AND is_linked = false
  ) THEN
    v_roster_match := true;
    -- Mark roster as linked
    UPDATE public.student_rosters 
    SET is_linked = true 
    WHERE institution_id = p_institution_id AND student_id = p_student_id;
  END IF;

  -- Update Profile Safely
  UPDATE public.profiles SET
    institution_id = p_institution_id,
    student_id = p_student_id,
    full_name = COALESCE(p_full_name, full_name),
    role = 'student',
    admission_status = CASE WHEN v_roster_match THEN 'approved'::public.admission_status_type ELSE 'pending'::public.admission_status_type END
  WHERE id = v_user_id;

  RETURN jsonb_build_object(
    'success', true,
    'status', CASE WHEN v_roster_match THEN 'approved' ELSE 'pending' END
  );
END;
$$;

-- 6. ADMIN ADMISSION APPROVAL RPC
CREATE OR REPLACE FUNCTION public.admin_review_admission(
  p_target_user_id uuid,
  p_status public.admission_status_type
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_inst text;
  v_target_inst text;
BEGIN
  v_admin_inst := public.current_profile_institution();
  
  IF public.current_profile_role() NOT IN ('admin', 'head') THEN
    RAISE EXCEPTION 'Unauthorized: Only Admin or Head can review admissions.';
  END IF;

  SELECT institution_id INTO v_target_inst FROM public.profiles WHERE id = p_target_user_id AND role = 'student';

  IF v_target_inst IS NULL OR v_target_inst <> v_admin_inst THEN
    RAISE EXCEPTION 'Unauthorized: Cannot review students outside your institution.';
  END IF;

  UPDATE public.profiles SET admission_status = p_status WHERE id = p_target_user_id;
  
  -- Audit Log
  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (p_target_user_id, v_admin_inst, auth.uid(), 'ADMISSION_REVIEWED', jsonb_build_object('new_status', p_status));
END;
$$;
