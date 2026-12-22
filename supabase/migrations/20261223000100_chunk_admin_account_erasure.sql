-- The existing monolithic account purge can exceed Amplify's 60-second
-- Hosting Compute limit. Persist its cursor and execute one SQL delete per
-- HTTP request so the admin page can safely continue until completion.
ALTER TABLE public.admin_account_deletions
  ADD COLUMN IF NOT EXISTS cleanup_phase text NOT NULL DEFAULT 'support',
  ADD COLUMN IF NOT EXISTS cleanup_step integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS application_audit_logs_record_id_erasure_idx
  ON public.application_audit_logs (record_id);
CREATE INDEX IF NOT EXISTS application_audit_logs_actor_email_erasure_idx
  ON public.application_audit_logs (actor_email);
CREATE INDEX IF NOT EXISTS application_audit_logs_actor_phone_erasure_idx
  ON public.application_audit_logs (actor_phone);
CREATE INDEX IF NOT EXISTS application_audit_logs_old_data_erasure_idx
  ON public.application_audit_logs USING gin (old_data jsonb_path_ops);
CREATE INDEX IF NOT EXISTS application_audit_logs_new_data_erasure_idx
  ON public.application_audit_logs USING gin (new_data jsonb_path_ops);
CREATE INDEX IF NOT EXISTS moderator_announcements_recipients_erasure_idx
  ON public.moderator_announcements USING gin (recipient_ids);

CREATE OR REPLACE FUNCTION public.admin_delete_user_account_step(
  p_actor_id uuid,
  p_target_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
SET statement_timeout = '45s'
AS $$
DECLARE
  v_phase text;
  v_step integer;
  v_email text;
  v_phone text;
  v_key text;
  v_fk record;
BEGIN
  IF p_actor_id IS NULL OR p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'Identifiant de compte manquant.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_roles ar WHERE ar.user_id = p_actor_id AND ar.role = 'admin') THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;
  IF p_actor_id = p_target_user_id THEN
    RAISE EXCEPTION 'Un administrateur ne peut pas supprimer son propre compte depuis cette rubrique.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_roles ar WHERE ar.user_id = p_target_user_id AND ar.role IN ('admin', 'moderator')) THEN
    RAISE EXCEPTION 'Les comptes de l’équipe ne peuvent pas être supprimés depuis la gestion des membres.' USING ERRCODE = '22023';
  END IF;

  SELECT d.cleanup_phase, d.cleanup_step INTO v_phase, v_step
  FROM public.admin_account_deletions d
  WHERE d.user_id = p_target_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La demande de suppression n’a pas été préparée.' USING ERRCODE = '22023';
  END IF;

  SELECT u.email, u.phone INTO v_email, v_phone FROM auth.users u WHERE u.id = p_target_user_id;
  IF NOT FOUND THEN
    DELETE FROM public.admin_account_deletions WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('done', true);
  END IF;

  IF v_phase = 'support' THEN
    DELETE FROM public.support_requests sr
    WHERE (v_email IS NOT NULL AND lower(sr.contact) = lower(v_email))
       OR (v_phone IS NOT NULL AND regexp_replace(sr.contact, '[^0-9+]', '', 'g') = regexp_replace(v_phone, '[^0-9+]', '', 'g'));
    UPDATE public.admin_account_deletions SET cleanup_phase = 'announcements', cleanup_step = 0 WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('done', false, 'phase', 'support');
  ELSIF v_phase = 'announcements' THEN
    DELETE FROM public.moderator_announcements ma WHERE ma.recipient_ids = ARRAY[p_target_user_id]::uuid[];
    UPDATE public.moderator_announcements ma
    SET recipient_ids = array_remove(ma.recipient_ids, p_target_user_id),
        recipient_count = GREATEST(ma.recipient_count - 1, 0)
    WHERE p_target_user_id = ANY(ma.recipient_ids);
    UPDATE public.admin_account_deletions SET cleanup_phase = 'foreign_keys', cleanup_step = 0 WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('done', false, 'phase', 'announcements');
  ELSIF v_phase = 'foreign_keys' THEN
    SELECT n.nspname AS schema_name, c.relname AS table_name, a.attname AS column_name
    INTO v_fk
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
    GROUP BY n.nspname, c.relname, a.attname
    ORDER BY n.nspname, c.relname, a.attname
    OFFSET v_step LIMIT 1;

    IF FOUND THEN
      EXECUTE format('DELETE FROM %I.%I WHERE %I = $1', v_fk.schema_name, v_fk.table_name, v_fk.column_name)
        USING p_target_user_id;
      UPDATE public.admin_account_deletions SET cleanup_step = v_step + 1 WHERE user_id = p_target_user_id;
      RETURN jsonb_build_object('done', false, 'phase', 'foreign_keys', 'step', v_step + 1);
    END IF;
    UPDATE public.admin_account_deletions SET cleanup_phase = 'loose_uuid', cleanup_step = 0 WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('done', false, 'phase', 'loose_uuid');
  ELSIF v_phase = 'loose_uuid' THEN
    SELECT n.nspname AS schema_name, c.relname AS table_name, a.attname AS column_name
    INTO v_fk
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid
    JOIN pg_type t ON t.oid = a.atttypid
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relname NOT IN ('profiles', 'admin_account_deletions')
      AND a.attnum > 0 AND NOT a.attisdropped
      AND t.typname = 'uuid'
      AND a.attname IN ('user_id', 'profile_id', 'actor_id', 'target_user_id', 'reporter_id', 'reported_id',
                        'recipient_id', 'sender_id', 'receiver_id', 'deleted_by', 'liker_id', 'liked_profile_id',
                        'swiped_id', 'swiper_id', 'owner_id', 'visitor_id', 'blocker_id', 'blocked_id',
                        'reported_profile_id', 'user_1_id', 'user_2_id', 'user_a', 'user_b')
      AND NOT EXISTS (
        SELECT 1 FROM pg_constraint con
        WHERE con.contype = 'f' AND con.conrelid = c.oid
          AND a.attnum = ANY(con.conkey)
          AND con.confrelid IN ('auth.users'::regclass, 'public.profiles'::regclass)
      )
    ORDER BY n.nspname, c.relname, a.attname
    OFFSET v_step LIMIT 1;

    IF FOUND THEN
      EXECUTE format('DELETE FROM %I.%I WHERE %I = $1', v_fk.schema_name, v_fk.table_name, v_fk.column_name)
        USING p_target_user_id;
      UPDATE public.admin_account_deletions SET cleanup_step = v_step + 1 WHERE user_id = p_target_user_id;
      RETURN jsonb_build_object('done', false, 'phase', 'loose_uuid', 'step', v_step + 1);
    END IF;
    UPDATE public.admin_account_deletions SET cleanup_phase = 'profile', cleanup_step = 0 WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('done', false, 'phase', 'profile');
  ELSIF v_phase = 'profile' THEN
    DELETE FROM public.profiles WHERE id = p_target_user_id;
    UPDATE public.admin_account_deletions SET cleanup_phase = 'audit_direct', cleanup_step = 0 WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('done', false, 'phase', 'profile');
  ELSIF v_phase = 'audit_direct' THEN
    CASE v_step
      WHEN 0 THEN DELETE FROM public.application_audit_logs WHERE actor_id = p_target_user_id;
      WHEN 1 THEN DELETE FROM public.application_audit_logs WHERE record_id = p_target_user_id::text;
      WHEN 2 THEN DELETE FROM public.application_audit_logs WHERE v_email IS NOT NULL AND actor_email = v_email;
      WHEN 3 THEN DELETE FROM public.application_audit_logs WHERE v_phone IS NOT NULL AND actor_phone = v_phone;
      ELSE
        UPDATE public.admin_account_deletions SET cleanup_phase = 'audit_json', cleanup_step = 0 WHERE user_id = p_target_user_id;
        RETURN jsonb_build_object('done', false, 'phase', 'audit_json');
    END CASE;
    UPDATE public.admin_account_deletions SET cleanup_step = v_step + 1 WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('done', false, 'phase', 'audit_direct', 'step', v_step + 1);
  ELSIF v_phase = 'audit_json' THEN
    v_key := (ARRAY[
      'id','user_id','profile_id','actor_id','target_user_id','reporter_id','reported_id','recipient_id',
      'sender_id','receiver_id','deleted_by','liker_id','liked_profile_id','swiped_id','swiper_id','owner_id',
      'visitor_id','blocker_id','blocked_id','reported_profile_id','user_1_id','user_2_id','user_a','user_b',
      'recipient_ids'
    ])[v_step + 1];
    IF v_key IS NULL THEN
      UPDATE public.admin_account_deletions SET cleanup_phase = 'auth_user', cleanup_step = 0 WHERE user_id = p_target_user_id;
      RETURN jsonb_build_object('done', false, 'phase', 'auth_user');
    END IF;
    IF v_key = 'recipient_ids' THEN
      DELETE FROM public.application_audit_logs al
      WHERE al.old_data @> jsonb_build_object(v_key, jsonb_build_array(p_target_user_id))
         OR al.new_data @> jsonb_build_object(v_key, jsonb_build_array(p_target_user_id));
    ELSE
      DELETE FROM public.application_audit_logs al
      WHERE al.old_data @> jsonb_build_object(v_key, p_target_user_id)
         OR al.new_data @> jsonb_build_object(v_key, p_target_user_id);
    END IF;
    UPDATE public.admin_account_deletions SET cleanup_step = v_step + 1 WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('done', false, 'phase', 'audit_json', 'step', v_step + 1);
  ELSIF v_phase = 'auth_user' THEN
    DELETE FROM auth.users WHERE id = p_target_user_id;
    DELETE FROM public.admin_account_deletions WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('done', true);
  END IF;

  RAISE EXCEPTION 'Étape de suppression inconnue.' USING ERRCODE = '22023';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user_account_step(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_user_account_step(uuid, uuid) TO service_role;
