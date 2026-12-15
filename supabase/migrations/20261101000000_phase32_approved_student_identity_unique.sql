-- Phase 32: Keep a student ID unique among approved students while allowing pending applications for manual review.
-- Phase 31 introduced a broader unique index; this forward migration narrows it to the identity state that must be unique.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE role = 'student' AND admission_status = 'approved'
      AND institution_id IS NOT NULL AND student_id IS NOT NULL
    GROUP BY institution_id, student_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enforce approved student ID uniqueness until existing duplicate profiles are reviewed.';
  END IF;
END;
$$;

DROP INDEX IF EXISTS public.profiles_institution_student_id_uidx;

CREATE UNIQUE INDEX profiles_institution_student_id_uidx
  ON public.profiles (institution_id, student_id)
  WHERE role = 'student' AND admission_status = 'approved'
    AND institution_id IS NOT NULL AND student_id IS NOT NULL;
