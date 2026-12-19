-- Phase 49: Master Platform Controller Audit Trail
-- Records every privileged action taken by the Neo Cash Master Controller (role = 'provisioner').

CREATE TABLE IF NOT EXISTS public.master_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  summary text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS master_audit_logs_created_idx
  ON public.master_audit_logs (created_at DESC);

ALTER TABLE public.master_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Master can read audit logs" ON public.master_audit_logs;
CREATE POLICY "Master can read audit logs"
  ON public.master_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'provisioner'
    )
  );
