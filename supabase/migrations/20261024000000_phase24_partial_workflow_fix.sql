-- =============================================================================
-- Neo Cash AI — Phase 24: Partial Workflow Fixes & Security
-- =============================================================================

-- 1. Re-create the correct Phase 12 head_approve_partial with 5 arguments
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

-- 2. Drop the old legacy signatures to prevent PostgREST ambiguity
DROP FUNCTION IF EXISTS public.head_approve_partial(uuid, numeric, date, text);
DROP FUNCTION IF EXISTS public.forward_partial_to_head(uuid, text);

-- 3. Revoke public/anon access and grant strictly to authenticated for partial workflow
REVOKE EXECUTE ON FUNCTION public.create_partial_application_draft(uuid, numeric, text, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.submit_partial_application(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_review_partial(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.head_approve_partial(uuid, text, numeric, date, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_partial_application_draft(uuid, numeric, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_partial_application(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_partial(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.head_approve_partial(uuid, text, numeric, date, text) TO authenticated;
