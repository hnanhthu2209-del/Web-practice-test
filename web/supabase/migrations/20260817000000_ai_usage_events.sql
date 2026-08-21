-- Backs the shared rate limiter for structure-bank-text (the Gemini
-- "Structure with AI" import fallback). One GEMINI_API_KEY is shared
-- across every user of the app, so quota exposure scales with total app
-- usage, not any one user's — this table is what lets the Edge Function
-- check "how many calls has anyone made in the last minute/today" and
-- "how many has THIS user made today" before spending a Gemini call.
--
-- No RLS policies granted to anon/authenticated on purpose — only the
-- Edge Function (via the service-role key, which bypasses RLS) reads or
-- writes this table. A client trying to read/insert directly gets
-- "permission denied," same failure mode as any other un-granted table.
create table public.ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.ai_usage_events enable row level security;

-- Supports the "count in the last minute" and "count today" queries
-- without a sequential scan as this table grows.
create index ai_usage_events_created_at_idx on public.ai_usage_events (created_at);
create index ai_usage_events_user_created_idx on public.ai_usage_events (user_id, created_at);
