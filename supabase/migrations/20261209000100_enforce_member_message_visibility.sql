-- Apply even when previous message-deletion migrations have already run.
-- Preserve a WhatsApp-style placeholder for globally deleted messages while
-- ensuring locally hidden rows stay hidden after refresh.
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

-- PostgreSQL ORs permissive policies together. This restrictive policy makes
-- per-member hiding apply even if an older permissive policy is still present.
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
