-- Phase 39: Persist login metadata (`last_login_at`, `login_count`) and audit logs in DB

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz,
  ADD COLUMN IF NOT EXISTS login_count integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.record_user_login(p_method text DEFAULT 'password')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_institution_id text;
  v_login_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('recorded', false);
  END IF;

  UPDATE public.profiles
  SET last_login_at = now(),
      login_count = COALESCE(login_count, 0) + 1,
      updated_at = now()
  WHERE id = v_uid
  RETURNING institution_id, login_count INTO v_institution_id, v_login_count;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('recorded', false);
  END IF;

  INSERT INTO public.activity_history (user_id, institution_id, actor_user_id, action, details)
  VALUES (
    v_uid,
    v_institution_id,
    v_uid,
    'USER_LOGIN',
    jsonb_build_object('method', COALESCE(NULLIF(trim(p_method), ''), 'password'))
  );

  RETURN jsonb_build_object('recorded', true, 'login_count', v_login_count);
END;
$$;

REVOKE ALL ON FUNCTION public.record_user_login(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_user_login(text) TO authenticated;
