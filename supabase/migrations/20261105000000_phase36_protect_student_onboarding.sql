-- Phase 36: clients must not set or clear the onboarding completion marker.
-- The placement SECURITY DEFINER RPC runs as its trusted owner and may update it.

CREATE OR REPLACE FUNCTION public.protect_student_onboarding_marker()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon', 'authenticator')
     AND (
       OLD.onboarding_completed IS DISTINCT FROM NEW.onboarding_completed
       OR OLD.onboarding_completed_at IS DISTINCT FROM NEW.onboarding_completed_at
     ) THEN
    RAISE EXCEPTION 'Use the approved academic placement workflow to complete onboarding.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_student_onboarding_marker() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_student_onboarding_marker_fields ON public.profiles;
CREATE TRIGGER protect_student_onboarding_marker_fields
  BEFORE UPDATE OF onboarding_completed, onboarding_completed_at ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_student_onboarding_marker();
