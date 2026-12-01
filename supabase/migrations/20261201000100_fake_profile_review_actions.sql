ALTER TABLE public.profile_photo_audits
  ADD COLUMN IF NOT EXISTS warning_notification_id uuid REFERENCES public.user_notifications(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS second_warning_notification_id uuid REFERENCES public.user_notifications(id) ON DELETE SET NULL;

-- A member changing a photo must not silently create an administrator decision.
DROP TRIGGER IF EXISTS resolve_removed_profile_photo_cases_trigger ON public.profiles;
UPDATE public.profile_photo_audits
SET review_status = 'pending', reviewed_at = NULL
WHERE scan_status = 'flagged'
  AND review_status = 'cleared'
  AND reviewed_by IS NULL;

DROP FUNCTION IF EXISTS public.admin_fake_profile_queue(text, integer, integer);
CREATE FUNCTION public.admin_fake_profile_queue(
  p_review_status text,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 12
)
RETURNS TABLE (
  id uuid,
  profile_id uuid,
  photo_url text,
  scan_status text,
  review_status text,
  reason text,
  celebrity_names text[],
  findings jsonb,
  scanned_at timestamptz,
  reviewed_at timestamptz,
  warning_notification_sent_at timestamptz,
  warning_notification_read_at timestamptz,
  second_warning_notification_sent_at timestamptz,
  second_warning_notification_read_at timestamptz,
  profile jsonb,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH visible AS (
    SELECT
      a.id,
      a.profile_id,
      a.photo_url,
      a.scan_status,
      a.review_status,
      a.reason,
      a.celebrity_names,
      a.findings,
      a.scanned_at,
      a.reviewed_at,
      warning.created_at AS warning_notification_sent_at,
      warning.read_at AS warning_notification_read_at,
      second_warning.created_at AS second_warning_notification_sent_at,
      second_warning.read_at AS second_warning_notification_read_at,
      jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'city', p.city,
        'photo_url', p.photo_url,
        'avatar_urls', p.avatar_urls,
        'reported_photo_present', COALESCE(a.photo_url = p.photo_url, false) OR COALESCE(a.photo_url = ANY(COALESCE(p.avatar_urls, '{}'::text[])), false),
        'is_active', p.is_active,
        'onboarding_completed', p.onboarding_completed,
        'profile_status', p.profile_status
      ) AS profile
    FROM public.profile_photo_audits a
    JOIN public.profiles p ON p.id = a.profile_id
    LEFT JOIN public.user_notifications warning ON warning.id = a.warning_notification_id
    LEFT JOIN public.user_notifications second_warning ON second_warning.id = a.second_warning_notification_id
    WHERE a.scan_status = 'flagged'
      AND p.onboarding_completed IS TRUE
      AND p.profile_status = 'completed'
      AND (
        (p_review_status = 'pending' AND a.review_status = 'pending')
        OR (p_review_status = 'treated' AND a.review_status IN ('blocked', 'cleared'))
      )
  )
  SELECT visible.*, count(*) OVER () AS total_count
  FROM visible
  ORDER BY scanned_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50)
  OFFSET (GREATEST(COALESCE(p_page, 1), 1) - 1) * LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50);
$$;

REVOKE ALL ON FUNCTION public.admin_fake_profile_queue(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_fake_profile_queue(text, integer, integer) TO service_role;

DROP FUNCTION IF EXISTS public.admin_fake_profile_waiting_queue(integer, integer, integer);
CREATE FUNCTION public.admin_fake_profile_waiting_queue(
  p_warning_hours integer DEFAULT NULL,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 12
)
RETURNS TABLE (
  case_id uuid,
  audit_id uuid,
  profile_id uuid,
  photo_url text,
  reason text,
  celebrity_names text[],
  findings jsonb,
  warning_count integer,
  warning_hours integer,
  warned_at timestamptz,
  deadline_at timestamptz,
  warning_notification_sent_at timestamptz,
  warning_notification_read_at timestamptz,
  second_warning_notification_sent_at timestamptz,
  second_warning_notification_read_at timestamptz,
  profile jsonb,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH waiting AS (
    SELECT
      c.id AS case_id,
      a.id AS audit_id,
      c.profile_id,
      c.photo_url,
      a.reason,
      a.celebrity_names,
      a.findings,
      c.warning_count,
      c.warning_hours,
      c.warned_at,
      c.deadline_at,
      warning.created_at AS warning_notification_sent_at,
      warning.read_at AS warning_notification_read_at,
      second_warning.created_at AS second_warning_notification_sent_at,
      second_warning.read_at AS second_warning_notification_read_at,
      jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'city', p.city,
        'photo_url', p.photo_url,
        'avatar_urls', p.avatar_urls,
        'is_active', p.is_active,
        'onboarding_completed', p.onboarding_completed,
        'profile_status', p.profile_status,
        'reported_photo_present', COALESCE(c.photo_url = p.photo_url, false) OR COALESCE(c.photo_url = ANY(COALESCE(p.avatar_urls, '{}'::text[])), false)
      ) AS profile
    FROM public.profile_photo_enforcement_cases c
    JOIN public.profile_photo_audits a ON a.id = c.audit_id
    JOIN public.profiles p ON p.id = c.profile_id
    LEFT JOIN public.user_notifications warning ON warning.id = a.warning_notification_id
    LEFT JOIN public.user_notifications second_warning ON second_warning.id = a.second_warning_notification_id
    WHERE c.status = 'active'
      AND (c.deadline_at > now() OR NOT (COALESCE(c.photo_url = p.photo_url, false) OR COALESCE(c.photo_url = ANY(COALESCE(p.avatar_urls, '{}'::text[])), false)))
      AND p.is_active IS TRUE
      AND p.onboarding_completed IS TRUE
      AND p.profile_status = 'completed'
      AND (p_warning_hours IS NULL OR c.warning_hours = p_warning_hours)
  )
  SELECT waiting.*, count(*) OVER () AS total_count
  FROM waiting
  ORDER BY deadline_at ASC
  LIMIT LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50)
  OFFSET (GREATEST(COALESCE(p_page, 1), 1) - 1) * LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50);
$$;

REVOKE ALL ON FUNCTION public.admin_fake_profile_waiting_queue(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_fake_profile_waiting_queue(integer, integer, integer) TO service_role;

DROP FUNCTION IF EXISTS public.admin_fake_profile_overdue_queue(integer, integer, integer);
CREATE FUNCTION public.admin_fake_profile_overdue_queue(
  p_warning_hours integer DEFAULT NULL,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 12
)
RETURNS TABLE (
  case_id uuid,
  audit_id uuid,
  profile_id uuid,
  photo_url text,
  reason text,
  celebrity_names text[],
  findings jsonb,
  warning_count integer,
  warning_hours integer,
  warned_at timestamptz,
  deadline_at timestamptz,
  warning_notification_sent_at timestamptz,
  warning_notification_read_at timestamptz,
  second_warning_notification_sent_at timestamptz,
  second_warning_notification_read_at timestamptz,
  profile jsonb,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH overdue AS (
    SELECT
      c.id AS case_id,
      a.id AS audit_id,
      c.profile_id,
      c.photo_url,
      a.reason,
      a.celebrity_names,
      a.findings,
      c.warning_count,
      c.warning_hours,
      c.warned_at,
      c.deadline_at,
      warning.created_at AS warning_notification_sent_at,
      warning.read_at AS warning_notification_read_at,
      second_warning.created_at AS second_warning_notification_sent_at,
      second_warning.read_at AS second_warning_notification_read_at,
      jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'city', p.city,
        'photo_url', p.photo_url,
        'avatar_urls', p.avatar_urls,
        'is_active', p.is_active,
        'onboarding_completed', p.onboarding_completed,
        'profile_status', p.profile_status,
        'reported_photo_present', true
      ) AS profile
    FROM public.profile_photo_enforcement_cases c
    JOIN public.profile_photo_audits a ON a.id = c.audit_id
    JOIN public.profiles p ON p.id = c.profile_id
    LEFT JOIN public.user_notifications warning ON warning.id = a.warning_notification_id
    LEFT JOIN public.user_notifications second_warning ON second_warning.id = a.second_warning_notification_id
    WHERE c.status = 'active'
      AND c.deadline_at <= now()
      AND p.is_active IS TRUE
      AND p.onboarding_completed IS TRUE
      AND p.profile_status = 'completed'
      AND (COALESCE(c.photo_url = p.photo_url, false) OR COALESCE(c.photo_url = ANY(COALESCE(p.avatar_urls, '{}'::text[])), false))
      AND (p_warning_hours IS NULL OR c.warning_hours = p_warning_hours)
  )
  SELECT overdue.*, count(*) OVER () AS total_count
  FROM overdue
  ORDER BY deadline_at ASC
  LIMIT LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50)
  OFFSET (GREATEST(COALESCE(p_page, 1), 1) - 1) * LEAST(GREATEST(COALESCE(p_page_size, 12), 1), 50);
$$;

REVOKE ALL ON FUNCTION public.admin_fake_profile_overdue_queue(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_fake_profile_overdue_queue(integer, integer, integer) TO service_role;
