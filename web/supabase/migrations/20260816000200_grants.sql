-- Base table-level GRANTs for the authenticated role. RLS policies (see
-- the initial-schema migration) narrow which *rows* a query can touch, but
-- Postgres requires a plain GRANT before it even gets to evaluating RLS —
-- without this, every query fails with "permission denied for table X"
-- regardless of how permissive the RLS policy is. Most Supabase projects
-- have this pre-configured via default privileges at provisioning time;
-- this migration exists because that apparently didn't happen here.
grant usage on schema public to authenticated;

grant select, insert, update, delete on
  public.profiles,
  public.terms,
  public.subjects,
  public.banks,
  public.questions,
  public.options
to authenticated;
