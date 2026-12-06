-- Keep the discovery view useful for approximate distance while avoiding
-- disclosure of members' stored GPS precision. Also hide profile image URLs
-- for members who chose to blur their photo; no stored files are modified.
CREATE OR REPLACE VIEW public.profiles_visible WITH (security_barrier = true) AS
SELECT
  p.id,
  p.updated_at,
  p.full_name,
  p.gender,
  CASE WHEN auth.uid() = p.id OR COALESCE(p.show_age, true) THEN p.birthdate ELSE NULL END AS birthdate,
  CASE WHEN auth.uid() = p.id OR COALESCE(p.show_distance, true) THEN p.city ELSE NULL END AS city,
  CASE WHEN auth.uid() = p.id OR COALESCE(p.show_distance, true) THEN p.zone ELSE NULL END AS zone,
  p.bio,
  p.interests,
  p.languages,
  p.religion,
  p.caste,
  p.marital_status,
  p.smoking_habit,
  CASE
    WHEN auth.uid() = p.id OR NOT COALESCE(p.blur_profile_photo, false) THEN p.avatar_urls
    ELSE '{}'::text[]
  END AS avatar_urls,
  CASE
    WHEN auth.uid() = p.id THEN p.lat
    WHEN COALESCE(p.show_distance, true) THEN round(p.lat::numeric, 2)::double precision
    ELSE NULL
  END AS lat,
  CASE
    WHEN auth.uid() = p.id THEN p.lng
    WHEN COALESCE(p.show_distance, true) THEN round(p.lng::numeric, 2)::double precision
    ELSE NULL
  END AS lng,
  p.is_active,
  CASE WHEN auth.uid() = p.id OR COALESCE(p.show_online_status, true) THEN p.is_online ELSE false END AS is_online,
  CASE WHEN auth.uid() = p.id OR COALESCE(p.show_online_status, true) THEN p.last_seen_at ELSE NULL END AS last_seen_at,
  p.is_verified,
  p.is_premium,
  p.view_count,
  p.show_age,
  p.show_online_status,
  p.show_distance,
  p.created_at,
  p.height,
  p.profession,
  p.profile_status,
  p.onboarding_completed,
  p.blur_profile_photo
FROM public.profiles AS p
WHERE NOT EXISTS (
    SELECT 1 FROM public.admin_roles ar
    WHERE ar.user_id = p.id AND ar.role IN ('admin', 'moderator')
  )
  AND (
    (p.is_active = true AND p.is_temporarily_deactivated = false)
    OR auth.uid() = p.id
  );

GRANT SELECT ON public.profiles_visible TO anon, authenticated;

-- A single indexed lookup replaces application-side enumeration of the
-- entire Supabase Auth user list. This function is callable only by the
-- server's service_role client.
CREATE OR REPLACE FUNCTION public.auth_user_id_by_email(p_email text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, auth, pg_temp
AS $$
  SELECT users.id
  FROM auth.users AS users
  WHERE lower(users.email) = lower(trim(p_email))
  ORDER BY users.created_at
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.auth_user_id_by_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_user_id_by_email(text) TO service_role;

CREATE TABLE IF NOT EXISTS public.auth_recovery_rate_limits (
  key_hash text PRIMARY KEY CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.auth_recovery_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_recovery_rate_limits FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.consume_auth_recovery_rate_limit(
  p_key_hash text,
  p_limit integer DEFAULT 8,
  p_window_seconds integer DEFAULT 900
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  request_count integer;
  window_size integer := LEAST(GREATEST(COALESCE(p_window_seconds, 900), 60), 3600);
  request_limit integer := LEAST(GREATEST(COALESCE(p_limit, 8), 1), 100);
BEGIN
  IF p_key_hash IS NULL OR p_key_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  INSERT INTO public.auth_recovery_rate_limits AS existing (key_hash, window_started_at, request_count, updated_at)
  VALUES (p_key_hash, now(), 1, now())
  ON CONFLICT (key_hash) DO UPDATE SET
    window_started_at = CASE
      WHEN existing.window_started_at + make_interval(secs => window_size) <= now() THEN now()
      ELSE existing.window_started_at
    END,
    request_count = CASE
      WHEN existing.window_started_at + make_interval(secs => window_size) <= now() THEN 1
      ELSE existing.request_count + 1
    END,
    updated_at = now()
  RETURNING existing.request_count INTO request_count;

  RETURN request_count <= request_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_auth_recovery_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_auth_recovery_rate_limit(text, integer, integer) TO service_role;
