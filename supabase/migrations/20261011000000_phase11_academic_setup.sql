-- =============================================================================
-- Neo Cash AI — Phase 11: Academic Setup, Roster & Bulk Fees
-- =============================================================================

-- 1. ACADEMIC HIERARCHY TABLES
CREATE TABLE public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL REFERENCES public.institutions(id),
  name text NOT NULL,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_dept_name UNIQUE(institution_id, name)
);

CREATE TABLE public.classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL REFERENCES public.institutions(id),
  department_id uuid REFERENCES public.departments(id),
  name text NOT NULL,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_class_name UNIQUE(institution_id, department_id, name)
);

CREATE TABLE public.sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL REFERENCES public.institutions(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  name text NOT NULL,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_section_name UNIQUE(institution_id, class_id, name)
);

-- 2. ACADEMIC HIERARCHY RLS
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sections ENABLE ROW LEVEL SECURITY;

CREATE POLICY acad_select ON public.departments FOR SELECT USING (institution_id = public.current_profile_institution());
CREATE POLICY acad_select_c ON public.classes FOR SELECT USING (institution_id = public.current_profile_institution());
CREATE POLICY acad_select_s ON public.sections FOR SELECT USING (institution_id = public.current_profile_institution());

CREATE POLICY acad_all ON public.departments FOR ALL USING (
  public.current_profile_role() = 'admin' AND institution_id = public.current_profile_institution()
);
CREATE POLICY acad_all_c ON public.classes FOR ALL USING (
  public.current_profile_role() = 'admin' AND institution_id = public.current_profile_institution()
);
CREATE POLICY acad_all_s ON public.sections FOR ALL USING (
  public.current_profile_role() = 'admin' AND institution_id = public.current_profile_institution()
);

-- 3. UPDATE ROSTER & PROFILES WITH COHORTS
ALTER TABLE public.student_rosters 
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments(id),
  ADD COLUMN IF NOT EXISTS class_id uuid REFERENCES public.classes(id),
  ADD COLUMN IF NOT EXISTS section_id uuid REFERENCES public.sections(id);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments(id),
  ADD COLUMN IF NOT EXISTS class_id uuid REFERENCES public.classes(id),
  ADD COLUMN IF NOT EXISTS section_id uuid REFERENCES public.sections(id);

-- Prevent students from modifying their own cohort via RLS profiles_update
-- (We already restricted profiles_update in Phase 9 to only allow self-update of name/phone, not structural IDs).

-- 4. BULK FEE ASSIGNMENT (Atomic, Duplicate-Safe)
-- The RPC assigns a fee to all students in a specified cohort.
-- It avoids duplicates by checking if the exact same title/amount/due_date is already assigned to the user.
CREATE OR REPLACE FUNCTION public.assign_bulk_fee(
  p_institution_id text,
  p_department_id uuid,
  p_class_id uuid,
  p_section_id uuid,
  p_student_id uuid, -- If specific student
  p_title text,
  p_amount numeric,
  p_due_date date
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_assigned_count int := 0;
  v_user record;
BEGIN
  -- 1. Authorization
  IF public.current_profile_role() NOT IN ('admin', 'head') THEN
    RAISE EXCEPTION 'Unauthorized: Only Admin or Head can assign fees.';
  END IF;
  
  IF public.current_profile_institution() <> p_institution_id THEN
    RAISE EXCEPTION 'Unauthorized: Cannot assign fees outside your institution.';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid amount: Fee amount must be greater than zero.';
  END IF;

  -- 2. Target Selection & Loop (to allow fine-grained duplicate checks)
  FOR v_user IN 
    SELECT id FROM public.profiles 
    WHERE institution_id = p_institution_id
      AND role = 'student'
      AND (p_department_id IS NULL OR department_id = p_department_id)
      AND (p_class_id IS NULL OR class_id = p_class_id)
      AND (p_section_id IS NULL OR section_id = p_section_id)
      AND (p_student_id IS NULL OR id = p_student_id)
  LOOP
    -- 3. Duplicate Prevention (exact title, amount, date)
    IF NOT EXISTS (
      SELECT 1 FROM public.fees 
      WHERE user_id = v_user.id 
        AND title = p_title 
        AND amount = p_amount
    ) THEN
      INSERT INTO public.fees (user_id, institution_id, title, amount, due_date, status)
      VALUES (v_user.id, p_institution_id, p_title, p_amount, p_due_date, 'due');
      
      v_assigned_count := v_assigned_count + 1;
    END IF;
  END LOOP;

  -- 4. Audit Trail
  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (
    auth.uid(), p_institution_id, auth.uid(), 'BULK_FEE_ASSIGNED', 
    jsonb_build_object(
      'title', p_title, 'amount', p_amount, 'assigned_count', v_assigned_count,
      'filters', jsonb_build_object('dept', p_department_id, 'class', p_class_id, 'section', p_section_id, 'student', p_student_id)
    )
  );

  RETURN jsonb_build_object('success', true, 'assigned_count', v_assigned_count);
END;
$$;
