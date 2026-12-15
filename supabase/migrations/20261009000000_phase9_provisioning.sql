-- =============================================================================
-- Neo Cash AI — Phase 9: Institution Provisioning & Staff Accounts
-- =============================================================================

-- 1. INSTITUTIONS RLS
ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS institutions_select ON public.institutions;
CREATE POLICY institutions_select ON public.institutions FOR SELECT USING (true); -- Publicly visible for dropdowns

DROP POLICY IF EXISTS institutions_insert ON public.institutions;
CREATE POLICY institutions_insert ON public.institutions FOR INSERT WITH CHECK (
  public.current_profile_role() = 'provisioner'
);

DROP POLICY IF EXISTS institutions_update ON public.institutions;
CREATE POLICY institutions_update ON public.institutions FOR UPDATE USING (
  public.current_profile_role() = 'provisioner'
);

DROP POLICY IF EXISTS institutions_delete ON public.institutions;
CREATE POLICY institutions_delete ON public.institutions FOR DELETE USING (
  public.current_profile_role() = 'provisioner'
);

-- 2. ACTIVATION WORKFLOW (2 Admin / 1 Head Rule)
-- We enforce the 2 Admin and 1 Head slot *before* setting is_active = true.
-- However, we already have a trigger `enforce_role_limits` from Phase 8 that caps it.
-- We need a function to safely set an institution to active only if exactly those slots are filled.
CREATE OR REPLACE FUNCTION public.activate_institution(p_inst_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_count INT;
  v_head_count INT;
BEGIN
  IF public.current_profile_role() <> 'provisioner' THEN
    RAISE EXCEPTION 'Only provisioners can activate institutions.';
  END IF;

  SELECT COUNT(*) INTO v_admin_count FROM public.profiles WHERE institution_id = p_inst_id AND role = 'admin';
  SELECT COUNT(*) INTO v_head_count FROM public.profiles WHERE institution_id = p_inst_id AND role = 'head';

  IF v_admin_count <> 2 THEN
    RAISE EXCEPTION 'Institution must have exactly 2 Admins assigned before activation. Currently has %.', v_admin_count;
  END IF;
  
  IF v_head_count <> 1 THEN
    RAISE EXCEPTION 'Institution must have exactly 1 Head assigned before activation. Currently has %.', v_head_count;
  END IF;

  UPDATE public.institutions SET is_active = true WHERE id = p_inst_id;
END;
$$;

-- 3. PROFILES RLS UPDATE FOR PROVISIONER & STAFF MANAGEMENT
-- Admins can view profiles in their institution. Provisioners can view all.
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT USING (
  id = auth.uid() OR
  public.current_profile_role() = 'provisioner' OR
  (
    public.current_profile_role() IN ('admin', 'head', 'teacher') AND
    institution_id = public.current_profile_institution()
  )
);

-- Note: In Supabase, inserting into `profiles` is handled via auth triggers.
-- But updating profiles (reassign, disable) needs RLS.
DROP POLICY IF EXISTS profiles_update ON public.profiles;
CREATE POLICY profiles_update ON public.profiles FOR UPDATE USING (
  id = auth.uid() OR -- self update
  public.current_profile_role() = 'provisioner' OR -- provisioner full control
  (
    -- Admin can only update teachers or students in their own institution
    public.current_profile_role() = 'admin' AND
    institution_id = public.current_profile_institution() AND
    role IN ('teacher', 'student')
  )
) WITH CHECK (
  -- Cannot self-escalate role or change own institution
  (
    id = auth.uid() AND 
    role = (SELECT role FROM public.profiles WHERE id = auth.uid()) AND
    (institution_id = (SELECT institution_id FROM public.profiles WHERE id = auth.uid()) OR institution_id IS NULL)
  ) OR
  public.current_profile_role() = 'provisioner' OR
  (
    public.current_profile_role() = 'admin' AND
    institution_id = public.current_profile_institution() AND
    role IN ('teacher', 'student')
  )
);

-- 4. STAFF ACCOUNT CREATION (RPC)
-- This is NOT for the auth creation (that's via Supabase Admin API), but to log audit.
-- We ensure a single account belongs to a single institution because profiles.institution_id is a single text column.

-- End of Phase 9.
