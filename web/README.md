# Thế Giới Của Loài Bò — web app

Cloud rewrite of the ÔnThi prototype (`onthi-prototype.html` at the repo
root). See `../PRD_OnThi_Web.md` for the full spec and `../SUMMARY.md` for
what the original single-file prototype does.

This is the Phase 1 scaffold (PRD §9, step 1): Next.js app, Supabase client
wiring, and the DB schema/RLS for `profiles`/`subjects`/`banks`/`questions`/
`options`. No pages, auth UI, or ported import/test-taking logic yet.

## Prerequisites you need to set up yourself

Two things below require your own accounts/credentials — I can't create
these for you. Everything else in this repo is ready to go once you have
them.

### 1. A Supabase project

1. Create a project at [supabase.com](https://supabase.com) (free tier is fine to start).
2. In **Project Settings → API**, copy the **Project URL** and **anon public** key.
3. Copy `.env.example` to `.env.local` and paste those two values in.
4. Open the **SQL Editor** in the Supabase dashboard, paste the contents of
   `supabase/migrations/20260816000000_initial_schema.sql`, and run it. (Once
   the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
   is installed you can instead run `supabase link` + `supabase db push` —
   the migrations folder is already laid out for that.)

### 2. Google OAuth (Supabase Auth)

The PRD requires Google-only login (§4.1) — no email/password.

1. In the [Google Cloud Console](https://console.cloud.google.com/), create
   an OAuth 2.0 Client ID (type: Web application).
2. Add your Supabase project's callback URL as an authorized redirect URI:
   `https://<your-project-ref>.supabase.co/auth/v1/callback`.
3. In the Supabase dashboard, go to **Authentication → Providers → Google**,
   enable it, and paste in the Client ID and Client Secret from step 1.
4. No changes needed in this codebase for this step — `src/lib/supabase/client.ts`
   and `server.ts` work with whatever providers are enabled in the dashboard.
   The actual "Sign in with Google" button/flow is a later scaffold step
   (not built yet).

## Running locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Until the auth/library
UI is built, you'll just see a placeholder page confirming the app boots.

## What's already wired up

- `src/lib/supabase/client.ts` — browser Supabase client (Client Components).
- `src/lib/supabase/server.ts` — server Supabase client (Server Components,
  Route Handlers, Server Actions).
- `src/proxy.ts` + `src/lib/supabase/middleware.ts` — keeps the auth session
  refreshed on every request (Next.js 16 renamed the `middleware.ts`
  convention to `proxy.ts`; the function itself is unchanged).
- `supabase/migrations/` — the DB schema. `bank_shares` (PRD §6) is
  intentionally not created yet — it's Phase 5 (sharing), and until it
  exists every table's RLS is owner-only.
- Global styling: Arial everywhere per PRD §5, with a comment in
  `globals.css` on the `<sup>`/`<sub>` convention for math notation.

## Not built yet (see `../PRD_OnThi_Web.md` §9 for the full order)

- Google sign-in UI / auth-gated routes
- Subject/bank library screens, porting the prototype's import parser and
  test-taking UI
- Expanded import (docx/PDF/image → text extraction)
- Answer authoring screen + AI (Gemini) generation flow
- Sharing (`bank_shares`, request/accept/revoke, scoped RLS)
