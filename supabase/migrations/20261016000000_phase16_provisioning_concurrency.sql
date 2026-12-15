-- =============================================================================
-- Neo Cash AI — Phase 16: Provisioning Concurrency & Invites
-- =============================================================================

-- 1. CONCURRENCY-SAFE ROLE LIMITS
-- Replaces the Phase 8 trigger function with one that locks the institution row
-- before checking limits. This serializes concurrent staff invitations and
-- strictly guarantees exactly 2 admins / 1 head limits are enforced without races.

CREATE OR REPLACE FUNCTION public.check_institution_role_limits()
RETURNS trigger AS $$
DECLARE
  v_admin_count INT;
  v_head_count INT;
BEGIN
  IF NEW.role IN ('admin', 'head') AND NEW.institution_id IS NOT NULL THEN
    -- Lock the institution row to serialize concurrent role limit checks.
    PERFORM id FROM public.institutions WHERE id = NEW.institution_id FOR UPDATE;

    IF NEW.role = 'admin' THEN
      SELECT COUNT(*) INTO v_admin_count FROM public.profiles 
      WHERE institution_id = NEW.institution_id AND role = 'admin' AND id != NEW.id;
      IF v_admin_count >= 2 THEN
        RAISE EXCEPTION 'Institution can have a maximum of 2 admins.';
      END IF;
    END IF;
    
    IF NEW.role = 'head' THEN
      SELECT COUNT(*) INTO v_head_count FROM public.profiles 
      WHERE institution_id = NEW.institution_id AND role = 'head' AND id != NEW.id;
      IF v_head_count >= 1 THEN
        RAISE EXCEPTION 'Institution can have a maximum of 1 head.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 2. HANDLE_NEW_USER INVITE SUPPORT & ROSTER FIX
-- Updates the Phase 7 handle_new_user to:
-- a) Point to Phase 15's consolidated `student_roster` instead of the dropped table.
-- b) Respect role explicitly passed in metadata for provisioner/admin invited staff,
--    preventing them from being forced into the default 'student' role.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_roster_record RECORD;
  v_meta_role text := NEW.raw_user_meta_data->>'role';
  v_meta_inst text := NEW.raw_user_meta_data->>'institution_id';
  v_meta_name text := NEW.raw_user_meta_data->>'full_name';
BEGIN
  -- 1. Explicit Staff Invite handling
  -- If this user was invited by an admin/provisioner, their role and institution
  -- are pre-set in user metadata. They do not go through the student roster.
  IF v_meta_role IN ('admin', 'head', 'teacher', 'provisioner') THEN
    INSERT INTO public.profiles (
      id, username, email, full_name, role, institution_id, is_verified, onboarding_completed
    )
    VALUES (
      NEW.id,
      COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
      NEW.email,
      v_meta_name,
      v_meta_role,
      v_meta_inst,
      true, -- Pre-verified by virtue of being explicitly invited
      false -- Can still require them to set a password/onboard
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
  END IF;

  -- 2. Student Roster Auto-Match
  -- Checks Phase 15's consolidated student_roster table
  SELECT * INTO v_roster_record
  FROM public.student_roster
  WHERE email = NEW.email
  LIMIT 1;

  IF FOUND THEN
    -- Match found! Auto-verify and populate student profile from roster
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
    -- No match found. Create unverified pending student profile.
    -- The user must go to /verify-student to link a roster entry manually.
    INSERT INTO public.profiles (
      id, username, email, role, is_verified, onboarding_completed
    )
    VALUES (
      NEW.id, 
      COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
      NEW.email,
      COALESCE(v_meta_role, 'student'),
      false,
      false
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
