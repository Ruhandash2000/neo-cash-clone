-- =============================================================================
-- Neo Cash AI Phase 47:
--   1. Profile NID AI Extraction (father_name, mother_name, nid_verified_name)
--   2. AI-Rewritten Formal Partial Payment Application
--   3. Lower auto-approval signature threshold from >= 90% to >= 80%
--   4. Persist supporting document in admin_exception ("Other Guardian") mode
-- =============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS father_name text,
  ADD COLUMN IF NOT EXISTS mother_name text,
  ADD COLUMN IF NOT EXISTS nid_verified_name text,
  ADD COLUMN IF NOT EXISTS nid_verified_at timestamptz;

ALTER TABLE public.partial_payment_applications
  ADD COLUMN IF NOT EXISTS ai_rewritten_application text;

DROP FUNCTION IF EXISTS public.submit_partial_application_v2(
  uuid, uuid, numeric, text, text, text, text, text, integer, uuid, uuid, uuid
);

CREATE OR REPLACE FUNCTION public.submit_partial_application_v2(
  p_app_id                  uuid,
  p_user_id                 uuid,
  p_requested_amount        numeric,
  p_reason                  text,
  p_guardian_name           text,
  p_guardian_phone          text,
  p_guardian_relation       text,
  p_approval_mode           text,
  p_settlement_days         integer,
  p_student_identity_doc_id uuid,
  p_guardian_id_doc_id      uuid,
  p_application_form_doc_id uuid
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_app          public.partial_payment_applications%ROWTYPE;
  v_fee          public.fees%ROWTYPE;
  v_profile      public.profiles%ROWTYPE;
  v_identity     public.document_uploads%ROWTYPE;
  v_guardian     public.document_uploads%ROWTYPE;
  v_form         public.document_uploads%ROWTYPE;
  v_verification public.signature_verifications%ROWTYPE;
  v_auto_approve boolean := false;
  v_next_status  public.partial_app_status := 'pending_admin';
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND OR v_profile.role <> 'student' THEN
    RAISE EXCEPTION 'Student profile not found.';
  END IF;

  IF p_approval_mode NOT IN ('guardian_signature', 'admin_exception') THEN
    RAISE EXCEPTION 'Choose a valid guardian approval option.';
  END IF;

  IF p_settlement_days IS NULL OR p_settlement_days NOT BETWEEN 14 AND 30 THEN
    RAISE EXCEPTION 'Choose a full-payment deadline between 14 and 30 days.';
  END IF;

  IF length(trim(COALESCE(p_reason, ''))) < 10 OR length(p_reason) > 2000 THEN
    RAISE EXCEPTION 'Explain why you need partial payment (10 to 2000 characters).';
  END IF;

  SELECT * INTO v_app FROM public.partial_payment_applications
    WHERE id = p_app_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND OR v_app.status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'Application draft is unavailable.';
  END IF;

  SELECT * INTO v_fee FROM public.fees
    WHERE id = v_app.fee_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND OR v_fee.status IN ('paid', 'pending_partial') THEN
    RAISE EXCEPTION 'This fee is not eligible for partial payment.';
  END IF;

  IF p_requested_amount IS NULL OR p_requested_amount <= 0 OR p_requested_amount >= v_fee.amount THEN
    RAISE EXCEPTION 'Requested partial amount must be greater than zero and less than the full fee.';
  END IF;

  SELECT * INTO v_identity FROM public.document_uploads
    WHERE id = p_student_identity_doc_id AND student_id = p_user_id
      AND partial_app_id IS NULL AND doc_type = 'student_identity'
      AND identity_doc_kind IN ('nid', 'birth_registration');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Upload your National ID or birth registration in your profile first.';
  END IF;

  IF p_approval_mode = 'guardian_signature' THEN
    IF p_guardian_relation NOT IN ('mother', 'father') OR length(trim(COALESCE(p_guardian_name, ''))) < 2 THEN
      RAISE EXCEPTION 'Choose the parent and enter the guardian name.';
    END IF;
    SELECT * INTO v_guardian FROM public.document_uploads
      WHERE id = p_guardian_id_doc_id AND student_id = p_user_id
        AND partial_app_id = p_app_id AND doc_type = 'guardian_id_card';
    SELECT * INTO v_form FROM public.document_uploads
      WHERE id = p_application_form_doc_id AND student_id = p_user_id
        AND partial_app_id = p_app_id AND doc_type = 'application_form';
    IF v_guardian.id IS NULL OR v_form.id IS NULL THEN
      RAISE EXCEPTION 'Guardian ID and signed application form are required.';
    END IF;

    SELECT * INTO v_verification FROM public.signature_verifications
      WHERE partial_app_id = p_app_id AND student_id = p_user_id
        AND guardian_relation = p_guardian_relation
        AND guardian_id_doc_id = p_guardian_id_doc_id
        AND application_doc_id = p_application_form_doc_id
      ORDER BY verified_at DESC LIMIT 1;
    IF NOT FOUND OR NOT v_verification.guardian_relation_matched OR NOT v_verification.guardian_name_matched OR
       NOT v_verification.application_form_valid OR
       COALESCE(v_verification.similarity_score, 0) < 50 THEN
      RAISE EXCEPTION 'The parent name, signed application, and guardian signature must be verified. Correct the documents or use the Other Guardian Admin review option.';
    END IF;

    -- Phase 47: Auto-approve when neural vision signature match >= 80%
    v_auto_approve := v_verification.similarity_score >= 80
      AND v_verification.guardian_relation_matched
      AND v_verification.guardian_name_matched
      AND v_verification.application_form_valid;
    v_next_status := CASE WHEN v_auto_approve THEN 'approved_head'::public.partial_app_status
                          ELSE 'pending_admin'::public.partial_app_status END;
  ELSE
    IF p_guardian_relation IS NOT NULL AND p_guardian_relation NOT IN ('mother', 'father') THEN
      RAISE EXCEPTION 'Invalid parent selection.';
    END IF;
    -- Allow Other Guardian supporting document to be persisted for Admin review
    IF p_application_form_doc_id IS NOT NULL THEN
      SELECT * INTO v_form FROM public.document_uploads
        WHERE id = p_application_form_doc_id AND student_id = p_user_id
          AND partial_app_id = p_app_id;
    END IF;
    v_next_status := 'pending_admin';
  END IF;

  UPDATE public.partial_payment_applications
  SET requested_amount = p_requested_amount,
      original_amount = v_fee.amount,
      remaining_amount = v_fee.amount - p_requested_amount,
      reason = trim(p_reason),
      hardship_statement = trim(p_reason),
      guardian_name = NULLIF(trim(COALESCE(p_guardian_name, '')), ''),
      guardian_phone = NULLIF(trim(COALESCE(p_guardian_phone, '')), ''),
      guardian_relation = CASE WHEN p_approval_mode = 'guardian_signature' THEN p_guardian_relation ELSE NULL END,
      guardian_approval_mode = p_approval_mode,
      student_identity_doc_id = p_student_identity_doc_id,
      guardian_id_doc_id = CASE WHEN p_approval_mode = 'guardian_signature' THEN p_guardian_id_doc_id ELSE NULL END,
      application_form_doc_id = COALESCE(
        CASE WHEN p_approval_mode = 'guardian_signature' THEN p_application_form_doc_id ELSE v_form.id END,
        application_form_doc_id
      ),
      guardian_relation_verified = CASE WHEN p_approval_mode = 'guardian_signature' THEN true ELSE false END,
      application_form_verified = CASE WHEN p_approval_mode = 'guardian_signature' THEN v_verification.application_form_valid ELSE false END,
      settlement_days = p_settlement_days,
      ai_match_score = CASE WHEN p_approval_mode = 'guardian_signature' THEN v_verification.similarity_score ELSE NULL END,
      approval_source = CASE WHEN v_auto_approve THEN 'ai_guardian_signature' ELSE NULL END,
      approved_amount = CASE WHEN v_auto_approve THEN p_requested_amount ELSE NULL END,
      new_deadline = CASE WHEN v_auto_approve THEN current_date + p_settlement_days ELSE NULL END,
      status = v_next_status,
      submitted_at = now(), updated_at = now()
  WHERE id = p_app_id;

  IF v_auto_approve THEN
    UPDATE public.fees SET status = 'partial_approved', approved_partial_amt = p_requested_amount,
      due_date = current_date + p_settlement_days, updated_at = now()
    WHERE id = v_fee.id;
  ELSE
    UPDATE public.fees SET status = 'pending_partial', updated_at = now()
    WHERE id = v_fee.id;
  END IF;

  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (p_user_id, v_profile.institution_id, p_user_id, 'PARTIAL_APPLICATION_SUBMITTED',
    jsonb_build_object('mode', p_approval_mode, 'score', CASE WHEN p_approval_mode = 'guardian_signature' THEN v_verification.similarity_score ELSE NULL END,
      'auto_approved', v_auto_approve, 'settlement_days', p_settlement_days));

  RETURN jsonb_build_object('success', true, 'status', v_next_status,
    'auto_approved', v_auto_approve, 'deadline', CASE WHEN v_auto_approve THEN current_date + p_settlement_days ELSE NULL END);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_partial_application_v2(uuid, uuid, numeric, text, text, text, text, text, integer, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_partial_application_v2(uuid, uuid, numeric, text, text, text, text, text, integer, uuid, uuid, uuid) TO service_role;
