-- =============================================================================
-- Neo Cash AI — Phase 25: Partial Review Locks & Bounds
-- =============================================================================

-- Fix admin_review_partial: Add FOR UPDATE lock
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

  -- Lock row for update
  SELECT * INTO v_app FROM public.partial_payment_applications WHERE id = p_app_id FOR UPDATE;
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

-- Fix head_approve_partial: Add FOR UPDATE lock and amount bounds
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

  -- Lock row for update
  SELECT * INTO v_app FROM public.partial_payment_applications WHERE id = p_app_id FOR UPDATE;
  IF NOT FOUND OR v_app.institution_id <> v_head_inst THEN RAISE EXCEPTION 'Application not found in your institution.'; END IF;
  
  IF v_app.status <> 'forwarded_head' THEN
    RAISE EXCEPTION 'Invalid state: Application must be forwarded to head first.';
  END IF;

  IF p_action = 'approve' THEN 
    IF p_approved_amount IS NULL OR p_approved_amount <= 0 THEN
      RAISE EXCEPTION 'Invalid approved amount: Must be greater than zero.';
    END IF;
    IF p_approved_amount > v_app.requested_amount THEN
      RAISE EXCEPTION 'Invalid approved amount: Cannot exceed requested amount.';
    END IF;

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
      new_deadline = CASE WHEN p_action = 'approve' THEN COALESCE(p_new_deadline, new_deadline) ELSE NULL END,
      reviewed_by_head_id = auth.uid(), updated_at = now()
  WHERE id = p_app_id;

  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (v_app.user_id, v_head_inst, auth.uid(), 'HEAD_REVIEW_PARTIAL', jsonb_build_object('action', p_action, 'notes', p_notes, 'amount', p_approved_amount));

  RETURN jsonb_build_object('success', true, 'status', v_new_status);
END;
$$;
