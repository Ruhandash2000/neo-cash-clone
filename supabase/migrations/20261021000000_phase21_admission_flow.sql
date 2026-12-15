-- Phase 21: Admission Flow & Signup Roster Fix
-- 1. Remove unsafe signup-time auto-verification from handle_new_user
-- 2. Add institution existence validation to submit_admission_request

-- 1. SECURE `handle_new_user`
-- It MUST NEVER auto-verify students based on unconfirmed email.
-- ALL users start as safe unverified students. After confirmation, 
-- they use submit_admission_request() to atomically claim the roster row.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Absolute Fallback: Unverified Student
  INSERT INTO public.profiles (
    id, username, email, role, is_verified, onboarding_completed, admission_status
  )
  VALUES (
    NEW.id, 
    COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
    NEW.email,
    'student', 
    false,
    false,
    'pending'
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 2. SECURE `submit_admission_request`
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

  -- Validate institution exists
  IF NOT EXISTS (SELECT 1 FROM public.institutions WHERE id = p_institution_id) THEN
    RAISE EXCEPTION 'Invalid institution selected.';
  END IF;

  IF trim(p_student_id) = '' THEN
    RAISE EXCEPTION 'Student ID is required.';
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
