-- Administrative account lifecycle controls. A suspension blocks authentication
-- temporarily while preserving the member's previous voluntary-deactivation state.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admin_suspended_until timestamptz,
  ADD COLUMN IF NOT EXISTS admin_suspension_restore_deactivated boolean,
  ADD COLUMN IF NOT EXISTS admin_suspension_reason text,
  ADD COLUMN IF NOT EXISTS admin_deletion_pending boolean NOT NULL DEFAULT false;

-- Keeps interrupted erasures retryable, including accounts that never completed
-- profile creation and therefore have no row in public.profiles.
CREATE TABLE IF NOT EXISTS public.admin_account_deletions (
  user_id uuid PRIMARY KEY,
  requested_by uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_account_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_account_deletions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_account_deletions TO service_role;

-- Also records blocks for auth users who have not yet completed profile creation.
CREATE TABLE IF NOT EXISTS public.admin_account_controls (
  user_id uuid PRIMARY KEY,
  blocked boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_account_controls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_account_controls FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_account_controls TO service_role;

CREATE OR REPLACE FUNCTION public.admin_list_accounts(
  p_search text DEFAULT '',
  p_status text DEFAULT 'all',
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  email text,
  phone text,
  is_active boolean,
  is_temporarily_deactivated boolean,
  admin_suspended_until timestamptz,
  admin_suspension_reason text,
  admin_deletion_pending boolean,
  created_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.admin_roles ar
    WHERE ar.user_id = auth.uid() AND ar.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH account_rows AS (
    SELECT
      u.id AS user_id,
      COALESCE(NULLIF(BTRIM(p.full_name), ''), NULLIF(BTRIM(u.raw_user_meta_data ->> 'full_name'), ''), NULLIF(BTRIM(u.raw_user_meta_data ->> 'name'), ''), 'Profil à compléter')::text AS full_name,
      u.email::text AS email,
      u.phone::text AS phone,
      (COALESCE(p.is_active, true) AND NOT COALESCE(control.blocked, false)) AS is_active,
      COALESCE(p.is_temporarily_deactivated, false) AS is_temporarily_deactivated,
      p.admin_suspended_until,
      p.admin_suspension_reason::text AS admin_suspension_reason,
      (COALESCE(p.admin_deletion_pending, false) OR EXISTS (
        SELECT 1 FROM public.admin_account_deletions d WHERE d.user_id = u.id
      )) AS admin_deletion_pending,
      u.created_at
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.admin_account_controls control ON control.user_id = u.id
    WHERE NOT EXISTS (
      SELECT 1 FROM public.admin_roles ar
      WHERE ar.user_id = u.id AND ar.role IN ('admin', 'moderator')
    )
  ), filtered AS (
    SELECT a.*
    FROM account_rows a
    WHERE (
      NULLIF(BTRIM(p_search), '') IS NULL
      OR a.full_name ILIKE '%' || BTRIM(p_search) || '%'
      OR COALESCE(a.email, '') ILIKE '%' || BTRIM(p_search) || '%'
      OR COALESCE(a.phone, '') ILIKE '%' || BTRIM(p_search) || '%'
    )
    AND CASE p_status
      WHEN 'blocked' THEN a.is_active = false AND a.admin_deletion_pending = false
      WHEN 'suspended' THEN a.admin_suspended_until > now()
      WHEN 'pending_deletion' THEN a.admin_deletion_pending = true
      WHEN 'active' THEN a.is_active = true AND (a.admin_suspended_until IS NULL OR a.admin_suspended_until <= now()) AND a.admin_deletion_pending = false
      ELSE true
    END
  )
  SELECT f.user_id, f.full_name, f.email, f.phone, f.is_active,
         f.is_temporarily_deactivated, f.admin_suspended_until,
         f.admin_suspension_reason, f.admin_deletion_pending, f.created_at,
         COUNT(*) OVER ()
  FROM filtered f
  ORDER BY f.created_at DESC, f.user_id
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_accounts(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_accounts(text, text, integer, integer) TO authenticated;

-- This function is called only by the trusted server after it has marked the
-- account inaccessible and removed that member's objects from Storage.
CREATE OR REPLACE FUNCTION public.admin_delete_user_account(
  p_actor_id uuid,
  p_target_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  fk record;
  target_email text;
  target_phone text;
BEGIN
  IF p_actor_id IS NULL OR p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'Identifiant de compte manquant.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.admin_roles ar
    WHERE ar.user_id = p_actor_id AND ar.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;
  IF p_actor_id = p_target_user_id THEN
    RAISE EXCEPTION 'Un administrateur ne peut pas supprimer son propre compte depuis cette rubrique.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.admin_roles ar
    WHERE ar.user_id = p_target_user_id AND ar.role IN ('admin', 'moderator')
  ) THEN
    RAISE EXCEPTION 'Les comptes de l’équipe ne peuvent pas être supprimés depuis la gestion des membres.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_account_deletions d WHERE d.user_id = p_target_user_id)
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_target_user_id AND p.admin_deletion_pending) THEN
    RAISE EXCEPTION 'La demande de suppression n’a pas été préparée.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_target_user_id) THEN
    RAISE EXCEPTION 'Ce compte a déjà été supprimé.' USING ERRCODE = 'P0002';
  END IF;
  SELECT u.email, u.phone INTO target_email, target_phone
  FROM auth.users u WHERE u.id = p_target_user_id;

  DELETE FROM public.support_requests sr
  WHERE (target_email IS NOT NULL AND lower(sr.contact) = lower(target_email))
     OR (target_phone IS NOT NULL AND regexp_replace(sr.contact, '[^0-9+]', '', 'g') = regexp_replace(target_phone, '[^0-9+]', '', 'g'));

  DELETE FROM public.moderator_announcements ma
  WHERE ma.recipient_ids = ARRAY[p_target_user_id]::uuid[];

  UPDATE public.moderator_announcements ma
  SET recipient_ids = array_remove(ma.recipient_ids, p_target_user_id),
      recipient_count = GREATEST(ma.recipient_count - 1, 0)
  WHERE p_target_user_id = ANY(ma.recipient_ids);

  -- Delete every public row that directly identifies the member through a
  -- foreign key to auth.users or profiles, including archived conversations.
  FOR fk IN
    SELECT DISTINCT n.nspname AS schema_name, c.relname AS table_name,
           a.attname AS column_name
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN LATERAL unnest(con.conkey) AS key(attnum) ON true
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = key.attnum
    WHERE con.contype = 'f'
      AND array_length(con.conkey, 1) = 1
      AND con.confrelid IN ('auth.users'::regclass, 'public.profiles'::regclass)
      AND n.nspname = 'public'
      AND c.relname <> 'profiles'
  LOOP
    EXECUTE format('DELETE FROM %I.%I WHERE %I = $1', fk.schema_name, fk.table_name, fk.column_name)
      USING p_target_user_id;
  END LOOP;

  -- A few older audit and moderation queues intentionally store UUIDs without
  -- foreign keys. Remove their direct identifiers as part of full erasure too.
  FOR fk IN
    SELECT DISTINCT n.nspname AS schema_name, c.relname AS table_name, a.attname AS column_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid
    JOIN pg_type t ON t.oid = a.atttypid
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND a.attnum > 0 AND NOT a.attisdropped
      AND t.typname = 'uuid'
      AND a.attname IN ('user_id', 'profile_id', 'actor_id', 'target_user_id', 'reporter_id', 'reported_id',
                        'recipient_id', 'sender_id', 'receiver_id', 'deleted_by', 'liker_id', 'liked_profile_id',
                        'swiped_id', 'swiper_id', 'owner_id', 'visitor_id', 'blocker_id', 'blocked_id',
                        'reported_profile_id', 'user_1_id', 'user_2_id', 'user_a', 'user_b')
  LOOP
    EXECUTE format('DELETE FROM %I.%I WHERE %I = $1', fk.schema_name, fk.table_name, fk.column_name)
      USING p_target_user_id;
  END LOOP;

  DELETE FROM public.profiles WHERE id = p_target_user_id;

  -- Profile/message delete triggers may append a final audit snapshot during
  -- the deletes above. Remove rows that still carry this account's identifiers.
  DELETE FROM public.application_audit_logs al
  WHERE al.actor_id = p_target_user_id
     OR al.record_id = p_target_user_id::text
     OR (target_email IS NOT NULL AND (al.actor_email = target_email OR COALESCE(al.old_data, '{}'::jsonb)::text ILIKE '%' || target_email || '%'
                                        OR COALESCE(al.new_data, '{}'::jsonb)::text ILIKE '%' || target_email || '%'))
     OR (target_phone IS NOT NULL AND (al.actor_phone = target_phone OR COALESCE(al.old_data, '{}'::jsonb)::text LIKE '%' || target_phone || '%'
                                        OR COALESCE(al.new_data, '{}'::jsonb)::text LIKE '%' || target_phone || '%'))
     OR COALESCE(al.old_data, '{}'::jsonb)::text LIKE '%' || p_target_user_id::text || '%'
     OR COALESCE(al.new_data, '{}'::jsonb)::text LIKE '%' || p_target_user_id::text || '%';

  DELETE FROM auth.users WHERE id = p_target_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user_account(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_user_account(uuid, uuid) TO service_role;
