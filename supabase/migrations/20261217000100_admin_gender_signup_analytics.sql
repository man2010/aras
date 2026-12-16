-- Add daily signup counts split by gender to the existing admin analytics snapshot.
CREATE OR REPLACE FUNCTION public.get_admin_analytics_snapshot(p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  snapshot jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès réservé à l’administration.' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 365 THEN
    RAISE EXCEPTION 'Période Analytics invalide.' USING ERRCODE = '22023';
  END IF;

  WITH days AS (
    SELECT generate_series(p_from, p_to, interval '1 day')::date AS day
  ),
  signups AS (
    SELECT created_at::date AS day, count(*)::integer AS amount
    FROM public.profiles WHERE created_at >= p_from AND created_at < p_to + 1 GROUP BY 1
  ),
  gender_signups AS (
    SELECT created_at::date AS day,
      count(*) FILTER (WHERE gender = 'Homme')::integer AS men,
      count(*) FILTER (WHERE gender = 'Femme')::integer AS women
    FROM public.profiles
    WHERE created_at >= p_from AND created_at < p_to + 1
    GROUP BY 1
  ),
  messages AS (
    SELECT created_at::date AS day, count(*)::integer AS amount
    FROM public.messages WHERE created_at >= p_from AND created_at < p_to + 1 GROUP BY 1
  ),
  matches AS (
    SELECT created_at::date AS day, count(*)::integer AS amount
    FROM public.matches WHERE is_match = true AND created_at >= p_from AND created_at < p_to + 1 GROUP BY 1
  ),
  city_counts AS (
    SELECT COALESCE(NULLIF(btrim(city), ''), 'Ville non renseignée') AS city, count(*)::integer AS amount
    FROM public.profiles GROUP BY 1 ORDER BY amount DESC, city ASC LIMIT 20
  ),
  popular AS (
    SELECT s.swiped_id AS profile_id, count(*)::integer AS amount
    FROM public.swipes s
    WHERE s.type = 'like' AND s.created_at >= p_from AND s.created_at < p_to + 1
    GROUP BY s.swiped_id ORDER BY amount DESC, profile_id ASC LIMIT 10
  )
  SELECT jsonb_build_object(
    'dailySignups', COALESCE((SELECT jsonb_agg(jsonb_build_object('date', d.day, 'count', COALESCE(s.amount, 0)) ORDER BY d.day) FROM days d LEFT JOIN signups s USING (day)), '[]'::jsonb),
    'dailyGenderSignups', COALESCE((SELECT jsonb_agg(jsonb_build_object('date', d.day, 'men', COALESCE(gs.men, 0), 'women', COALESCE(gs.women, 0)) ORDER BY d.day) FROM days d LEFT JOIN gender_signups gs USING (day)), '[]'::jsonb),
    'dailyMessages', COALESCE((SELECT jsonb_agg(jsonb_build_object('date', d.day, 'count', COALESCE(m.amount, 0)) ORDER BY d.day) FROM days d LEFT JOIN messages m USING (day)), '[]'::jsonb),
    'dailyMatches', COALESCE((SELECT jsonb_agg(jsonb_build_object('date', d.day, 'count', COALESCE(mt.amount, 0)) ORDER BY d.day) FROM days d LEFT JOIN matches mt USING (day)), '[]'::jsonb),
    'userDemographics', COALESCE((SELECT jsonb_agg(jsonb_build_object('city', city, 'count', amount) ORDER BY amount DESC, city ASC) FROM city_counts), '[]'::jsonb),
    'topProfiles', COALESCE((SELECT jsonb_agg(jsonb_build_object('profileId', p.profile_id, 'profileName', COALESCE(pr.full_name, 'Profil'), 'likes', p.amount) ORDER BY p.amount DESC, p.profile_id ASC) FROM popular p JOIN public.profiles pr ON pr.id = p.profile_id), '[]'::jsonb)
  ) INTO snapshot;

  RETURN snapshot;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_analytics_snapshot(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_analytics_snapshot(date, date) TO authenticated;
