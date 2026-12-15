-- =============================================================================
-- Neo Cash AI — Phase 7: Institution Rosters & Auth Onboarding
-- =============================================================================

-- 1. INSTITUTION ROSTERS TABLE
CREATE TABLE IF NOT EXISTS public.institution_rosters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id TEXT NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  department TEXT,
  class_year TEXT,
  section TEXT,
  cgpa NUMERIC(3,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(institution_id, email),
  UNIQUE(institution_id, student_id)
);

-- RLS: Only admins of the institution or service role can view/edit rosters.
ALTER TABLE public.institution_rosters ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.institution_rosters TO service_role;
GRANT SELECT ON public.institution_rosters TO authenticated;

CREATE POLICY "Rosters are visible to admins of the institution"
  ON public.institution_rosters FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role = 'admin'
        AND profiles.institution_id = institution_rosters.institution_id
    )
  );

-- 2. UPDATE HANDLE_NEW_USER TRIGGER FOR AUTO-MATCHING
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_roster_record RECORD;
BEGIN
  -- Check if user's email exists in any institution roster
  SELECT * INTO v_roster_record
  FROM public.institution_rosters
  WHERE email = NEW.email
  LIMIT 1;

  IF FOUND THEN
    -- Match found! Auto-verify and populate student profile from roster
    INSERT INTO public.profiles (
      id, username, email, full_name, role, institution_id, is_verified, 
      student_id, department, class_year, section, cgpa, onboarding_completed, onboarding_completed_at
    )
    VALUES (
      NEW.id, 
      COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
      NEW.email,
      v_roster_record.full_name,
      'student',
      v_roster_record.institution_id,
      true,
      v_roster_record.student_id,
      v_roster_record.department,
      v_roster_record.class_year,
      v_roster_record.section,
      v_roster_record.cgpa,
      true,
      now()
    )
    ON CONFLICT (id) DO NOTHING;
  ELSE
    -- No match found. Create unverified pending profile
    INSERT INTO public.profiles (
      id, username, email, role, is_verified, onboarding_completed
    )
    VALUES (
      NEW.id, 
      COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
      NEW.email,
      'student',
      false,
      false
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 3. VERIFICATION REQUESTS TABLE (for manual onboarding)
CREATE TABLE IF NOT EXISTS public.verification_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  institution_id TEXT NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id_number TEXT NOT NULL,
  nid_front_url TEXT,
  nid_back_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'changes_requested')),
  admin_feedback TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.verification_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.verification_requests TO authenticated;
GRANT ALL ON public.verification_requests TO service_role;

-- Students can see their own requests
CREATE POLICY "Students can view own verification requests"
  ON public.verification_requests FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Students can insert their own requests if unverified
CREATE POLICY "Students can insert own verification requests"
  ON public.verification_requests FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- Admins can view and update requests for their institution
CREATE POLICY "Admins view verification requests"
  ON public.verification_requests FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role = 'admin'
        AND profiles.institution_id = verification_requests.institution_id
    )
  );

CREATE POLICY "Admins update verification requests"
  ON public.verification_requests FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role = 'admin'
        AND profiles.institution_id = verification_requests.institution_id
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role = 'admin'
        AND profiles.institution_id = verification_requests.institution_id
    )
  );

-- Insert Demo Roster for testing the auto-match workflow
INSERT INTO public.institution_rosters (institution_id, student_id, email, full_name, department, class_year, cgpa)
VALUES
  ('dhaka-city-college', 'DCC-CSE-24-1024', 'robert.dash.dev@gmail.com', 'Robert Dash', 'Computer Science', '2024', 3.85),
  ('buet', 'BUET-EEE-21-001', 'demo.student@buet.ac.bd', 'Demo Student', 'Electrical Engineering', '2021', 3.90)
ON CONFLICT DO NOTHING;
