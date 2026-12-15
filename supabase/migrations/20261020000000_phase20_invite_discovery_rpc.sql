-- =============================================================================
-- Neo Cash AI — Phase 20: Invitation Discovery RPC & Trigger Bypass Fix
-- =============================================================================
-- Fixes:
-- 1. staff_invitations has RLS enabled but no SELECT policy, so the dashboard
--    client query returns nothing. Replace with a SECURITY DEFINER RPC.
-- 2. protect_sensitive_profile_fields uses current_setting('role') which stays
--    'authenticated' inside SECURITY DEFINER functions. Use current_user instead.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. SECURITY DEFINER RPC to check if the authenticated user has a pending
--    staff invitation. Returns a minimal safe summary — no enumeration risk.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.check_pending_staff_invitation()
RETURNS jsonb AS $$
DECLARE
  v_email TEXT;
  v_email_confirmed TIMESTAMPTZ;
  v_invite RECORD;
BEGIN
  -- Get the authenticated user's email and confirmation status
  SELECT email, email_confirmed_at
    INTO v_email, v_email_confirmed
    FROM auth.users
   WHERE id = auth.uid();

  IF v_email IS NULL THEN
    RETURN jsonb_build_object('has_invite', false);
  END IF;

  -- Find a valid pending invitation for this exact email
  SELECT id, role, institution_id, expires_at
    INTO v_invite
    FROM public.staff_invitations
   WHERE email = lower(v_email)
     AND status = 'pending'
     AND expires_at > now()
   ORDER BY created_at DESC
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('has_invite', false);
  END IF;

  -- Return a safe summary (no internal IDs exposed)
  RETURN jsonb_build_object(
    'has_invite', true,
    'role', v_invite.role,
    'institution_id', v_invite.institution_id,
    'email_confirmed', v_email_confirmed IS NOT NULL,
    'expires_at', v_invite.expires_at
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. FIX the sensitive-field trigger bypass.
--    current_setting('role') stays 'authenticated' inside SECURITY DEFINER.
--    current_user changes to the function owner (e.g. 'postgres') inside
--    SECURITY DEFINER, so we use that to detect trusted context.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.protect_sensitive_profile_fields()
RETURNS TRIGGER AS $$
BEGIN
  -- In Supabase, client requests run as role 'authenticated' or 'anon'.
  -- Inside SECURITY DEFINER functions, current_user changes to the function
  -- owner (typically 'postgres' or 'supabase_admin'), while current_setting('role')
  -- does NOT change. So current_user is the reliable indicator.
  --
  -- Only block sensitive field changes when current_user is the client role.
  IF current_user IN ('authenticated', 'anon', 'authenticator') THEN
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
  -- SECURITY DEFINER functions (accept_staff_invitation, handle_new_user)
  -- run as 'postgres', so they pass through without blocking.
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- End of Phase 20.
