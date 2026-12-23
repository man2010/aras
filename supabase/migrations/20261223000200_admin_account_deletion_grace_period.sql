-- Keep an account recoverable for 24 hours before the existing chunked purge
-- is allowed to remove its data permanently.
ALTER TABLE public.admin_account_deletions
  ADD COLUMN IF NOT EXISTS purge_after timestamptz,
  ADD COLUMN IF NOT EXISTS original_is_active boolean,
  ADD COLUMN IF NOT EXISTS original_is_temporarily_deactivated boolean,
  ADD COLUMN IF NOT EXISTS original_admin_suspended_until timestamptz,
  ADD COLUMN IF NOT EXISTS original_admin_suspension_restore_deactivated boolean,
  ADD COLUMN IF NOT EXISTS original_admin_suspension_reason text,
  ADD COLUMN IF NOT EXISTS original_auth_banned_until timestamptz;

-- Requests already underway before this grace period was introduced have
-- already passed their former confirmation point. Keep their prior intent and
-- allow the automatic finalizer to resume them immediately.
UPDATE public.admin_account_deletions
SET purge_after = COALESCE(started_at, now())
WHERE purge_after IS NULL;

CREATE INDEX IF NOT EXISTS admin_account_deletions_due_idx
  ON public.admin_account_deletions (purge_after)
  WHERE purge_after IS NOT NULL;

CREATE OR REPLACE FUNCTION public.admin_restore_scheduled_account_deletion(
  p_actor_id uuid,
  p_target_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_deletion public.admin_account_deletions%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_roles ar WHERE ar.user_id = p_actor_id AND ar.role = 'admin') THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_deletion
  FROM public.admin_account_deletions
  WHERE user_id = p_target_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_deletion.purge_after IS NULL OR v_deletion.purge_after <= now() THEN
    RETURN false;
  END IF;

  UPDATE public.profiles
  SET is_active = COALESCE(v_deletion.original_is_active, true),
      is_temporarily_deactivated = COALESCE(v_deletion.original_is_temporarily_deactivated, false),
      admin_suspended_until = v_deletion.original_admin_suspended_until,
      admin_suspension_restore_deactivated = v_deletion.original_admin_suspension_restore_deactivated,
      admin_suspension_reason = v_deletion.original_admin_suspension_reason,
      admin_deletion_pending = false,
      is_online = false
  WHERE id = p_target_user_id;

  DELETE FROM public.admin_account_deletions WHERE user_id = p_target_user_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_restore_scheduled_account_deletion(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_restore_scheduled_account_deletion(uuid, uuid) TO service_role;
