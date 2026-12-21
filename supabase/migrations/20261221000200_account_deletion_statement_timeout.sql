-- Full account erasure must inspect and remove related records and audit
-- snapshots in one transaction. The default PostgREST statement timeout is
-- too short for this purge on production-sized data, leaving the account
-- locked after its storage objects have already been removed. Bound the
-- procedure at two minutes; the API route allows three minutes for overhead.
ALTER FUNCTION public.admin_delete_user_account(uuid, uuid)
  SET statement_timeout = '120s';
