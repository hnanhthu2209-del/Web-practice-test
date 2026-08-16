-- Phase 1 schema (PRD_OnThi_Web.md §6, §9 step 1): the multi-tenant core that
-- everything else in the cloud rewrite sits on top of — one private library
-- (Term -> Subject -> Bank -> Question -> Option) per signed-in user.
--
-- `bank_shares` is deliberately NOT created here. Per the PRD's build order,
-- sharing is Phase 5, and until it exists every row below can only ever be
-- read/written by its owner — so RLS here is "owner only", full stop. When
-- Phase 5 adds bank_shares, the SELECT policies on banks/questions/options
-- will need a new migration to OR in "accepted share + bank.status='ready'".
--
-- Run this against a fresh Supabase project's SQL editor, or via
-- `supabase db push` once the project is linked with the Supabase CLI.

create extension if not exists pgcrypto;

-- === profiles ================================================================
-- One row per Google-authenticated user (PRD §4.1). Created automatically by
-- the trigger below the first time someone signs in — the app never inserts
-- into this table directly.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  email text,
  avatar_url text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Populates profiles on first Google sign-in (PRD §4.1: "On first login, a
-- profiles row is created"). security definer so it can write to public.profiles
-- despite running from a trigger on auth.users, which the client can't touch.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, email, avatar_url)
  values (
    new.id,
    new.raw_user_meta_data ->> 'full_name',
    new.email,
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- === terms ====================================================================
-- A user-defined grouping like "Term 1" or "Summer 2026" (prototype's
-- State.terms). Kept as its own table, not a text column on subjects,
-- because the prototype lets a term exist with zero subjects in it (added
-- ahead of time, or emptied out by deleting its last subject) — a free-text
-- field on subjects couldn't represent that.
create table public.terms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

alter table public.terms enable row level security;

create policy "terms_all_own"
  on public.terms for all
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- === subjects =================================================================
-- Term -> Subject grouping from the prototype (SUMMARY.md), e.g.
-- term = "First_sem", name = "MAD101". Private to its owner.
create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  term_id uuid not null references public.terms (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

alter table public.subjects enable row level security;

create policy "subjects_all_own"
  on public.subjects for all
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- === banks =====================================================================
-- A user-named collection of questions imported from one source file
-- (PRD §4.3). `status` drives the sharing gate in Phase 5 — only 'ready'
-- banks will ever be shareable. The state machine (draft -> ai_pending ->
-- owner_reviewing -> ready) is recomputed by app logic in later phases, not
-- set directly by client code.
create table public.banks (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete cascade,
  name text not null,
  status text not null default 'draft'
    check (status in ('draft', 'ai_pending', 'owner_reviewing', 'ready')),
  -- Supabase Storage path to the originally uploaded file. Kept forever
  -- (PRD §5 Auditability) so parsing/AI generation can be redone later
  -- without asking the user to re-upload.
  source_file_path text,
  source_file_type text check (source_file_type in ('txt', 'json', 'docx', 'pdf', 'image')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.banks enable row level security;

create policy "banks_all_own"
  on public.banks for all
  using (
    exists (
      select 1 from public.subjects s
      where s.id = banks.subject_id and s.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.subjects s
      where s.id = banks.subject_id and s.owner_id = auth.uid()
    )
  );

-- === questions =================================================================
-- One row per MCQ. The pending_* / *_source / answer_confirmed_* columns
-- exist from day one (even though the AI-generation flow that populates them
-- is Phase 4) so the schema doesn't need a breaking migration later — see
-- PRD §4.4 for the full accept/edit/confirm flow these columns support.
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references public.banks (id) on delete cascade,
  order_index int not null,
  stem text not null,
  image_url text,
  explanation text,
  -- Provenance is tracked independently for the answer vs. the explanation
  -- (PRD §4.4: an owner might accept Gemini's answer but rewrite the
  -- explanation, or vice versa) — never inferred from one shared flag.
  answer_source text check (answer_source in ('human', 'ai_gemini')),
  explanation_source text check (explanation_source in ('human', 'ai_gemini')),
  -- Gemini's suggestion lands here first; nothing here is ever shown as a
  -- live answer until the owner confirms it (PRD §4.4 step 4-6).
  pending_explanation text,
  answer_confirmed_by uuid references public.profiles (id),
  answer_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (bank_id, order_index)
);

alter table public.questions enable row level security;

create policy "questions_all_own"
  on public.questions for all
  using (
    exists (
      select 1 from public.banks b
      join public.subjects s on s.id = b.subject_id
      where b.id = questions.bank_id and s.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.banks b
      join public.subjects s on s.id = b.subject_id
      where b.id = questions.bank_id and s.owner_id = auth.uid()
    )
  );

-- === options ====================================================================
create table public.options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  order_index int not null,
  label text not null,
  is_correct boolean,
  created_at timestamptz not null default now(),
  unique (question_id, order_index)
);

-- Hard rule from PRD §4.4: "every question has exactly one correct answer...
-- enforced at the database level via a partial unique index, not just in the
-- UI." A second `is_correct = true` insert on the same question fails here
-- even if application code has a bug.
create unique index options_one_correct_per_question
  on public.options (question_id)
  where is_correct;

alter table public.options enable row level security;

create policy "options_all_own"
  on public.options for all
  using (
    exists (
      select 1 from public.questions q
      join public.banks b on b.id = q.bank_id
      join public.subjects s on s.id = b.subject_id
      where q.id = options.question_id and s.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.questions q
      join public.banks b on b.id = q.bank_id
      join public.subjects s on s.id = b.subject_id
      where q.id = options.question_id and s.owner_id = auth.uid()
    )
  );

-- Now that options exists, wire up the forward reference from questions to
-- the option Gemini/the owner is proposing as correct but hasn't confirmed
-- yet (PRD §4.4 step 4). Couldn't be declared inline above — options didn't
-- exist yet when questions was created.
alter table public.questions
  add column pending_correct_option_id uuid references public.options (id);
