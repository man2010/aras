ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS deleted_for_sender boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_for_receiver boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_for_everyone_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS messages_visible_conversation_idx
  ON public.messages (match_id, created_at)
  WHERE deleted_for_everyone_at IS NULL;

CREATE TABLE IF NOT EXISTS public.admin_deleted_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL,
  match_id uuid,
  sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  receiver_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  sender_name text,
  receiver_name text,
  original_content text NOT NULL,
  sent_at timestamptz NOT NULL,
  deleted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deletion_scope text NOT NULL CHECK (deletion_scope IN ('me', 'everyone')),
  deleted_at timestamptz NOT NULL DEFAULT now()
);

-- The archive is deliberately writable only by the trusted RPC owner.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_deleted_messages TO postgres;

CREATE INDEX IF NOT EXISTS admin_deleted_messages_deleted_at_idx
  ON public.admin_deleted_messages (deleted_at DESC);

ALTER TABLE public.admin_deleted_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_deleted_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_deleted_messages TO authenticated;
DROP POLICY IF EXISTS "Admins can view deleted message archive" ON public.admin_deleted_messages;
CREATE POLICY "Admins can view deleted message archive"
  ON public.admin_deleted_messages FOR SELECT TO authenticated USING (public.is_admin());

-- Members can only read messages they have not hidden. The row remains stored
-- for the other participant and for the admin archive.
DROP POLICY IF EXISTS "Members can view own messages" ON public.messages;
CREATE POLICY "Members can view own messages"
ON public.messages FOR SELECT TO authenticated
USING (
  auth.uid() IN (sender_id, receiver_id)
  AND (
    (deleted_for_everyone_at IS NOT NULL AND content = 'Message supprimé')
    OR (
      deleted_for_everyone_at IS NULL
      AND NOT (auth.uid() = sender_id AND deleted_for_sender)
      AND NOT (auth.uid() = receiver_id AND deleted_for_receiver)
    )
  )
  AND NOT public.is_admin_user(sender_id)
  AND NOT public.is_admin_user(receiver_id)
  AND EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_id AND sender_id IN (m.user_1_id, m.user_2_id) AND receiver_id IN (m.user_1_id, m.user_2_id))
  AND NOT EXISTS (
    SELECT 1 FROM public.blocks b
    WHERE (b.blocker_id = sender_id AND b.blocked_id = receiver_id)
       OR (b.blocker_id = receiver_id AND b.blocked_id = sender_id)
  )
);

-- Restrictive policies are ANDed with every permissive SELECT policy, so a
-- stale permissive policy cannot reveal a message hidden only for this member.
DROP POLICY IF EXISTS "Enforce member message deletion visibility" ON public.messages;
CREATE POLICY "Enforce member message deletion visibility"
  ON public.messages AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      (deleted_for_everyone_at IS NOT NULL AND content = 'Message supprimé')
      OR (
        deleted_for_everyone_at IS NULL
        AND NOT (auth.uid() = sender_id AND deleted_for_sender)
        AND NOT (auth.uid() = receiver_id AND deleted_for_receiver)
      )
    )
  );

-- The client still marks messages as read directly, but all other updates and
-- every hard delete go through the permission-checked RPC below.
REVOKE UPDATE ON public.messages FROM authenticated;
GRANT UPDATE (is_read) ON public.messages TO authenticated;
REVOKE DELETE ON public.messages FROM authenticated;
DROP POLICY IF EXISTS "Admins can delete messages" ON public.messages;

CREATE OR REPLACE FUNCTION public.delete_conversation_message(p_message_id uuid, p_scope text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  actor_id uuid := auth.uid();
  target public.messages%ROWTYPE;
  scope_value text := lower(trim(COALESCE(p_scope, '')));
  sender_label text;
  receiver_label text;
BEGIN
  IF actor_id IS NULL OR public.is_admin_user(actor_id) THEN
    RAISE EXCEPTION 'Session membre requise.' USING ERRCODE = '42501';
  END IF;
  IF scope_value NOT IN ('me', 'everyone') THEN
    RAISE EXCEPTION 'Portée de suppression invalide.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO target
  FROM public.messages
  WHERE id = p_message_id
    AND actor_id IN (sender_id, receiver_id)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF target.deleted_for_everyone_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already_deleted', true);
  END IF;

  -- Only the sender may retract a message for both participants. The receiver
  -- may hide it locally with the 'me' scope.
  IF scope_value = 'everyone' AND actor_id <> target.sender_id THEN
    RAISE EXCEPTION 'Seul l’expéditeur peut supprimer ce message pour tout le monde.' USING ERRCODE = '42501';
  END IF;

  SELECT full_name INTO sender_label FROM public.profiles WHERE id = target.sender_id;
  SELECT full_name INTO receiver_label FROM public.profiles WHERE id = target.receiver_id;

  IF scope_value = 'me' THEN
    IF actor_id = target.sender_id THEN
      IF target.deleted_for_sender THEN RETURN jsonb_build_object('ok', true, 'already_deleted', true); END IF;
      UPDATE public.messages SET deleted_for_sender = true WHERE id = target.id;
    ELSE
      IF target.deleted_for_receiver THEN RETURN jsonb_build_object('ok', true, 'already_deleted', true); END IF;
      UPDATE public.messages SET deleted_for_receiver = true WHERE id = target.id;
    END IF;
  ELSE
    UPDATE public.messages
    SET content = 'Message supprimé', deleted_for_everyone_at = now(), deleted_by = actor_id
    WHERE id = target.id;
  END IF;

  INSERT INTO public.admin_deleted_messages (
    message_id, match_id, sender_id, receiver_id, sender_name, receiver_name,
    original_content, sent_at, deleted_by, deletion_scope
  ) VALUES (
    target.id, target.match_id, target.sender_id, target.receiver_id,
    sender_label, receiver_label, target.content, target.created_at, actor_id, scope_value
  );

  RETURN jsonb_build_object('ok', true, 'already_deleted', false);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_conversation_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_conversation_message(uuid, text) TO authenticated;
ALTER FUNCTION public.delete_conversation_message(uuid, text) OWNER TO postgres;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'matches'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.matches;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'admin_deleted_messages'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_deleted_messages;
  END IF;
END $$;
