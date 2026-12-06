-- Private originals are available only to the service role. Members continue
-- to see public JPEG derivatives when they enable the blur preference.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('profile-photos-private', 'profile-photos-private', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.profile_private_photos (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  original_url text NOT NULL,
  original_path text NOT NULL UNIQUE,
  blurred_url text NOT NULL UNIQUE,
  blurred_path text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, original_url)
);

ALTER TABLE public.profile_private_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profile_private_photos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profile_private_photos TO service_role;

-- The first privacy migration suppresses unprotected URLs. Once originals have
-- been migrated, return only their blurred derivatives to other members.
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
    ELSE COALESCE(ARRAY(
      SELECT private_photo.blurred_url
      FROM public.profile_private_photos AS private_photo
      WHERE private_photo.user_id = p.id
        AND private_photo.blurred_url = ANY(COALESCE(p.avatar_urls, '{}'::text[]))
      ORDER BY array_position(p.avatar_urls, private_photo.blurred_url)
    ), '{}'::text[])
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
