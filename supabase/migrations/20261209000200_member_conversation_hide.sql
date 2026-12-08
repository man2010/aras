CREATE TABLE IF NOT EXISTS public.member_hidden_conversations (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  hidden_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, match_id)
);

ALTER TABLE public.member_hidden_conversations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_hidden_conversations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.member_hidden_conversations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_hidden_conversations TO postgres;
DROP POLICY IF EXISTS "Members can view own hidden conversations" ON public.member_hidden_conversations;
CREATE POLICY "Members can view own hidden conversations"
  ON public.member_hidden_conversations FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND NOT public.is_admin_user(user_id));

CREATE OR REPLACE FUNCTION public.hide_conversation_for_me(p_match_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  actor_id uuid := auth.uid();
BEGIN
  IF actor_id IS NULL OR public.is_admin_user(actor_id) THEN
    RAISE EXCEPTION 'Session membre requise.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.matches AS conversation
    WHERE conversation.id = p_match_id
      AND actor_id IN (conversation.user_1_id, conversation.user_2_id)
  ) THEN
    RAISE EXCEPTION 'Conversation introuvable.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.member_hidden_conversations (user_id, match_id, hidden_at)
  VALUES (actor_id, p_match_id, now())
  ON CONFLICT (user_id, match_id) DO UPDATE SET hidden_at = EXCLUDED.hidden_at;

  RETURN jsonb_build_object('ok', true);
END;
$$;

ALTER FUNCTION public.hide_conversation_for_me(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.hide_conversation_for_me(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hide_conversation_for_me(uuid) TO authenticated;

-- Hide the old history only for the member who deleted this conversation.
-- A later incoming or outgoing message is visible and brings the conversation
-- back to that member's list. Admin policies are preserved.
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
  AND NOT EXISTS (
    SELECT 1 FROM public.member_hidden_conversations AS hidden
    WHERE hidden.user_id = auth.uid()
      AND hidden.match_id = messages.match_id
      AND messages.created_at <= hidden.hidden_at
  )
  AND NOT public.is_admin_user(sender_id)
  AND NOT public.is_admin_user(receiver_id)
  AND EXISTS (
    SELECT 1 FROM public.matches AS conversation
    WHERE conversation.id = match_id
      AND sender_id IN (conversation.user_1_id, conversation.user_2_id)
      AND receiver_id IN (conversation.user_1_id, conversation.user_2_id)
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.blocks AS profile_block
    WHERE (profile_block.blocker_id = sender_id AND profile_block.blocked_id = receiver_id)
       OR (profile_block.blocker_id = receiver_id AND profile_block.blocked_id = sender_id)
  )
);

DROP POLICY IF EXISTS "Enforce member message deletion visibility" ON public.messages;
CREATE POLICY "Enforce member message deletion visibility"
  ON public.messages AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      (
        (deleted_for_everyone_at IS NOT NULL AND content = 'Message supprimé')
        OR (
          deleted_for_everyone_at IS NULL
          AND NOT (auth.uid() = sender_id AND deleted_for_sender)
          AND NOT (auth.uid() = receiver_id AND deleted_for_receiver)
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.member_hidden_conversations AS hidden
        WHERE hidden.user_id = auth.uid()
          AND hidden.match_id = messages.match_id
          AND messages.created_at <= hidden.hidden_at
      )
    )
  );
