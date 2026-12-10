-- Golden applicants can be matched with one another without having ARAS accounts.
ALTER TABLE public.golden_requests
  ADD COLUMN IF NOT EXISTS suggested_golden_request_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'golden_requests_suggested_golden_request_id_fkey'
      AND conrelid = 'public.golden_requests'::regclass
  ) THEN
    ALTER TABLE public.golden_requests
      ADD CONSTRAINT golden_requests_suggested_golden_request_id_fkey
      FOREIGN KEY (suggested_golden_request_id)
      REFERENCES public.golden_requests(id)
      ON DELETE SET NULL;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS golden_requests_suggested_golden_request_idx
  ON public.golden_requests (suggested_golden_request_id)
  WHERE suggested_golden_request_id IS NOT NULL;
