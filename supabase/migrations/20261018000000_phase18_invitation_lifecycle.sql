-- =============================================================================
-- Neo Cash AI — Phase 18: Invitation Lifecycle & RLS Hardening
-- =============================================================================

-- 1. CREATE `accept_staff_invitation` RPC
-- Users must call this RPC to consume a trusted invite and upgrade their role.
CREATE OR REPLACE FUNCTION public.accept_staff_invitation()
RETURNS boolean AS $$
DECLARE
  v_invite RECORD;
  v_email TEXT;
BEGIN
  -- Get current authenticated user's email securely from Auth
  SELECT email INTO v_email FROM auth.users WHERE id = auth.uid();
  
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.';
  END IF;

  -- Find pending invitation for exactly this email
  SELECT * INTO v_invite FROM public.staff_invitations 
  WHERE email = v_email AND status = 'pending' AND expires_at > now()
  ORDER BY created_at DESC LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No valid pending invitation found for this email.';
  END IF;

  -- Consume the invitation atomically
  UPDATE public.staff_invitations 
  SET status = 'accepted', updated_at = now() 
  WHERE id = v_invite.id;

  -- Upgrade profile role
  UPDATE public.profiles 
  SET role = v_invite.role, 
      institution_id = v_invite.institution_id, 
      is_verified = true 
  WHERE id = auth.uid();

  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;


-- 2. SECURE `handle_new_user`
-- It MUST NEVER mark invites accepted or assign staff roles automatically.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_roster_record RECORD;
BEGIN
  -- We NO LONGER check staff_invitations here. 
  -- Users must explicitly call accept_staff_invitation() after signing up.

  -- Fallback to Student Roster Match
  SELECT * INTO v_roster_record
  FROM public.student_roster
  WHERE email = NEW.email
  LIMIT 1;

  IF FOUND THEN
    INSERT INTO public.profiles (
      id, username, email, full_name, role, institution_id, is_verified, 
      student_id, department, class_year, section, onboarding_completed, onboarding_completed_at
    )
    VALUES (
      NEW.id, 
      COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
      NEW.email,
      v_roster_record.full_name,
      'student',
      v_roster_record.institution_id,
      true,
      v_roster_record.student_id,
      v_roster_record.department,
      v_roster_record.class_year,
      v_roster_record.section,
      true,
      now()
    )
    ON CONFLICT (id) DO NOTHING;
  ELSE
    -- Absolute Fallback: Unverified Student
    INSERT INTO public.profiles (
      id, username, email, role, is_verified, onboarding_completed
    )
    VALUES (
      NEW.id, 
      COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
      NEW.email,
      'student', 
      false,
      false
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- 3. RESTRICT INVITATION ROLES
-- Do not allow creating 'provisioner' invitations
CREATE OR REPLACE FUNCTION public.create_staff_invitation(
  p_email TEXT,
  p_role TEXT,
  p_inst_id TEXT
) RETURNS UUID AS $$
DECLARE
  v_admin_count INT;
  v_head_count INT;
  v_invite_id UUID;
  v_existing_id UUID;
  v_caller_role TEXT;
  v_caller_inst TEXT;
BEGIN
  -- Strict role check
  IF p_role NOT IN ('admin', 'head', 'teacher') THEN
    RAISE EXCEPTION 'Invalid role. Only admin, head, or teacher can be invited.';
  END IF;

  -- 1. Verify Caller (must be provisioner or admin of same inst)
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

  -- 2. Lock institution to serialize concurrent overallocation checks
  PERFORM id FROM public.institutions WHERE id = p_inst_id FOR UPDATE;

  -- 3. Check for existing pending invite
  SELECT id INTO v_existing_id FROM public.staff_invitations 
  WHERE email = p_email AND status = 'pending';

  IF FOUND THEN
    -- Idempotency: if exact match, extend expiry and return it.
    UPDATE public.staff_invitations SET expires_at = now() + interval '7 days', updated_at = now()
    WHERE id = v_existing_id AND role = p_role AND institution_id = p_inst_id
    RETURNING id INTO v_invite_id;
    
    IF v_invite_id IS NULL THEN
      RAISE EXCEPTION 'A pending invitation for this email already exists with a different role or institution.';
    END IF;
    RETURN v_invite_id;
  END IF;

  -- 4. Check Strict Slot Limits (Existing Profiles + Pending Invites)
  IF p_role = 'admin' THEN
    SELECT COUNT(*) INTO v_admin_count FROM (
      SELECT id FROM public.profiles WHERE institution_id = p_inst_id AND role = 'admin'
      UNION ALL
      SELECT id FROM public.staff_invitations WHERE institution_id = p_inst_id AND role = 'admin' AND status = 'pending'
    ) AS combined_admins;
    IF v_admin_count >= 2 THEN RAISE EXCEPTION 'Institution already has maximum 2 admins.'; END IF;
  END IF;

  IF p_role = 'head' THEN
    SELECT COUNT(*) INTO v_head_count FROM (
      SELECT id FROM public.profiles WHERE institution_id = p_inst_id AND role = 'head'
      UNION ALL
      SELECT id FROM public.staff_invitations WHERE institution_id = p_inst_id AND role = 'head' AND status = 'pending'
    ) AS combined_heads;
    IF v_head_count >= 1 THEN RAISE EXCEPTION 'Institution already has maximum 1 head.'; END IF;
  END IF;

  -- 5. Insert Trusted Invite
  INSERT INTO public.staff_invitations (email, role, institution_id, invited_by, expires_at)
  VALUES (p_email, p_role, p_inst_id, auth.uid(), now() + interval '7 days')
  RETURNING id INTO v_invite_id;

  RETURN v_invite_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;


-- 4. HARDEN RLS FOR PROFILES UPDATE
-- Remove broad provisioner OR access.
DROP POLICY IF EXISTS profiles_update ON public.profiles;
CREATE POLICY profiles_update ON public.profiles FOR UPDATE USING (
  id = auth.uid() OR
  (
    public.current_profile_role() IN ('admin', 'head') AND
    institution_id = public.current_profile_institution()
  )
);
