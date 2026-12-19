-- =============================================================================
-- Neo Cash AI Phase 48: Neo Campus Messenger (Real-Time Student Chat + Photos)
-- Safe & idempotent — run in Supabase SQL Editor to activate messaging & photos
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.campus_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id  text NOT NULL,
  sender_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body            text NOT NULL DEFAULT '',
  attachment_path text,
  attachment_mime text,
  read_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT campus_messages_no_self CHECK (sender_id <> recipient_id)
);

ALTER TABLE public.campus_messages
  ADD COLUMN IF NOT EXISTS attachment_path text,
  ADD COLUMN IF NOT EXISTS attachment_mime text;

ALTER TABLE public.campus_messages
  DROP CONSTRAINT IF EXISTS campus_messages_body_check;

ALTER TABLE public.campus_messages
  DROP CONSTRAINT IF EXISTS campus_messages_content_check;

ALTER TABLE public.campus_messages
  ADD CONSTRAINT campus_messages_content_check
  CHECK (
    (char_length(btrim(COALESCE(body, ''))) BETWEEN 1 AND 2000)
    OR (attachment_path IS NOT NULL AND char_length(btrim(attachment_path)) > 0)
  );

CREATE INDEX IF NOT EXISTS idx_campus_messages_pair
  ON public.campus_messages (institution_id, sender_id, recipient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_campus_messages_recipient_unread
  ON public.campus_messages (recipient_id, read_at)
  WHERE read_at IS NULL;

ALTER TABLE public.campus_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campus_messages_select_participants" ON public.campus_messages;
CREATE POLICY "campus_messages_select_participants"
  ON public.campus_messages
  FOR SELECT
  TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = recipient_id);

DROP POLICY IF EXISTS "campus_messages_insert_sender" ON public.campus_messages;
CREATE POLICY "campus_messages_insert_sender"
  ON public.campus_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND institution_id = public.current_profile_institution()
  );

DROP POLICY IF EXISTS "campus_messages_update_recipient_read" ON public.campus_messages;
CREATE POLICY "campus_messages_update_recipient_read"
  ON public.campus_messages
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = recipient_id)
  WITH CHECK (auth.uid() = recipient_id);

-- Private storage bucket for compressed campus chat images (<= 0.5 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'campus-chat-media',
  'campus-chat-media',
  false,
  600000,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.campus_messages;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END
$$;
