-- Phase 38: Cohort fee/announcement backfill for late-joining students,
-- escalating fee reminder schedule (first half milestone -> every 2 days -> daily),
-- and overdue red alerts for institution admins.

-- 1. Standing cohort fee declarations table so newly placed/approved students
--    automatically inherit active fees for their section/category.
CREATE TABLE IF NOT EXISTS public.cohort_fee_declarations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  title text NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  due_date date NOT NULL,
  category text NOT NULL DEFAULT 'Tuition',
  description text,
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  class_id uuid REFERENCES public.classes(id) ON DELETE SET NULL,
  section_id uuid REFERENCES public.sections(id) ON DELETE SET NULL,
  session_year text,
  semester text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cohort_fee_declarations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_read_cohort_fee_declarations" ON public.cohort_fee_declarations;
CREATE POLICY "staff_read_cohort_fee_declarations" ON public.cohort_fee_declarations
  FOR SELECT USING (
    institution_id = public.current_profile_institution()
    AND public.current_profile_role() IN ('admin', 'head')
  );

CREATE INDEX IF NOT EXISTS cohort_fee_declarations_scope_idx
  ON public.cohort_fee_declarations (institution_id, is_active, due_date);

-- Track reminder state on fees and idempotent daily reminder logs
ALTER TABLE public.fees
  ADD COLUMN IF NOT EXISTS last_reminded_at date,
  ADD COLUMN IF NOT EXISTS reminder_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.fee_reminder_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fee_id uuid NOT NULL REFERENCES public.fees(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_role text NOT NULL CHECK (recipient_role IN ('student', 'admin')),
  reminder_date date NOT NULL DEFAULT CURRENT_DATE,
  stage text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fee_id, recipient_user_id, recipient_role, reminder_date)
);

ALTER TABLE public.fee_reminder_logs ENABLE ROW LEVEL SECURITY;

-- 2. Helper to enqueue an email safely (only when email is non-empty)
CREATE OR REPLACE FUNCTION public.enqueue_email_notification(
  p_to_email text,
  p_to_name text,
  p_subject text,
  p_template text,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NULLIF(trim(p_to_email), '') IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.email_queue (to_email, to_name, subject, template, payload, status)
  VALUES (trim(p_to_email), NULLIF(trim(p_to_name), ''), p_subject, p_template, COALESCE(p_payload, '{}'::jsonb), 'pending')
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- 3. Update assign_cohort_fee to record the declaration in cohort_fee_declarations,
--    assign fees to current matching students, and queue initial Gmail reminders.
CREATE OR REPLACE FUNCTION public.assign_cohort_fee(
  p_institution_id text,
  p_title text,
  p_amount numeric,
  p_due_date date,
  p_category text DEFAULT 'Tuition',
  p_description text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_class_id uuid DEFAULT NULL,
  p_section_id uuid DEFAULT NULL,
  p_session_year text DEFAULT NULL,
  p_semester text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile record;
  v_assigned_count integer := 0;
  v_class_department uuid;
  v_lock_key bigint;
  v_declaration_id uuid;
  v_clean_title text := trim(p_title);
  v_clean_category text := COALESCE(NULLIF(trim(p_category), ''), 'Tuition');
  v_clean_session text := NULLIF(trim(p_session_year), '');
  v_clean_semester text := NULLIF(trim(p_semester), '');
BEGIN
  IF auth.uid() IS NULL OR public.current_profile_role() NOT IN ('admin', 'head') THEN
    RAISE EXCEPTION 'Only institution admins or heads can assign fees.';
  END IF;
  IF p_institution_id IS DISTINCT FROM public.current_profile_institution() THEN
    RAISE EXCEPTION 'Cannot assign fees outside your institution.';
  END IF;
  IF NULLIF(v_clean_title, '') IS NULL OR length(v_clean_title) > 160 THEN
    RAISE EXCEPTION 'Fee title must contain 1 to 160 characters.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Fee amount must be greater than zero.';
  END IF;
  IF p_due_date IS NULL THEN
    RAISE EXCEPTION 'Fee due date is required.';
  END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments
    WHERE id = p_department_id AND institution_id = p_institution_id AND NOT is_archived
  ) THEN
    RAISE EXCEPTION 'Selected department is not available in your institution.';
  END IF;
  IF p_class_id IS NOT NULL THEN
    SELECT department_id INTO v_class_department
    FROM public.classes
    WHERE id = p_class_id AND institution_id = p_institution_id AND NOT is_archived;
    IF NOT FOUND OR v_class_department IS DISTINCT FROM p_department_id THEN
      RAISE EXCEPTION 'Selected class does not belong to the selected department.';
    END IF;
  END IF;
  IF p_section_id IS NOT NULL AND (
    p_class_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.sections
      WHERE id = p_section_id AND institution_id = p_institution_id
        AND class_id = p_class_id AND NOT is_archived
    )
  ) THEN
    RAISE EXCEPTION 'Selected section does not belong to the selected class.';
  END IF;

  -- Record standing fee declaration so late-joining students in this cohort inherit it.
  INSERT INTO public.cohort_fee_declarations (
    institution_id, created_by, title, amount, due_date, category, description,
    department_id, class_id, section_id, session_year, semester
  ) VALUES (
    p_institution_id, auth.uid(), v_clean_title, p_amount, p_due_date, v_clean_category,
    NULLIF(trim(p_description), ''), p_department_id, p_class_id, p_section_id,
    v_clean_session, v_clean_semester
  )
  RETURNING id INTO v_declaration_id;

  FOR v_profile IN
    SELECT id, email, full_name
    FROM public.profiles
    WHERE institution_id = p_institution_id
      AND role = 'student'
      AND admission_status = 'approved'
      AND (p_department_id IS NULL OR department_id = p_department_id)
      AND (p_class_id IS NULL OR class_id = p_class_id)
      AND (p_section_id IS NULL OR section_id = p_section_id)
      AND (v_clean_session IS NULL OR session_year = v_clean_session)
      AND (v_clean_semester IS NULL OR semester = v_clean_semester)
    ORDER BY id
  LOOP
    v_lock_key := hashtextextended(
      v_profile.id::text || '|' || v_clean_title || '|' || p_amount::text || '|' || p_due_date::text,
      0
    );
    PERFORM pg_advisory_xact_lock(v_lock_key);

    IF NOT EXISTS (
      SELECT 1 FROM public.fees
      WHERE user_id = v_profile.id
        AND title = v_clean_title
        AND amount = p_amount
        AND due_date = p_due_date
    ) THEN
      INSERT INTO public.fees (
        user_id, institution_id, title, amount, original_amount, due_date,
        issued_date, status, category, description
      ) VALUES (
        v_profile.id, p_institution_id, v_clean_title, p_amount, p_amount, p_due_date,
        CURRENT_DATE, 'due', v_clean_category, NULLIF(trim(p_description), '')
      );

      PERFORM public.enqueue_email_notification(
        v_profile.email,
        v_profile.full_name,
        'New Fee Assigned: ' || v_clean_title,
        'fee_assigned',
        jsonb_build_object(
          'title', v_clean_title,
          'amount', p_amount,
          'due_date', p_due_date,
          'category', v_clean_category
        )
      );

      v_assigned_count := v_assigned_count + 1;
    END IF;
  END LOOP;

  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (
    auth.uid(), p_institution_id, auth.uid(), 'COHORT_FEE_ASSIGNED',
    jsonb_build_object(
      'declaration_id', v_declaration_id,
      'title', v_clean_title, 'amount', p_amount, 'due_date', p_due_date,
      'assigned_count', v_assigned_count,
      'department_id', p_department_id, 'class_id', p_class_id,
      'section_id', p_section_id, 'session_year', v_clean_session, 'semester', v_clean_semester
    )
  );

  RETURN jsonb_build_object('declaration_id', v_declaration_id, 'assigned_count', v_assigned_count);
END;
$$;

-- 4. Backfill active cohort fees and announcements when a student joins or is placed in a cohort
CREATE OR REPLACE FUNCTION public.backfill_student_cohort_items(p_student_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.profiles%ROWTYPE;
  v_decl public.cohort_fee_declarations%ROWTYPE;
  v_ann public.institution_announcements%ROWTYPE;
  v_lock_key bigint;
BEGIN
  SELECT * INTO v_student
  FROM public.profiles
  WHERE id = p_student_id;

  IF NOT FOUND
     OR v_student.role <> 'student'
     OR v_student.admission_status <> 'approved'
     OR v_student.institution_id IS NULL THEN
    RETURN;
  END IF;

  -- A. Backfill active cohort fee declarations matching this student's scope
  FOR v_decl IN
    SELECT *
    FROM public.cohort_fee_declarations d
    WHERE d.institution_id = v_student.institution_id
      AND d.is_active = true
      AND d.due_date >= CURRENT_DATE - INTERVAL '30 days'
      AND (d.department_id IS NULL OR d.department_id = v_student.department_id)
      AND (d.class_id IS NULL OR d.class_id = v_student.class_id)
      AND (d.section_id IS NULL OR d.section_id = v_student.section_id)
      AND (d.session_year IS NULL OR d.session_year = v_student.session_year)
      AND (d.semester IS NULL OR d.semester = v_student.semester)
    ORDER BY d.created_at ASC
  LOOP
    v_lock_key := hashtextextended(
      v_student.id::text || '|' || v_decl.title || '|' || v_decl.amount::text || '|' || v_decl.due_date::text,
      0
    );
    PERFORM pg_advisory_xact_lock(v_lock_key);

    IF NOT EXISTS (
      SELECT 1 FROM public.fees f
      WHERE f.user_id = v_student.id
        AND f.title = v_decl.title
        AND f.amount = v_decl.amount
        AND f.due_date = v_decl.due_date
    ) THEN
      INSERT INTO public.fees (
        user_id, institution_id, title, amount, original_amount, due_date,
        issued_date, status, category, description
      ) VALUES (
        v_student.id, v_student.institution_id, v_decl.title, v_decl.amount, v_decl.amount,
        v_decl.due_date, CURRENT_DATE, 'due', v_decl.category, v_decl.description
      );

      PERFORM public.enqueue_email_notification(
        v_student.email,
        v_student.full_name,
        'New Fee Assigned: ' || v_decl.title,
        'fee_assigned',
        jsonb_build_object(
          'title', v_decl.title,
          'amount', v_decl.amount,
          'due_date', v_decl.due_date,
          'category', v_decl.category
        )
      );
    END IF;
  END LOOP;

  -- B. Backfill active announcements/alerts from the last 60 days matching this student's scope
  FOR v_ann IN
    SELECT *
    FROM public.institution_announcements a
    WHERE a.institution_id = v_student.institution_id
      AND a.created_at >= now() - INTERVAL '60 days'
      AND (a.department_id IS NULL OR a.department_id = v_student.department_id)
      AND (a.class_id IS NULL OR a.class_id = v_student.class_id)
      AND (a.section_id IS NULL OR a.section_id = v_student.section_id)
      AND (a.session_year IS NULL OR a.session_year = v_student.session_year)
      AND (a.semester IS NULL OR a.semester = v_student.semester)
    ORDER BY a.created_at ASC
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.user_id = v_student.id
        AND n.entity_type = 'announcement'
        AND n.entity_id = v_ann.id
    ) THEN
      PERFORM public.create_notification(
        v_student.id,
        'admin_message',
        v_ann.title,
        v_ann.body,
        '🔔',
        NULL,
        'announcement',
        v_ann.id
      );

      PERFORM public.enqueue_email_notification(
        v_student.email,
        v_student.full_name,
        'Notice: ' || v_ann.title,
        'cohort_announcement',
        jsonb_build_object('title', v_ann.title, 'body', v_ann.body)
      );
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_profiles_cohort_backfill()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'student' AND NEW.admission_status = 'approved' AND NEW.institution_id IS NOT NULL THEN
    PERFORM public.backfill_student_cohort_items(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_student_cohort_backfill ON public.profiles;
CREATE TRIGGER on_student_cohort_backfill
  AFTER INSERT OR UPDATE OF admission_status, department_id, class_id, section_id, session_year, semester
  ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_profiles_cohort_backfill();

-- 5. Escalating fee reminder scheduler + Admin Red Alert for overdue unpaid fees
--    Example 14-day window:
--    - Halfway milestone (day 7): first reminder
--    - Mid phase (days 8..11): every 2 days
--    - Final stretch (last 3 days, days 11..14): every 1 day
--    - Overdue (days_left < 0): daily student red alert + red alert to institution admin(s)
CREATE OR REPLACE FUNCTION public.process_fee_reminder_schedule()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fee record;
  v_admin record;
  v_total_days integer;
  v_days_elapsed integer;
  v_days_left integer;
  v_days_since_last integer;
  v_should_remind boolean;
  v_stage text;
  v_student_title text;
  v_student_body text;
  v_student_alerts integer := 0;
  v_admin_alerts integer := 0;
BEGIN
  FOR v_fee IN
    SELECT
      f.id,
      f.user_id,
      f.institution_id,
      f.title,
      f.amount,
      f.due_date,
      COALESCE(f.issued_date, f.created_at::date, CURRENT_DATE) AS start_date,
      f.last_reminded_at,
      p.email AS student_email,
      COALESCE(NULLIF(trim(p.full_name), ''), p.username, 'Student') AS student_name,
      p.student_id AS student_reg_no
    FROM public.fees f
    JOIN public.profiles p ON p.id = f.user_id
    WHERE f.status IN ('due', 'partial')
      AND p.role = 'student'
      AND p.admission_status = 'approved'
  LOOP
    v_total_days := GREATEST(1, v_fee.due_date - v_fee.start_date);
    v_days_elapsed := CURRENT_DATE - v_fee.start_date;
    v_days_left := v_fee.due_date - CURRENT_DATE;
    v_days_since_last := COALESCE(CURRENT_DATE - v_fee.last_reminded_at, 999);
    v_should_remind := false;
    v_stage := NULL;

    IF v_days_left < 0 THEN
      -- Overdue: daily escalation + admin red alert
      IF v_days_since_last >= 1 THEN
        v_should_remind := true;
        v_stage := 'overdue';
      END IF;
    ELSIF v_days_left <= 3 THEN
      -- Final 3 days: daily reminder
      IF v_days_since_last >= 1 THEN
        v_should_remind := true;
        v_stage := 'final_daily';
      END IF;
    ELSIF v_days_elapsed >= GREATEST(1, FLOOR(v_total_days * 0.5)::integer) THEN
      -- Halfway milestone reached: first reminder at midpoint, then every 2 days
      IF v_fee.last_reminded_at IS NULL OR v_days_since_last >= 2 THEN
        v_should_remind := true;
        v_stage := CASE WHEN v_fee.last_reminded_at IS NULL THEN 'midpoint' ELSE 'every_2_days' END;
      END IF;
    END IF;

    IF v_should_remind THEN
      IF v_stage = 'overdue' THEN
        v_student_title := 'Overdue Fee Alert: ' || v_fee.title;
        v_student_body := '৳' || v_fee.amount::text || ' for "' || v_fee.title || '" is overdue by ' || ABS(v_days_left)::text || ' day(s). Please pay immediately to avoid administrative escalation.';
      ELSIF v_stage = 'final_daily' THEN
        v_student_title := 'Urgent Due Reminder: ' || v_fee.title;
        v_student_body := 'Only ' || v_days_left::text || ' day(s) left to pay ৳' || v_fee.amount::text || ' for "' || v_fee.title || '" (due ' || v_fee.due_date::text || ').';
      ELSE
        v_student_title := 'Fee Payment Reminder: ' || v_fee.title;
        v_student_body := 'Reminder: ৳' || v_fee.amount::text || ' for "' || v_fee.title || '" is due on ' || v_fee.due_date::text || ' (' || v_days_left::text || ' days left).';
      END IF;

      -- Idempotent student notification + email per day
      IF NOT EXISTS (
        SELECT 1 FROM public.fee_reminder_logs l
        WHERE l.fee_id = v_fee.id
          AND l.recipient_user_id = v_fee.user_id
          AND l.recipient_role = 'student'
          AND l.reminder_date = CURRENT_DATE
      ) THEN
        INSERT INTO public.fee_reminder_logs (fee_id, recipient_user_id, recipient_role, reminder_date, stage)
        VALUES (v_fee.id, v_fee.user_id, 'student', CURRENT_DATE, v_stage);

        PERFORM public.create_notification(
          v_fee.user_id,
          CASE WHEN v_stage IN ('overdue', 'final_daily') THEN 'fee_overdue_red_alert' ELSE 'fee_reminder' END,
          v_student_title,
          v_student_body,
          CASE WHEN v_stage = 'overdue' THEN '🚨' ELSE '⏰' END,
          '/dashboard',
          'fee',
          v_fee.id
        );

        PERFORM public.enqueue_email_notification(
          v_fee.student_email,
          v_fee.student_name,
          v_student_title,
          'fee_reminder',
          jsonb_build_object(
            'fee_id', v_fee.id,
            'title', v_fee.title,
            'amount', v_fee.amount,
            'due_date', v_fee.due_date,
            'stage', v_stage,
            'days_left', v_days_left,
            'message', v_student_body
          )
        );

        UPDATE public.fees
        SET last_reminded_at = CURRENT_DATE,
            reminder_count = reminder_count + 1
        WHERE id = v_fee.id;

        v_student_alerts := v_student_alerts + 1;
      END IF;

      -- Escalate overdue unpaid fees to institution admins with a Red Alert
      IF v_stage = 'overdue' AND v_fee.institution_id IS NOT NULL THEN
        FOR v_admin IN
          SELECT id, email, full_name
          FROM public.profiles
          WHERE institution_id = v_fee.institution_id
            AND role IN ('admin', 'head')
        LOOP
          IF NOT EXISTS (
            SELECT 1 FROM public.fee_reminder_logs l
            WHERE l.fee_id = v_fee.id
              AND l.recipient_user_id = v_admin.id
              AND l.recipient_role = 'admin'
              AND l.reminder_date = CURRENT_DATE
          ) THEN
            INSERT INTO public.fee_reminder_logs (fee_id, recipient_user_id, recipient_role, reminder_date, stage)
            VALUES (v_fee.id, v_admin.id, 'admin', CURRENT_DATE, 'overdue');

            PERFORM public.create_notification(
              v_admin.id,
              'overdue_red_alert',
              'Unpaid Overdue Fee: ' || v_fee.student_name,
              v_fee.student_name || COALESCE(' (ID: ' || NULLIF(v_fee.student_reg_no, '') || ')', '') ||
              ' has not paid ৳' || v_fee.amount::text || ' for "' || v_fee.title ||
              '" (overdue by ' || ABS(v_days_left)::text || ' day(s)).',
              '🚨',
              '/dashboard',
              'fee',
              v_fee.id
            );

            PERFORM public.enqueue_email_notification(
              v_admin.email,
              v_admin.full_name,
              'Red Alert: Unpaid Overdue Fee — ' || v_fee.student_name,
              'admin_overdue_alert',
              jsonb_build_object(
                'student_name', v_fee.student_name,
                'student_id', v_fee.student_reg_no,
                'title', v_fee.title,
                'amount', v_fee.amount,
                'due_date', v_fee.due_date,
                'days_overdue', ABS(v_days_left)
              )
            );

            v_admin_alerts := v_admin_alerts + 1;
          END IF;
        END LOOP;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'student_alerts', v_student_alerts,
    'admin_alerts', v_admin_alerts,
    'ran_on', CURRENT_DATE
  );
END;
$$;

REVOKE ALL ON FUNCTION public.backfill_student_cohort_items(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enqueue_email_notification(text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.process_fee_reminder_schedule() FROM PUBLIC, anon, authenticated;
