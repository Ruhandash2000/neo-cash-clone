-- Phase 40: guardian identity verification, direct approval, and installment deadlines.

ALTER TABLE public.document_uploads
  DROP CONSTRAINT IF EXISTS document_uploads_doc_type_check;

ALTER TABLE public.document_uploads
  ADD CONSTRAINT document_uploads_doc_type_check
    CHECK (doc_type IN ('id_card', 'application_form', 'student_identity', 'guardian_id_card')),
  ADD COLUMN IF NOT EXISTS identity_doc_kind text
    CHECK (identity_doc_kind IN ('nid', 'birth_registration'));

ALTER TABLE public.partial_payment_applications
  ADD COLUMN IF NOT EXISTS guardian_relation text
    CHECK (guardian_relation IN ('mother', 'father')),
  ADD COLUMN IF NOT EXISTS guardian_approval_mode text NOT NULL DEFAULT 'guardian_signature'
    CHECK (guardian_approval_mode IN ('guardian_signature', 'admin_exception')),
  ADD COLUMN IF NOT EXISTS student_identity_doc_id uuid REFERENCES public.document_uploads(id),
  ADD COLUMN IF NOT EXISTS guardian_id_doc_id uuid REFERENCES public.document_uploads(id),
  ADD COLUMN IF NOT EXISTS application_form_doc_id uuid REFERENCES public.document_uploads(id),
  ADD COLUMN IF NOT EXISTS guardian_relation_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS application_form_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS settlement_days smallint NOT NULL DEFAULT 14
    CHECK (settlement_days BETWEEN 14 AND 30),
  ADD COLUMN IF NOT EXISTS approval_source text
    CHECK (approval_source IN ('ai_guardian_signature', 'admin_exception', 'head_review'));

ALTER TABLE public.signature_verifications
  ADD COLUMN IF NOT EXISTS guardian_id_doc_id uuid REFERENCES public.document_uploads(id),
  ADD COLUMN IF NOT EXISTS guardian_relation text
    CHECK (guardian_relation IN ('mother', 'father')),
  ADD COLUMN IF NOT EXISTS guardian_relation_matched boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guardian_name_matched boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS application_form_valid boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS student_parent_name text,
  ADD COLUMN IF NOT EXISTS guardian_id_name text,
  ADD COLUMN IF NOT EXISTS student_name_on_application text;

-- Documents and AI results are written by the authenticated server workflow only.
-- Keep student reads and same-institution staff reads; remove legacy owner-wide write policies.
DROP POLICY IF EXISTS "student_own_docs" ON public.document_uploads;
DROP POLICY IF EXISTS "admin_view_docs" ON public.document_uploads;
DROP POLICY IF EXISTS doc_uploads_select ON public.document_uploads;
CREATE POLICY doc_uploads_select ON public.document_uploads FOR SELECT USING (
  student_id = auth.uid() OR (
    public.current_profile_role() IN ('admin', 'head') AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = document_uploads.student_id
        AND p.institution_id = public.current_profile_institution()
    )
  )
);

DROP POLICY IF EXISTS "student_own_verif" ON public.signature_verifications;
DROP POLICY IF EXISTS "admin_view_verif" ON public.signature_verifications;
DROP POLICY IF EXISTS sig_verifications_select ON public.signature_verifications;
CREATE POLICY sig_verifications_select ON public.signature_verifications FOR SELECT USING (
  student_id = auth.uid() OR (
    public.current_profile_role() IN ('admin', 'head') AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = signature_verifications.student_id
        AND p.institution_id = public.current_profile_institution()
    )
  )
);

-- Keep sensitive ID uploads private and allow institution staff to read their own tenant's files.
DROP POLICY IF EXISTS "Students upload their own documents" ON storage.objects;
DROP POLICY IF EXISTS "Owners can delete their own documents" ON storage.objects;
DROP POLICY IF EXISTS "Owners and institution staff can view documents" ON storage.objects;
CREATE POLICY "Owners and institution staff can view documents"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'partial-applications'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.can_access_institution((storage.foldername(name))[2])
    )
  );

CREATE OR REPLACE FUNCTION public.submit_partial_application_v2(
  p_app_id uuid,
  p_user_id uuid,
  p_requested_amount numeric,
  p_reason text,
  p_guardian_name text,
  p_guardian_phone text,
  p_guardian_relation text,
  p_approval_mode text,
  p_settlement_days integer,
  p_student_identity_doc_id uuid,
  p_guardian_id_doc_id uuid DEFAULT NULL,
  p_application_form_doc_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_app public.partial_payment_applications%ROWTYPE;
  v_fee public.fees%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_identity public.document_uploads%ROWTYPE;
  v_guardian public.document_uploads%ROWTYPE;
  v_form public.document_uploads%ROWTYPE;
  v_verification public.signature_verifications%ROWTYPE;
  v_auto_approve boolean := false;
  v_next_status public.partial_app_status;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;
  IF p_settlement_days IS NULL OR p_settlement_days NOT BETWEEN 14 AND 30 THEN
    RAISE EXCEPTION 'Choose a full-payment deadline between 14 and 30 days.';
  END IF;
  IF p_approval_mode NOT IN ('guardian_signature', 'admin_exception') THEN
    RAISE EXCEPTION 'Invalid guardian approval option.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 10 OR length(p_reason) > 2000 THEN
    RAISE EXCEPTION 'Please provide a reason between 10 and 2000 characters.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id AND role = 'student';
  IF NOT FOUND OR v_profile.institution_id IS NULL THEN
    RAISE EXCEPTION 'Student profile is unavailable.';
  END IF;

  SELECT * INTO v_app FROM public.partial_payment_applications
    WHERE id = p_app_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND OR v_app.status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'Application is unavailable or no longer editable.';
  END IF;

  SELECT * INTO v_fee FROM public.fees
    WHERE id = v_app.fee_id AND user_id = p_user_id AND institution_id = v_profile.institution_id
    FOR UPDATE;
  IF NOT FOUND OR v_fee.status NOT IN ('due', 'overdue') THEN
    RAISE EXCEPTION 'This fee is unavailable for a new partial-payment request.';
  END IF;
  IF p_requested_amount IS NULL OR p_requested_amount <= 0 OR p_requested_amount >= v_fee.amount THEN
    RAISE EXCEPTION 'Requested amount must be greater than zero and less than the unpaid fee.';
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
      RAISE EXCEPTION 'The parent name, signed application, and guardian signature must be verified. Correct the documents or use the Admin review option.';
    END IF;
    v_auto_approve := v_verification.similarity_score >= 90
      AND v_verification.guardian_relation_matched
      AND v_verification.guardian_name_matched
      AND v_verification.application_form_valid;
    v_next_status := CASE WHEN v_auto_approve THEN 'approved_head'::public.partial_app_status
                          ELSE 'pending_admin'::public.partial_app_status END;
  ELSE
    IF p_guardian_relation IS NOT NULL AND p_guardian_relation NOT IN ('mother', 'father') THEN
      RAISE EXCEPTION 'Invalid parent selection.';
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
      application_form_doc_id = CASE WHEN p_approval_mode = 'guardian_signature' THEN p_application_form_doc_id ELSE NULL END,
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
REVOKE EXECUTE ON FUNCTION public.submit_partial_application(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_signature_verification(uuid, uuid, uuid, numeric, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_signature_verification(uuid, uuid, uuid, numeric, text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_approve_guardian_exception(
  p_app_id uuid,
  p_settlement_days integer,
  p_notes text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_app public.partial_payment_applications%ROWTYPE;
  v_fee public.fees%ROWTYPE;
  v_admin_inst text;
BEGIN
  IF public.current_profile_role() <> 'admin' THEN RAISE EXCEPTION 'Unauthorized: Admin role required.'; END IF;
  IF p_settlement_days IS NULL OR p_settlement_days NOT BETWEEN 14 AND 30 THEN
    RAISE EXCEPTION 'Choose a full-payment deadline between 14 and 30 days.';
  END IF;
  IF length(trim(COALESCE(p_notes, ''))) < 5 OR length(p_notes) > 1000 THEN
    RAISE EXCEPTION 'Add a short Admin approval note.';
  END IF;
  v_admin_inst := public.current_profile_institution();
  SELECT * INTO v_app FROM public.partial_payment_applications
    WHERE id = p_app_id AND institution_id = v_admin_inst FOR UPDATE;
  IF NOT FOUND OR v_app.status <> 'pending_admin' OR v_app.guardian_approval_mode <> 'admin_exception' THEN
    RAISE EXCEPTION 'This application is not awaiting an Admin exception decision.';
  END IF;
  SELECT * INTO v_fee FROM public.fees
    WHERE id = v_app.fee_id AND user_id = v_app.user_id AND institution_id = v_admin_inst FOR UPDATE;
  IF NOT FOUND OR v_fee.status <> 'pending_partial' OR v_app.requested_amount <= 0 OR v_app.requested_amount >= v_fee.amount THEN
    RAISE EXCEPTION 'The fee or requested installment is no longer eligible.';
  END IF;

  UPDATE public.fees SET status = 'partial_approved', approved_partial_amt = v_app.requested_amount,
    due_date = current_date + p_settlement_days, updated_at = now()
  WHERE id = v_fee.id;
  UPDATE public.partial_payment_applications SET status = 'approved_head',
    approved_amount = requested_amount, remaining_amount = v_fee.amount - requested_amount,
    settlement_days = p_settlement_days, new_deadline = current_date + p_settlement_days,
    approval_source = 'admin_exception', admin_notes = trim(p_notes),
    reviewed_by_admin_id = auth.uid(), updated_at = now()
  WHERE id = p_app_id;
  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (v_app.user_id, v_admin_inst, auth.uid(), 'ADMIN_APPROVED_PARTIAL_EXCEPTION',
    jsonb_build_object('notes', trim(p_notes), 'settlement_days', p_settlement_days,
      'approved_amount', v_app.requested_amount));
  RETURN jsonb_build_object('success', true, 'status', 'approved_head',
    'deadline', current_date + p_settlement_days);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_approve_guardian_exception(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_guardian_exception(uuid, integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.head_approve_partial(
  p_app_id uuid,
  p_action text,
  p_approved_amount numeric,
  p_new_deadline date,
  p_notes text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_app public.partial_payment_applications%ROWTYPE;
  v_fee public.fees%ROWTYPE;
  v_head_inst text;
  v_new_status public.partial_app_status;
BEGIN
  v_head_inst := public.current_profile_institution();
  IF public.current_profile_role() <> 'head' THEN
    RAISE EXCEPTION 'Unauthorized: Only Head can do final review.';
  END IF;
  SELECT * INTO v_app FROM public.partial_payment_applications
    WHERE id = p_app_id AND institution_id = v_head_inst FOR UPDATE;
  IF NOT FOUND OR v_app.status <> 'forwarded_head' THEN
    RAISE EXCEPTION 'Application must be forwarded to Head first.';
  END IF;

  IF p_action = 'approve' THEN
    IF p_approved_amount IS NULL OR p_approved_amount <= 0 OR p_approved_amount > v_app.requested_amount THEN
      RAISE EXCEPTION 'Approved installment must be greater than zero and no more than the requested amount.';
    END IF;
    IF p_new_deadline IS NULL OR p_new_deadline < current_date + 14 OR p_new_deadline > current_date + 30 THEN
      RAISE EXCEPTION 'Full payment deadline must be between 14 and 30 days from today.';
    END IF;
    SELECT * INTO v_fee FROM public.fees
      WHERE id = v_app.fee_id AND user_id = v_app.user_id AND institution_id = v_head_inst FOR UPDATE;
    IF NOT FOUND OR v_fee.status <> 'pending_partial' THEN
      RAISE EXCEPTION 'The fee is no longer awaiting partial-payment approval.';
    END IF;
    v_new_status := 'approved_head';
    UPDATE public.fees SET status = 'partial_approved', approved_partial_amt = p_approved_amount,
      due_date = p_new_deadline, updated_at = now() WHERE id = v_fee.id;
    UPDATE public.partial_payment_applications SET status = v_new_status,
      approved_amount = p_approved_amount, remaining_amount = v_fee.amount - p_approved_amount,
      new_deadline = p_new_deadline, settlement_days = p_new_deadline - current_date,
      approval_source = 'head_review', head_notes = COALESCE(p_notes, head_notes),
      reviewed_by_head_id = auth.uid(), updated_at = now()
    WHERE id = p_app_id;
  ELSIF p_action = 'reject' THEN
    v_new_status := 'rejected_head';
    UPDATE public.partial_payment_applications SET status = v_new_status,
      head_notes = COALESCE(p_notes, head_notes), reviewed_by_head_id = auth.uid(), updated_at = now()
    WHERE id = p_app_id;
  ELSIF p_action = 'request_changes' THEN
    v_new_status := 'changes_requested';
    UPDATE public.partial_payment_applications SET status = v_new_status,
      head_notes = COALESCE(p_notes, head_notes), reviewed_by_head_id = auth.uid(), updated_at = now()
    WHERE id = p_app_id;
  ELSE
    RAISE EXCEPTION 'Invalid Head action.';
  END IF;

  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (v_app.user_id, v_head_inst, auth.uid(), 'HEAD_REVIEW_PARTIAL',
    jsonb_build_object('action', p_action, 'notes', p_notes, 'amount', p_approved_amount,
      'deadline', p_new_deadline));
  RETURN jsonb_build_object('success', true, 'status', v_new_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.trigger_partial_app_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_student_name text;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    SELECT full_name INTO v_student_name FROM public.profiles WHERE id = NEW.user_id;
    IF NEW.status = 'approved_head' THEN
      PERFORM public.create_notification(
        NEW.user_id, 'partial_approved', 'Partial Payment Approved',
        CASE NEW.approval_source
          WHEN 'ai_guardian_signature' THEN 'Your parent name and signature matched. Your partial payment was automatically approved.'
          WHEN 'admin_exception' THEN 'Your Admin exception request was approved.'
          ELSE 'Your partial-payment request was approved by the Executive Head.'
        END,
        '✓', NULL, 'partial_application', NEW.id
      );
    ELSIF NEW.status IN ('rejected_admin', 'rejected_head') THEN
      PERFORM public.create_notification(NEW.user_id, 'partial_rejected', 'Partial Payment Rejected',
        'Your application was rejected. Please check the review notes.', '✗', NULL, 'partial_application', NEW.id);
    ELSIF NEW.status = 'changes_requested' THEN
      PERFORM public.create_notification(NEW.user_id, 'partial_changes', 'Changes Requested',
        'Your application needs changes. Please review the notes.', '!', NULL, 'partial_application', NEW.id);
    ELSIF NEW.status = 'pending_admin' THEN
      PERFORM public.create_notification(NEW.user_id, 'partial_pending', 'Application Submitted',
        'Your application is under review by your institution Admin.', '…', NULL, 'partial_application', NEW.id);
      IF TG_OP = 'INSERT' OR OLD.status IN ('draft', 'changes_requested') THEN
        PERFORM public.notify_institution_staff(NEW.institution_id, 'admin', 'partial_pending',
          'New Partial Request', 'Student ' || COALESCE(v_student_name, 'Student') || ' submitted a request.',
          'partial_application', NEW.id);
      END IF;
    ELSIF NEW.status = 'forwarded_head' THEN
      PERFORM public.create_notification(NEW.user_id, 'partial_forwarded', 'Application Forwarded',
        'Your application was forwarded to the Executive Head.', '→', NULL, 'partial_application', NEW.id);
      PERFORM public.notify_institution_staff(NEW.institution_id, 'head', 'partial_forwarded',
        'Partial Request Forwarded', 'Admin forwarded an application for review.', 'partial_application', NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Students cannot manufacture verification results or mark their own applications approved.
CREATE OR REPLACE FUNCTION public.prevent_partial_verification_forgery()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' AND auth.role() = 'authenticated' AND auth.uid() = NEW.user_id AND (
    NEW.status <> 'draft' OR NEW.ai_match_score IS NOT NULL OR
    COALESCE(NEW.guardian_relation_verified, false) OR
    COALESCE(NEW.application_form_verified, false) OR NEW.approval_source IS NOT NULL OR
    NEW.approved_amount IS NOT NULL OR NEW.new_deadline IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Applications must be submitted through the secure partial-payment workflow.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND auth.role() = 'authenticated' AND auth.uid() = OLD.user_id AND (
    NEW.ai_match_score IS DISTINCT FROM OLD.ai_match_score OR
    NEW.ai_match_status IS DISTINCT FROM OLD.ai_match_status OR
    NEW.guardian_relation_verified IS DISTINCT FROM OLD.guardian_relation_verified OR
    NEW.application_form_verified IS DISTINCT FROM OLD.application_form_verified OR
    NEW.approval_source IS DISTINCT FROM OLD.approval_source OR
    NEW.guardian_approval_mode IS DISTINCT FROM OLD.guardian_approval_mode OR
    NEW.guardian_relation IS DISTINCT FROM OLD.guardian_relation OR
    NEW.student_identity_doc_id IS DISTINCT FROM OLD.student_identity_doc_id OR
    NEW.guardian_id_doc_id IS DISTINCT FROM OLD.guardian_id_doc_id OR
    NEW.application_form_doc_id IS DISTINCT FROM OLD.application_form_doc_id OR
    NEW.settlement_days IS DISTINCT FROM OLD.settlement_days OR
    NEW.status IS DISTINCT FROM OLD.status OR
    NEW.approved_amount IS DISTINCT FROM OLD.approved_amount OR
    NEW.new_deadline IS DISTINCT FROM OLD.new_deadline
  ) THEN
    RAISE EXCEPTION 'Verification and approval results can only be recorded by the review workflow.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_partial_verification_fields ON public.partial_payment_applications;
CREATE TRIGGER protect_partial_verification_fields
  BEFORE INSERT OR UPDATE ON public.partial_payment_applications
  FOR EACH ROW EXECUTE FUNCTION public.prevent_partial_verification_forgery();

-- A signature installment is the first payment only. Keep the remaining balance due on the selected date.
CREATE OR REPLACE FUNCTION public.pay_fee_from_gateway(
  p_user_id uuid,
  p_fee_id uuid,
  p_institution_id text,
  p_amount numeric,
  p_tran_id text,
  p_val_id text,
  p_card_type text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_fee public.fees%ROWTYPE;
  v_txn_id uuid;
  v_receipt text;
  v_expected numeric;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero.'; END IF;
  SELECT * INTO v_fee FROM public.fees
    WHERE id = p_fee_id AND user_id = p_user_id AND institution_id = p_institution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fee not found or unauthorized.'; END IF;
  SELECT id INTO v_txn_id FROM public.transactions
    WHERE gateway_session = p_tran_id AND type = 'fee_payment' AND status = 'completed';
  IF v_txn_id IS NOT NULL THEN RETURN v_txn_id; END IF;
  IF v_fee.status IN ('paid', 'approved') THEN RAISE EXCEPTION 'Fee is already paid.'; END IF;
  v_expected := COALESCE(v_fee.approved_partial_amt, v_fee.amount);
  IF p_amount <> v_expected THEN RAISE EXCEPTION 'Payment amount does not match the approved installment.'; END IF;

  IF v_fee.approved_partial_amt IS NOT NULL AND p_amount < v_fee.amount THEN
    UPDATE public.fees SET status = CASE WHEN due_date < current_date THEN 'overdue' ELSE 'due' END,
      amount = amount - p_amount, approved_partial_amt = NULL, updated_at = now()
    WHERE id = p_fee_id;
  ELSE
    UPDATE public.fees SET status = 'paid', paid_date = now(), approved_partial_amt = NULL, updated_at = now()
    WHERE id = p_fee_id;
  END IF;
  v_receipt := 'RC-F-' || to_char(now(), 'YYYYMMDD') || '-' || substr(md5(random()::text), 1, 6);
  INSERT INTO public.transactions (user_id, institution_id, amount, type, kind, status, title,
    fee_id, reference_id, receipt_number, payment_method, gateway_session)
  VALUES (p_user_id, p_institution_id, p_amount, 'fee_payment', 'fee', 'completed', v_fee.title,
    p_fee_id, p_val_id, v_receipt, p_card_type, p_tran_id) RETURNING id INTO v_txn_id;
  INSERT INTO public.receipts (transaction_id, user_id, receipt_number, amount_bdt, receipt_type)
  VALUES (v_txn_id, p_user_id, v_receipt, p_amount, 'fee');
  RETURN v_txn_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.pay_fee_from_wallet(p_fee_id uuid, p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_fee public.fees%ROWTYPE;
  v_wallet public.wallets%ROWTYPE;
  v_ref_id text;
  v_receipt text;
  v_txn_id uuid;
  v_expected numeric;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero.'; END IF;
  SELECT * INTO v_fee FROM public.fees WHERE id = p_fee_id AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR v_fee.status IN ('paid', 'pending_partial') THEN RAISE EXCEPTION 'Fee is not payable.'; END IF;
  v_expected := COALESCE(v_fee.approved_partial_amt, v_fee.amount);
  IF v_fee.approved_partial_amt IS NOT NULL AND p_amount <> v_expected THEN
    RAISE EXCEPTION 'Payment amount does not match the approved installment.';
  END IF;
  IF p_amount > v_fee.amount THEN RAISE EXCEPTION 'Payment amount exceeds the unpaid balance.'; END IF;
  SELECT * INTO v_wallet FROM public.wallets WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR v_wallet.available_balance < p_amount THEN RAISE EXCEPTION 'Insufficient wallet balance.'; END IF;
  UPDATE public.wallets SET available_balance = available_balance - p_amount,
    wallet_balance = wallet_balance - p_amount WHERE user_id = auth.uid();
  IF v_fee.approved_partial_amt IS NOT NULL AND p_amount < v_fee.amount THEN
    UPDATE public.fees SET amount = amount - p_amount, approved_partial_amt = NULL,
      status = CASE WHEN due_date < current_date THEN 'overdue' ELSE 'due' END, updated_at = now()
    WHERE id = p_fee_id;
  ELSIF p_amount >= v_fee.amount THEN
    UPDATE public.fees SET status = 'paid', amount = 0, approved_partial_amt = NULL,
      paid_date = now(), updated_at = now() WHERE id = p_fee_id;
  ELSE
    UPDATE public.fees SET amount = amount - p_amount, updated_at = now() WHERE id = p_fee_id;
  END IF;
  v_ref_id := 'NCW-' || upper(left(gen_random_uuid()::text, 8));
  v_receipt := 'REC-' || floor(100000 + random() * 899999)::text;
  INSERT INTO public.transactions (user_id, institution_id, title, amount, kind, status, type,
    reference_id, receipt_number, fee_id, payment_method, gateway_session, occurred_at)
  VALUES (auth.uid(), v_fee.institution_id, 'Fee Payment: ' || v_fee.title, p_amount, 'debit',
    'Success', 'fee_payment', v_ref_id, v_receipt, p_fee_id, 'wallet', NULL, now()) RETURNING id INTO v_txn_id;
  INSERT INTO public.notifications (user_id, title, body, event_type, category)
  VALUES (auth.uid(), 'Payment Successful', 'You paid ৳' || p_amount || ' for ' || v_fee.title || '. Receipt: ' || v_receipt,
    'payment_success', 'payment');
  RETURN jsonb_build_object('receipt_number', v_receipt, 'reference_id', v_ref_id, 'transaction_id', v_txn_id);
END;
$$;
GRANT EXECUTE ON FUNCTION public.pay_fee_from_wallet(uuid, numeric) TO authenticated;
