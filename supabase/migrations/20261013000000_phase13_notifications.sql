-- =============================================================================
-- Neo Cash AI — Phase 13: Database-Driven Notification Workflow
-- =============================================================================

-- 1. EXTEND NOTIFICATION TYPES (Ensure columns exist on older remote schemas, then add constraint)
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS type         text DEFAULT 'system',
  ADD COLUMN IF NOT EXISTS icon         text DEFAULT '🔔',
  ADD COLUMN IF NOT EXISTS action_url   text,
  ADD COLUMN IF NOT EXISTS entity_type  text,
  ADD COLUMN IF NOT EXISTS entity_id    uuid,
  ADD COLUMN IF NOT EXISTS read_at      timestamptz;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'payment_success', 'payment_failed', 'fee_due', 'fee_overdue',
  'partial_approved', 'partial_rejected', 'partial_pending', 'partial_forwarded', 'partial_changes',
  'wallet_topup', 'signature_verified', 'signature_rejected',
  'admin_message', 'system', 'admission_approved', 'admission_rejected', 'admission_pending'
));

-- 2. HELPER FUNCTION: Notify Institution Staff
CREATE OR REPLACE FUNCTION public.notify_institution_staff(
  p_institution_id text,
  p_role text, -- 'admin' or 'head'
  p_type text,
  p_title text,
  p_body text,
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_staff record;
BEGIN
  FOR v_staff IN SELECT id FROM public.profiles WHERE institution_id = p_institution_id AND role = p_role LOOP
    PERFORM public.create_notification(
      v_staff.id, p_type, p_title, p_body, '🔔', NULL, p_entity_type, p_entity_id
    );
  END LOOP;
END;
$$;

-- 3. REWRITE PARTIAL APPLICATION NOTIFICATION TRIGGER
CREATE OR REPLACE FUNCTION public.trigger_partial_app_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_student_name text;
BEGIN
  -- We only trigger if the status actually changed
  IF OLD IS NULL OR NEW.status != OLD.status THEN
    
    SELECT full_name INTO v_student_name FROM public.profiles WHERE id = NEW.user_id;
    
    -- Notification to the Student
    IF NEW.status = 'approved_head' THEN
      PERFORM public.create_notification(NEW.user_id, 'partial_approved', 'Partial Payment Approved ✅', 'Your partial payment application has been approved by the Head.', '✅', NULL, 'partial_application', NEW.id);
    ELSIF NEW.status IN ('rejected_admin', 'rejected_head') THEN
      PERFORM public.create_notification(NEW.user_id, 'partial_rejected', 'Partial Payment Rejected ❌', 'Your application was rejected. Please check the notes.', '❌', NULL, 'partial_application', NEW.id);
    ELSIF NEW.status = 'changes_requested' THEN
      PERFORM public.create_notification(NEW.user_id, 'partial_changes', 'Changes Requested ⚠️', 'Your application needs changes. Please review the admin notes.', '⚠️', NULL, 'partial_application', NEW.id);
    ELSIF NEW.status = 'pending_admin' THEN
      PERFORM public.create_notification(NEW.user_id, 'partial_pending', 'Application Submitted ⏳', 'Your application is now under review by Admin.', '⏳', NULL, 'partial_application', NEW.id);
    ELSIF NEW.status = 'forwarded_head' THEN
      PERFORM public.create_notification(NEW.user_id, 'partial_forwarded', 'Application Forwarded ➡️', 'Your application has been forwarded to the Head for final approval.', '➡️', NULL, 'partial_application', NEW.id);
    END IF;

    -- Notification to Staff
    IF NEW.status = 'pending_admin' AND (OLD IS NULL OR OLD.status IN ('draft', 'changes_requested')) THEN
      -- Notify Admins
      PERFORM public.notify_institution_staff(NEW.institution_id, 'admin', 'partial_pending', 'New Partial Request 📄', 'Student ' || v_student_name || ' submitted a new request.', 'partial_application', NEW.id);
    ELSIF NEW.status = 'forwarded_head' THEN
      -- Notify Head
      PERFORM public.notify_institution_staff(NEW.institution_id, 'head', 'partial_forwarded', 'Partial Request Forwarded ➡️', 'Admin has forwarded a request for ' || v_student_name || '.', 'partial_application', NEW.id);
    END IF;

  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_partial_app_status_change ON public.partial_payment_applications;
CREATE TRIGGER on_partial_app_status_change
  AFTER INSERT OR UPDATE OF status ON public.partial_payment_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.trigger_partial_app_notification();

-- 4. ADMISSION NOTIFICATION TRIGGER
CREATE OR REPLACE FUNCTION public.trigger_admission_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD IS NULL OR NEW.admission_status != OLD.admission_status THEN
    IF NEW.admission_status = 'approved' THEN
      PERFORM public.create_notification(NEW.id, 'admission_approved', 'Admission Approved ✅', 'Welcome! You now have full access to your dashboard.', '✅', NULL, 'profile', NEW.id);
    ELSIF NEW.admission_status = 'rejected' THEN
      PERFORM public.create_notification(NEW.id, 'admission_rejected', 'Admission Rejected ❌', 'Your admission request was rejected.', '❌', NULL, 'profile', NEW.id);
    ELSIF NEW.admission_status = 'pending' THEN
      -- Notify Admins about new pending student
      PERFORM public.notify_institution_staff(NEW.institution_id, 'admin', 'admission_pending', 'New Student Pending Verification 👤', 'Student ' || COALESCE(NEW.full_name, 'Unknown') || ' is pending verification.', 'profile', NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_admission_status_change ON public.profiles;
CREATE TRIGGER on_admission_status_change
  AFTER INSERT OR UPDATE OF admission_status ON public.profiles
  FOR EACH ROW
  WHEN (NEW.role = 'student')
  EXECUTE FUNCTION public.trigger_admission_notification();

-- 5. FEE ASSIGNMENT TRIGGER
CREATE OR REPLACE FUNCTION public.trigger_fee_assignment_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.create_notification(NEW.user_id, 'fee_due', 'New Fee Assigned 💳', 'You have been assigned a new fee: ' || NEW.title, '💳', NULL, 'fee', NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_fee_inserted ON public.fees;
CREATE TRIGGER on_fee_inserted
  AFTER INSERT ON public.fees
  FOR EACH ROW
  EXECUTE FUNCTION public.trigger_fee_assignment_notification();
