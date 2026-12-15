-- =============================================================================
-- Neo Cash AI — Phase 17: Secure Invitations & Privilege Escalation Fix
-- =============================================================================

-- 1. SECURE INVITATIONS TABLE
-- Replaces trusting user-editable `raw_user_meta_data` for role assignment.
CREATE TABLE IF NOT EXISTS public.staff_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  institution_id TEXT NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'head', 'teacher', 'provisioner')),
  invited_by UUID REFERENCES auth.users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure only one pending invite per email to prevent duplicate abuse
CREATE UNIQUE INDEX staff_invitations_email_pending_idx ON public.staff_invitations (email) WHERE status = 'pending';

ALTER TABLE public.staff_invitations ENABLE ROW LEVEL SECURITY;

-- 2. SERVER-SIDE INVITATION RPC
-- Atomically reserves the slot and creates the trusted invite record.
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


-- 3. REMOVE METADATA PRIVILEGE ESCALATION
-- Modify handle_new_user to NEVER trust raw_user_meta_data.role.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_roster_record RECORD;
  v_invite RECORD;
BEGIN
  -- 1. Check for a Trusted Server Invitation first
  SELECT * INTO v_invite FROM public.staff_invitations
  WHERE email = NEW.email AND status = 'pending' AND expires_at > now()
  ORDER BY created_at DESC LIMIT 1;

  IF FOUND THEN
    -- Consume the invitation
    UPDATE public.staff_invitations SET status = 'accepted', updated_at = now() WHERE id = v_invite.id;

    INSERT INTO public.profiles (
      id, username, email, full_name, role, institution_id, is_verified, onboarding_completed
    )
    VALUES (
      NEW.id,
      COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
      NEW.email,
      COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
      v_invite.role,
      v_invite.institution_id,
      true, -- Invites are pre-verified
      false
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
  END IF;

  -- 2. Fallback to Student Roster Match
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
    -- 3. Absolute Fallback: Unverified Student
    -- NEVER allow a user to claim an admin role via metadata if no invite exists.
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


-- 4. UPDATE ROLE LIMIT TRIGGER
-- Profile inserts must also respect pending invitations to avoid overfilling
CREATE OR REPLACE FUNCTION public.check_institution_role_limits()
RETURNS trigger AS $$
DECLARE
  v_admin_count INT;
  v_head_count INT;
BEGIN
  IF NEW.role IN ('admin', 'head') AND NEW.institution_id IS NOT NULL THEN
    PERFORM id FROM public.institutions WHERE id = NEW.institution_id FOR UPDATE;

    IF NEW.role = 'admin' THEN
      SELECT COUNT(*) INTO v_admin_count FROM (
        SELECT id FROM public.profiles WHERE institution_id = NEW.institution_id AND role = 'admin' AND id != NEW.id
        UNION ALL
        SELECT id FROM public.staff_invitations WHERE institution_id = NEW.institution_id AND role = 'admin' AND status = 'pending'
      ) AS t;
      IF v_admin_count >= 2 THEN
        RAISE EXCEPTION 'Institution can have a maximum of 2 admins.';
      END IF;
    END IF;
    
    IF NEW.role = 'head' THEN
      SELECT COUNT(*) INTO v_head_count FROM (
        SELECT id FROM public.profiles WHERE institution_id = NEW.institution_id AND role = 'head' AND id != NEW.id
        UNION ALL
        SELECT id FROM public.staff_invitations WHERE institution_id = NEW.institution_id AND role = 'head' AND status = 'pending'
      ) AS t;
      IF v_head_count >= 1 THEN
        RAISE EXCEPTION 'Institution can have a maximum of 1 head.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 5. AUDIT & SCOPE PLATFORM PRIVILEGES
-- Limit provisioners so they cannot see students/teachers or fee data.
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT USING (
  id = auth.uid() OR
  (public.current_profile_role() = 'provisioner' AND role IN ('admin', 'head', 'provisioner')) OR
  (
    public.current_profile_role() IN ('admin', 'head', 'teacher') AND
    institution_id = public.current_profile_institution()
  )
);
