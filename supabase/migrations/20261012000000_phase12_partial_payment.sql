-- =============================================================================
-- Neo Cash AI — Phase 12: Partial Payment Workflow & State Machine
-- =============================================================================

-- 1. STATE ENUM
CREATE TYPE public.partial_app_status AS ENUM (
  'draft', 'pending_admin', 'forwarded_head', 'approved_head', 'rejected_admin', 'rejected_head', 'changes_requested'
);

-- We need to migrate the existing text column to ENUM
DROP TRIGGER IF EXISTS on_partial_app_status_change ON public.partial_payment_applications;
ALTER TABLE public.partial_payment_applications ALTER COLUMN status DROP DEFAULT;
ALTER TABLE public.partial_payment_applications 
  ALTER COLUMN status TYPE public.partial_app_status USING status::public.partial_app_status;
ALTER TABLE public.partial_payment_applications ALTER COLUMN status SET DEFAULT 'draft'::public.partial_app_status;
CREATE TRIGGER on_partial_app_status_change
  AFTER UPDATE OF status ON public.partial_payment_applications
  FOR EACH ROW EXECUTE FUNCTION public.trigger_partial_app_notification();

-- 2. CREATE DRAFT RPC
-- Called by student before uploading files so we have a real UUID.
CREATE OR REPLACE FUNCTION public.create_partial_application_draft(
  p_fee_id uuid,
  p_requested_amount numeric,
  p_reason text,
  p_hardship_statement text,
  p_guardian_name text,
  p_guardian_phone text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_fee record;
  v_app_id uuid;
  v_institution_id text;
BEGIN
  SELECT * INTO v_fee FROM public.fees WHERE id = p_fee_id AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Fee not found or unauthorized.'; END IF;
  IF v_fee.status = 'paid' THEN RAISE EXCEPTION 'Fee is already paid.'; END IF;
  IF p_requested_amount <= 0 OR p_requested_amount >= v_fee.amount THEN 
    RAISE EXCEPTION 'Requested amount must be between 0 and the original fee amount.'; 
  END IF;

  v_institution_id := public.current_profile_institution();

  INSERT INTO public.partial_payment_applications (
    user_id, institution_id, fee_id, status, requested_amount, original_amount,
    reason, hardship_statement, guardian_name, guardian_phone
  ) VALUES (
    auth.uid(), v_institution_id, p_fee_id, 'draft', p_requested_amount, v_fee.amount,
    p_reason, p_hardship_statement, p_guardian_name, p_guardian_phone
  ) RETURNING id INTO v_app_id;

  RETURN jsonb_build_object('success', true, 'application_id', v_app_id);
END;
$$;

-- 3. SUBMIT APPLICATION RPC
CREATE OR REPLACE FUNCTION public.submit_partial_application(
  p_app_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_app record;
BEGIN
  SELECT * INTO v_app FROM public.partial_payment_applications WHERE id = p_app_id AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found or unauthorized.'; END IF;
  
  IF v_app.status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'Invalid state transition: Can only submit from draft or changes_requested.';
  END IF;

  -- AI score MUST be populated before submission, but we'll let the application be submitted 
  -- even if it failed, as manual review path must be kept open per user requirements.

  UPDATE public.partial_payment_applications 
  SET status = 'pending_admin', submitted_at = now(), updated_at = now()
  WHERE id = p_app_id;

  RETURN jsonb_build_object('success', true, 'status', 'pending_admin');
END;
$$;

-- 4. ADMIN REVIEW RPC
CREATE OR REPLACE FUNCTION public.admin_review_partial(
  p_app_id uuid,
  p_action text, -- 'forward', 'reject', 'request_changes'
  p_notes text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_app record;
  v_admin_inst text;
  v_new_status public.partial_app_status;
BEGIN
  v_admin_inst := public.current_profile_institution();
  IF public.current_profile_role() NOT IN ('admin', 'head') THEN RAISE EXCEPTION 'Unauthorized.'; END IF;

  SELECT * INTO v_app FROM public.partial_payment_applications WHERE id = p_app_id;
  IF NOT FOUND OR v_app.institution_id <> v_admin_inst THEN RAISE EXCEPTION 'Application not found in your institution.'; END IF;
  
  IF v_app.status <> 'pending_admin' THEN
    RAISE EXCEPTION 'Invalid state: Application is not pending admin review.';
  END IF;

  IF p_action = 'forward' THEN v_new_status := 'forwarded_head';
  ELSIF p_action = 'reject' THEN v_new_status := 'rejected_admin';
  ELSIF p_action = 'request_changes' THEN v_new_status := 'changes_requested';
  ELSE RAISE EXCEPTION 'Invalid admin action.'; END IF;

  UPDATE public.partial_payment_applications 
  SET status = v_new_status, admin_notes = COALESCE(p_notes, admin_notes), reviewed_by_admin_id = auth.uid(), updated_at = now()
  WHERE id = p_app_id;

  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (v_app.user_id, v_admin_inst, auth.uid(), 'ADMIN_REVIEW_PARTIAL', jsonb_build_object('action', p_action, 'notes', p_notes));

  RETURN jsonb_build_object('success', true, 'status', v_new_status);
END;
$$;

-- 5. HEAD REVIEW RPC (Final Approval)
CREATE OR REPLACE FUNCTION public.head_approve_partial(
  p_app_id uuid,
  p_action text, -- 'approve', 'reject', 'request_changes'
  p_approved_amount numeric,
  p_new_deadline date,
  p_notes text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_app record;
  v_head_inst text;
  v_new_status public.partial_app_status;
BEGIN
  v_head_inst := public.current_profile_institution();
  IF public.current_profile_role() <> 'head' THEN RAISE EXCEPTION 'Unauthorized: Only Head can do final review.'; END IF;

  SELECT * INTO v_app FROM public.partial_payment_applications WHERE id = p_app_id;
  IF NOT FOUND OR v_app.institution_id <> v_head_inst THEN RAISE EXCEPTION 'Application not found in your institution.'; END IF;
  
  IF v_app.status <> 'forwarded_head' THEN
    RAISE EXCEPTION 'Invalid state: Application must be forwarded to head first.';
  END IF;

  IF p_action = 'approve' THEN 
    v_new_status := 'approved_head';
    -- Transactional Updates
    UPDATE public.fees SET 
      status = 'partial_approved', 
      approved_partial_amt = p_approved_amount,
      due_date = COALESCE(p_new_deadline, due_date),
      updated_at = now()
    WHERE id = v_app.fee_id;
  ELSIF p_action = 'reject' THEN 
    v_new_status := 'rejected_head';
  ELSIF p_action = 'request_changes' THEN 
    v_new_status := 'changes_requested';
  ELSE RAISE EXCEPTION 'Invalid head action.'; END IF;

  UPDATE public.partial_payment_applications 
  SET status = v_new_status, head_notes = COALESCE(p_notes, head_notes), 
      approved_amount = CASE WHEN p_action = 'approve' THEN p_approved_amount ELSE NULL END,
      new_deadline = CASE WHEN p_action = 'approve' THEN p_new_deadline ELSE NULL END,
      reviewed_by_head_id = auth.uid(), updated_at = now()
  WHERE id = p_app_id;

  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (v_app.user_id, v_head_inst, auth.uid(), 'HEAD_REVIEW_PARTIAL', jsonb_build_object('action', p_action, 'notes', p_notes, 'amount', p_approved_amount));

  RETURN jsonb_build_object('success', true, 'status', v_new_status);
END;
$$;
