-- =============================================================================
-- Neo Cash AI — Phase 8: Security & Multi-tenant Foundation
-- =============================================================================

-- 1. SERVER-SIDE ROLE MODEL UPDATE
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check 
  CHECK (role IN ('provisioner', 'admin', 'head', 'teacher', 'student', 'demo_controller'));

-- 2. ADMIN/HEAD SLOTS ENFORCEMENT
-- Each active institution can have exactly 2 Admins and 1 Head slot.
CREATE OR REPLACE FUNCTION public.check_institution_role_limits()
RETURNS TRIGGER AS $$
DECLARE
  v_admin_count INT;
  v_head_count INT;
BEGIN
  IF NEW.role IN ('admin', 'head') AND NEW.institution_id IS NOT NULL THEN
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

DROP TRIGGER IF EXISTS enforce_role_limits ON public.profiles;
CREATE TRIGGER enforce_role_limits
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.check_institution_role_limits();

-- 3. FIX VIEWS SECURITY (SECURITY INVOKER)
-- We must recreate the views with security_invoker = true so they don't bypass RLS.
DROP VIEW IF EXISTS public.student_directory;
CREATE VIEW public.student_directory WITH (security_invoker = true) AS
  select
    p.id, p.full_name as name, p.student_id, p.department, p.class_year, p.section, p.semester,
    p.email as email, p.phone, p.institution_id, p.is_verified, p.onboarding_completed,
    coalesce(w.wallet_balance, 0) as wallet_balance, coalesce(w.available_balance, 0) as available_balance,
    coalesce(
      (select sum(f.amount) from public.fees f
        where f.user_id = p.id and f.status in ('due','overdue','pending_partial','partial_approved')),
      0
    ) as total_due
  from public.profiles p
  left join public.wallets w on p.id = w.user_id
  where p.role = 'student';

DROP VIEW IF EXISTS public.analytics_daily_transactions;
CREATE VIEW public.analytics_daily_transactions WITH (security_invoker = true) AS
  SELECT date_trunc('day', occurred_at) AS date, institution_id, COUNT(id) AS tx_count, SUM(amount) AS total_volume
  FROM public.transactions GROUP BY 1, 2;

DROP VIEW IF EXISTS public.analytics_fee_summary;
CREATE VIEW public.analytics_fee_summary WITH (security_invoker = true) AS
  SELECT institution_id, status, COUNT(id) AS count, SUM(amount) AS total_amount
  FROM public.fees GROUP BY 1, 2;

DROP VIEW IF EXISTS public.analytics_wallet_stats;
CREATE VIEW public.analytics_wallet_stats WITH (security_invoker = true) AS
  SELECT institution_id, SUM(wallet_balance) AS total_deposited, SUM(available_balance) AS total_available
  FROM public.wallets GROUP BY 1;

DROP VIEW IF EXISTS public.analytics_signature_stats;
CREATE VIEW public.analytics_signature_stats WITH (security_invoker = true) AS
  SELECT 'system'::text as scope, ai_verdict, COUNT(id) AS count, AVG(similarity_score) AS avg_score
  FROM public.signature_verifications GROUP BY 2;

DROP VIEW IF EXISTS public.donation_leaderboard;
CREATE VIEW public.donation_leaderboard WITH (security_invoker = true) AS
  SELECT p.full_name, p.institution_id, p.avatar_url, SUM(t.amount) AS total_donated
  FROM public.transactions t JOIN public.profiles p ON t.user_id = p.id
  WHERE t.kind = 'donation' GROUP BY p.id ORDER BY total_donated DESC LIMIT 10;

-- 4. FIX STUDENT ONBOARDING RPC
DROP FUNCTION IF EXISTS public.complete_student_onboarding(text);
CREATE OR REPLACE FUNCTION public.complete_student_onboarding(selected_institution_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_is_verified boolean;
BEGIN
  IF public.current_profile_role() <> 'student' THEN 
    RAISE EXCEPTION 'Only students can complete student onboarding'; 
  END IF;
  
  SELECT is_verified INTO v_is_verified FROM public.profiles WHERE id = auth.uid();
  
  IF v_is_verified = true THEN
     UPDATE public.profiles SET onboarding_completed = true, onboarding_completed_at = now() WHERE id = auth.uid();
  ELSE
     -- Prevent blind claiming of verified status
     UPDATE public.profiles SET 
        institution_id = selected_institution_id, 
        is_verified = false, 
        onboarding_completed = true, 
        onboarding_completed_at = now() 
     WHERE id = auth.uid();
  END IF;
END;
$$;

-- 5. FIX RPC VALIDATIONS
DROP FUNCTION IF EXISTS public.forward_partial_to_head(uuid, text);
CREATE OR REPLACE FUNCTION public.forward_partial_to_head(p_application_id uuid, p_admin_notes text default null)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_app_inst text;
  v_status text;
BEGIN
  IF public.current_profile_role() <> 'admin' THEN
    RAISE EXCEPTION 'Only admins can forward applications.';
  END IF;

  SELECT institution_id, status INTO v_app_inst, v_status FROM public.partial_payment_applications WHERE id = p_application_id;
  
  IF v_app_inst IS NULL THEN
    RAISE EXCEPTION 'Application not found.';
  END IF;
  
  IF v_app_inst <> public.current_profile_institution() THEN
    RAISE EXCEPTION 'Cannot access application from another institution.';
  END IF;

  IF v_status <> 'submitted' THEN
    RAISE EXCEPTION 'Application is not in a submittable state.';
  END IF;

  UPDATE public.partial_payment_applications
  SET status = 'forwarded_to_head', admin_notes = p_admin_notes, updated_at = now()
  WHERE id = p_application_id;
END;
$$;

DROP FUNCTION IF EXISTS public.head_approve_partial(uuid, numeric, date, text);
CREATE OR REPLACE FUNCTION public.head_approve_partial(p_application_id uuid, p_approved_amount numeric, p_new_deadline date, p_head_notes text default null)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_app RECORD;
BEGIN
  IF public.current_profile_role() <> 'head' THEN
    RAISE EXCEPTION 'Only head can approve applications.';
  END IF;

  SELECT * INTO v_app FROM public.partial_payment_applications WHERE id = p_application_id;
  
  IF v_app IS NULL THEN RAISE EXCEPTION 'Application not found.'; END IF;
  IF v_app.institution_id <> public.current_profile_institution() THEN
    RAISE EXCEPTION 'Cannot access application from another institution.';
  END IF;
  IF v_app.status <> 'forwarded_to_head' THEN
    RAISE EXCEPTION 'Application must be forwarded to head first.';
  END IF;
  IF p_approved_amount <= 0 OR p_approved_amount > v_app.original_amount THEN
    RAISE EXCEPTION 'Invalid approved amount.';
  END IF;

  UPDATE public.partial_payment_applications
  SET status = 'approved', approved_amount = p_approved_amount, new_deadline = p_new_deadline, head_notes = p_head_notes, updated_at = now()
  WHERE id = p_application_id;
END;
$$;

-- 6. DOCUMENT UPLOADS & SIGNATURE RLS
ALTER TABLE public.document_uploads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS doc_uploads_select ON public.document_uploads;
CREATE POLICY doc_uploads_select ON public.document_uploads FOR SELECT USING (
  student_id = auth.uid() OR
  (
    public.current_profile_role() IN ('admin', 'head') AND
    EXISTS (
      SELECT 1 FROM public.profiles p 
      WHERE p.id = document_uploads.student_id 
      AND p.institution_id = public.current_profile_institution()
    )
  )
);

ALTER TABLE public.signature_verifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sig_verifications_select ON public.signature_verifications;
CREATE POLICY sig_verifications_select ON public.signature_verifications FOR SELECT USING (
  student_id = auth.uid() OR
  (
    public.current_profile_role() IN ('admin', 'head') AND
    EXISTS (
      SELECT 1 FROM public.profiles p 
      WHERE p.id = signature_verifications.student_id 
      AND p.institution_id = public.current_profile_institution()
    )
  )
);
