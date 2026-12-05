CREATE OR REPLACE FUNCTION public.admin_fake_profile_waiting_queue(
  p_warning_hours integer DEFAULT NULL,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 12
)
RETURNS TABLE (
  case_id uuid, audit_id uuid, profile_id uuid, photo_url text, reason text,
  celebrity_names text[], findings jsonb, warning_count integer, warning_hours integer,
  warned_at timestamptz, deadline_at timestamptz,
  warning_notification_sent_at timestamptz, warning_notification_read_at timestamptz,
  second_warning_notification_sent_at timestamptz, second_warning_notification_read_at timestamptz,
  profile jsonb, total_count bigint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH waiting AS (
    SELECT c.id AS case_id, a.id AS audit_id, c.profile_id, c.photo_url,
      a.reason, a.celebrity_names, a.findings, c.warning_count, c.warning_hours,
      c.warned_at, c.deadline_at,
      warning.created_at AS warning_notification_sent_at,
      warning.read_at AS warning_notification_read_at,
      second_warning.created_at AS second_warning_notification_sent_at,
      second_warning.read_at AS second_warning_notification_read_at,
      jsonb_build_object(
        'id', p.id, 'full_name', p.full_name, 'city', p.city,
        'photo_url', p.photo_url, 'avatar_urls', p.avatar_urls,
        'is_active', p.is_active, 'onboarding_completed', p.onboarding_completed,
        'profile_status', p.profile_status, 'reported_photo_present', true
      ) AS profile
    FROM public.profile_photo_enforcement_cases c
    JOIN public.profile_photo_audits a ON a.id = c.audit_id
    JOIN public.profiles p ON p.id = c.profile_id
    LEFT JOIN public.user_notifications warning ON warning.id = a.warning_notification_id
    LEFT JOIN public.user_notifications second_warning ON second_warning.id = a.second_warning_notification_id
    WHERE c.status = 'active'
      AND c.deadline_at > now()
      AND (COALESCE(c.photo_url = p.photo_url, false) OR COALESCE(c.photo_url = ANY(COALESCE(p.avatar_urls, '{}'::text[])), false))
      AND p.is_active IS TRUE AND p.onboarding_completed IS TRUE AND p.profile_status = 'completed'
      AND (p_warning_hours IS NULL OR c.warning_hours = p_warning_hours)
  )
  SELECT waiting.*, count(*) OVER () AS total_count
  FROM waiting ORDER BY deadline_at ASC
  LIMIT LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50)
  OFFSET (GREATEST(COALESCE(p_page, 1), 1) - 1) * LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50);
$$;

REVOKE ALL ON FUNCTION public.admin_fake_profile_waiting_queue(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_fake_profile_waiting_queue(integer, integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_fake_profile_corrected_queue(
  p_warning_hours integer DEFAULT NULL,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 12
)
RETURNS TABLE (
  case_id uuid, audit_id uuid, profile_id uuid, photo_url text, reason text,
  celebrity_names text[], findings jsonb, warning_count integer, warning_hours integer,
  warned_at timestamptz, deadline_at timestamptz,
  warning_notification_sent_at timestamptz, warning_notification_read_at timestamptz,
  second_warning_notification_sent_at timestamptz, second_warning_notification_read_at timestamptz,
  profile jsonb, total_count bigint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH corrected AS (
    SELECT c.id AS case_id, a.id AS audit_id, c.profile_id, c.photo_url,
      a.reason, a.celebrity_names, a.findings, c.warning_count, c.warning_hours,
      c.warned_at, c.deadline_at,
      warning.created_at AS warning_notification_sent_at,
      warning.read_at AS warning_notification_read_at,
      second_warning.created_at AS second_warning_notification_sent_at,
      second_warning.read_at AS second_warning_notification_read_at,
      jsonb_build_object(
        'id', p.id, 'full_name', p.full_name, 'city', p.city,
        'photo_url', p.photo_url, 'avatar_urls', p.avatar_urls,
        'is_active', p.is_active, 'onboarding_completed', p.onboarding_completed,
        'profile_status', p.profile_status, 'reported_photo_present', false
      ) AS profile
    FROM public.profile_photo_enforcement_cases c
    JOIN public.profile_photo_audits a ON a.id = c.audit_id
    JOIN public.profiles p ON p.id = c.profile_id
    LEFT JOIN public.user_notifications warning ON warning.id = a.warning_notification_id
    LEFT JOIN public.user_notifications second_warning ON second_warning.id = a.second_warning_notification_id
    WHERE c.status = 'active'
      AND NOT (COALESCE(c.photo_url = p.photo_url, false) OR COALESCE(c.photo_url = ANY(COALESCE(p.avatar_urls, '{}'::text[])), false))
      AND (NULLIF(p.photo_url, '') IS NOT NULL OR cardinality(COALESCE(p.avatar_urls, '{}'::text[])) > 0)
      AND p.is_active IS TRUE AND p.onboarding_completed IS TRUE AND p.profile_status = 'completed'
      AND (p_warning_hours IS NULL OR c.warning_hours = p_warning_hours)
  )
  SELECT corrected.*, count(*) OVER () AS total_count
  FROM corrected ORDER BY deadline_at ASC
  LIMIT LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50)
  OFFSET (GREATEST(COALESCE(p_page, 1), 1) - 1) * LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50);
$$;

REVOKE ALL ON FUNCTION public.admin_fake_profile_corrected_queue(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_fake_profile_corrected_queue(integer, integer, integer) TO service_role;
