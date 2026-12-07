-- Repair message deletion for projects where the first deletion migration was
-- already recorded. The trusted function owner bypasses member RLS so it can
-- archive the original content and set the per-member visibility flags.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_deleted_messages TO postgres;

-- Older installs may still have a permissive SELECT policy that exposes
-- locally hidden messages. A restrictive policy enforces the per-member flags
-- even when another legacy policy also grants SELECT.
UPDATE public.messages
SET content = 'Message supprimé'
WHERE deleted_for_everyone_at IS NOT NULL AND content = '';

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

  SELECT message.* INTO target
  FROM public.messages AS message
  WHERE message.id = p_message_id
    AND actor_id IN (message.sender_id, message.receiver_id)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF target.deleted_for_everyone_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already_deleted', true);
  END IF;
  IF scope_value = 'everyone' AND actor_id <> target.sender_id THEN
    RAISE EXCEPTION 'Seul l’expéditeur peut supprimer ce message pour tout le monde.' USING ERRCODE = '42501';
  END IF;

  SELECT profile.full_name INTO sender_label FROM public.profiles AS profile WHERE profile.id = target.sender_id;
  SELECT profile.full_name INTO receiver_label FROM public.profiles AS profile WHERE profile.id = target.receiver_id;

  IF scope_value = 'me' THEN
    IF actor_id = target.sender_id THEN
      IF target.deleted_for_sender THEN RETURN jsonb_build_object('ok', true, 'already_deleted', true); END IF;
      UPDATE public.messages SET deleted_for_sender = true WHERE id = target.id;
    ELSE
      IF target.deleted_for_receiver THEN RETURN jsonb_build_object('ok', true, 'already_deleted', true); END IF;
      UPDATE public.messages SET deleted_for_receiver = true WHERE id = target.id;
    END IF;
  ELSE
    -- Keep a visible placeholder in storage for conversation previews. RLS
    -- hides this row from both members; the original text stays in the archive.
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

ALTER FUNCTION public.delete_conversation_message(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_conversation_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_conversation_message(uuid, text) TO authenticated;
