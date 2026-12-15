-- =============================================================================
-- Neo Cash AI — Phase 19: Invitation Lifecycle Hardening & RLS Final
-- =============================================================================
-- Addresses: email_confirmed_at check, expired slot release, legacy policy
-- removal, column-level profile mutation restriction via trigger.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. HARDEN `accept_staff_invitation` — require email_confirmed_at,
--    reject already-bound staff, lock the invite row for atomicity.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.accept_staff_invitation()
RETURNS boolean AS $$
DECLARE
  v_invite RECORD;
  v_auth_user RECORD;
  v_current_role TEXT;
BEGIN
  -- 1. Fetch the caller's Auth record (includes email + email_confirmed_at)
  SELECT id, email, email_confirmed_at
    INTO v_auth_user
    FROM auth.users
   WHERE id = auth.uid();

  IF v_auth_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.';
  END IF;

  IF v_auth_user.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Email must be confirmed before accepting an invitation.';
  END IF;

  -- 2. Check the user is not already bound to a staff role
  SELECT role INTO v_current_role FROM public.profiles WHERE id = auth.uid();
  IF v_current_role IS NOT NULL AND v_current_role NOT IN ('student') THEN
    RAISE EXCEPTION 'User is already bound to a staff role (%).', v_current_role;
  END IF;

  -- 3. Find and lock the pending invitation for exactly this email
  SELECT * INTO v_invite
    FROM public.staff_invitations
   WHERE email = lower(v_auth_user.email)
     AND status = 'pending'
     AND expires_at > now()
   ORDER BY created_at DESC
   LIMIT 1
     FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No valid pending invitation found for this email.';
  END IF;

  -- 4. Consume the invitation atomically
  UPDATE public.staff_invitations
     SET status = 'accepted', updated_at = now()
   WHERE id = v_invite.id;

  -- 5. Upgrade the profile role and institution
  UPDATE public.profiles
     SET role = v_invite.role,
         institution_id = v_invite.institution_id,
         is_verified = true
   WHERE id = auth.uid();

  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Expire stale invitations before counting slots.
--    Updated `create_staff_invitation` sweeps expired rows first.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.create_staff_invitation(
  p_email TEXT,
  p_role TEXT,
  p_inst_id TEXT
) RETURNS UUID AS $$
DECLARE
  v_admin_count INT;
  v_head_count  INT;
  v_invite_id   UUID;
  v_existing_id UUID;
  v_caller_role TEXT;
  v_caller_inst TEXT;
BEGIN
  -- Strict role check — never allow provisioner replication
  IF p_role NOT IN ('admin', 'head', 'teacher') THEN
    RAISE EXCEPTION 'Invalid role. Only admin, head, or teacher can be invited.';
  END IF;

  -- Verify Caller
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

  -- Lock institution row to serialize concurrent slot checks
  PERFORM id FROM public.institutions WHERE id = p_inst_id FOR UPDATE;

  -- *** Sweep expired invitations before counting ***
  UPDATE public.staff_invitations
     SET status = 'expired', updated_at = now()
   WHERE institution_id = p_inst_id
     AND status = 'pending'
     AND expires_at <= now();

  -- Check for existing pending invite (idempotency)
  SELECT id INTO v_existing_id
    FROM public.staff_invitations
   WHERE email = p_email AND status = 'pending';

  IF FOUND THEN
    UPDATE public.staff_invitations
       SET expires_at = now() + interval '7 days', updated_at = now()
     WHERE id = v_existing_id AND role = p_role AND institution_id = p_inst_id
    RETURNING id INTO v_invite_id;

    IF v_invite_id IS NULL THEN
      RAISE EXCEPTION 'A pending invitation for this email already exists with a different role or institution.';
    END IF;
    RETURN v_invite_id;
  END IF;

  -- Strict Slot Limits (Existing *accepted* Profiles + *active pending* Invites only)
  IF p_role = 'admin' THEN
    SELECT COUNT(*) INTO v_admin_count FROM (
      SELECT id FROM public.profiles WHERE institution_id = p_inst_id AND role = 'admin'
      UNION ALL
      SELECT id FROM public.staff_invitations WHERE institution_id = p_inst_id AND role = 'admin' AND status = 'pending'
    ) AS combined;
    IF v_admin_count >= 2 THEN RAISE EXCEPTION 'Institution already has maximum 2 admins.'; END IF;
  END IF;

  IF p_role = 'head' THEN
    SELECT COUNT(*) INTO v_head_count FROM (
      SELECT id FROM public.profiles WHERE institution_id = p_inst_id AND role = 'head'
      UNION ALL
      SELECT id FROM public.staff_invitations WHERE institution_id = p_inst_id AND role = 'head' AND status = 'pending'
    ) AS combined;
    IF v_head_count >= 1 THEN RAISE EXCEPTION 'Institution already has maximum 1 head.'; END IF;
  END IF;

  -- Insert Trusted Invite
  INSERT INTO public.staff_invitations (email, role, institution_id, invited_by, expires_at)
  VALUES (p_email, p_role, p_inst_id, auth.uid(), now() + interval '7 days')
  RETURNING id INTO v_invite_id;

  RETURN v_invite_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;


-- ─────────────────────────────────────────────────────────────────────────────
-- 3. DROP ALL LEGACY PROFILE UPDATE POLICIES and create a strict one.
--    Permissive RLS policies combine with OR, so we must remove all broad ones.
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
DROP POLICY IF EXISTS profiles_update ON public.profiles;

GRANT UPDATE ON public.profiles TO authenticated;

-- Strict self-update: allowed, but WITH CHECK prevents changing sensitive fields.
-- Admin/head: can update profiles in their own institution only.
CREATE POLICY profiles_update ON public.profiles FOR UPDATE
  USING (
    id = auth.uid() OR
    (
      public.current_profile_role() IN ('admin', 'head') AND
      institution_id = public.current_profile_institution()
    )
  )
  WITH CHECK (
    -- Self-update: role and institution_id must not change
    (
      id = auth.uid() AND
      role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid()) AND
      COALESCE(institution_id, '') = COALESCE((SELECT p.institution_id FROM public.profiles p WHERE p.id = auth.uid()), '')
    )
    OR
    -- Admin/head: can update within their institution, but not escalate roles
    (
      public.current_profile_role() IN ('admin', 'head') AND
      institution_id = public.current_profile_institution() AND
      role IN ('student', 'teacher')
    )
  );


-- ─────────────────────────────────────────────────────────────────────────────
-- 4. TRIGGER: Block client-side mutation of sensitive profile columns.
--    Even if RLS USING passes, this trigger rejects direct changes to
--    role, institution_id, student_id, is_verified, admission_status.
--    Only SECURITY DEFINER functions (accept_staff_invitation, handle_new_user)
--    can mutate these.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.protect_sensitive_profile_fields()
RETURNS TRIGGER AS $$
BEGIN
  -- Allow SECURITY DEFINER context (our trusted RPCs set search_path = public)
  -- We detect trusted context by checking if the caller is the owner of the function.
  -- For regular client calls, the role is 'authenticated' or 'anon'.
  -- SECURITY DEFINER functions run as the function owner (typically 'postgres').
  IF current_setting('role', true) = 'authenticated' OR current_setting('role', true) = 'anon' THEN
    -- Block changes to sensitive fields for regular authenticated users
    IF OLD.role IS DISTINCT FROM NEW.role THEN
      RAISE EXCEPTION 'Cannot modify role directly. Use the invitation acceptance flow.';
    END IF;
    IF OLD.institution_id IS DISTINCT FROM NEW.institution_id THEN
      RAISE EXCEPTION 'Cannot modify institution_id directly.';
    END IF;
    IF OLD.is_verified IS DISTINCT FROM NEW.is_verified THEN
      RAISE EXCEPTION 'Cannot modify is_verified directly.';
    END IF;
    IF OLD.student_id IS DISTINCT FROM NEW.student_id THEN
      RAISE EXCEPTION 'Cannot modify student_id directly.';
    END IF;
    IF OLD.admission_status IS DISTINCT FROM NEW.admission_status THEN
      RAISE EXCEPTION 'Cannot modify admission_status directly.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Drop if exists to be idempotent, then create
DROP TRIGGER IF EXISTS protect_profile_sensitive_fields ON public.profiles;
CREATE TRIGGER protect_profile_sensitive_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_sensitive_profile_fields();


-- ─────────────────────────────────────────────────────────────────────────────
-- 5. UPDATE `activate_institution` to require *accepted profiles*, not just
--    pending invitations. Since handle_new_user no longer auto-provisions
--    staff roles, only explicitly accepted invitations create admin/head profiles.
--    The existing check already counts from profiles, which is now correct.
-- ─────────────────────────────────────────────────────────────────────────────
-- No change needed: activate_institution already counts profiles (not invitations).
-- With Phase 18's handle_new_user no longer auto-provisioning staff,
-- profiles.role = 'admin'/'head' only exists after accept_staff_invitation succeeds.

-- End of Phase 19.
