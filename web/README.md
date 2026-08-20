# Thế Giới Của Loài Bò — web app

Cloud rewrite of the ÔnThi prototype (`onthi-prototype.html` at the repo
root). See `../PRD_OnThi_Web.md` for the full spec and `../SUMMARY.md` for
what the original single-file prototype does.

## Setup you need to do yourself

Three things below require your own accounts/credentials — I can't create
these for you. Everything else in this repo is ready to go once you have
them.

### 1. A Supabase project

1. Create a project at [supabase.com](https://supabase.com) (free tier is fine to start).
2. In **Project Settings → API**, copy the **Project URL** and **anon public** key.
3. Copy `.env.example` to `.env.local` and paste those two values in.
4. Open the **SQL Editor** and run each file in `supabase/migrations/`, in filename order:
   - `20260816000000_initial_schema.sql` — core tables + RLS
   - `20260816000100_bank_sources_storage.sql` — Storage bucket for raw uploads
   - `20260816000200_grants.sql` — table-level GRANTs for the `authenticated`
     role. **Don't skip this one** — most Supabase projects have these
     pre-configured via default privileges, but if yours doesn't, every
     query fails with `permission denied for table X` even though RLS
     policies exist. RLS narrows *rows*; it doesn't substitute for the
     base GRANT.

   (Once the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
   is installed and linked, `supabase db push` runs all of these at once.)

### 2. Google OAuth (Supabase Auth)

The PRD requires Google-only login (§4.1) — no email/password.

1. In the [Google Cloud Console](https://console.cloud.google.com/), configure
   the OAuth consent screen (required before you can create credentials),
   then create an OAuth 2.0 Client ID (type: Web application).
2. **Authorized JavaScript origins**: `https://<your-project-ref>.supabase.co`
   (bare origin, no path — Google rejects a path here).
3. **Authorized redirect URIs**: `https://<your-project-ref>.supabase.co/auth/v1/callback`
   (this is Supabase's callback, not this app's — the flow goes
   browser → Google → Supabase → back to this app's `/auth/callback`).
4. In the Supabase dashboard: **Authentication → Providers → Google**, enable
   it, paste in the Client ID/Secret from step 1.
5. **Authentication → URL Configuration → Redirect URLs**: add
   `http://localhost:3000/**` (and your production domain later) — easy to
   miss, and without it Supabase refuses to hand back to the app after
   Google succeeds.
6. Leave "skip nonce checks" **off** — this app uses the standard
   server-side redirect flow (`signInWithOAuth`), which fully supports
   nonce checking. Skipping it is only for native ID-token flows we don't use.

### 3. `extract-bank-text` Edge Function (needed for .docx/.pdf import)

`.txt`/`.json` import works without this. `.docx`/`.pdf` import calls this
function to pull raw text out of the file before you reshape it into the
bank format — until it's deployed, uploading a `.docx`/`.pdf` will fail.

1. Install the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
   if you haven't already, then from `web/`:
   ```bash
   supabase login
   supabase link --project-ref <your-project-ref>
   supabase functions deploy extract-bank-text
   ```
2. No secrets to configure for this one — it doesn't call Gemini or any
   other external API, just Mammoth (docx) and unpdf (PDF text layer).
3. It relies on Supabase's platform-level JWT verification (on by default)
   to reject unauthenticated requests — nothing extra needed for that.
4. Known limitation (intentional, this phase): scanned/image-only PDFs and
   plain images aren't supported — there's no OCR here. Extraction returns
   an error in that case rather than saving garbage. OCR is planned to land
   alongside the Gemini integration later, since it's the same kind of
   external call.

### 4. `structure-bank-text` Edge Function (AI fallback for messy imports)

The free regex-based cleanup (`normalizeExtractedText`) only recognizes
patterns it's been explicitly coded for (English/Vietnamese answer markers,
a few numbering styles, etc.) — it can't generalize to arbitrary formats.
When a file still has parse errors after that pass, the import screen shows
a **"Structure with AI"** button that sends the raw text to Gemini instead,
which understands arbitrary phrasing/numbering/language rather than
pattern-matching it. This only extracts what's already in the source
(question, options, the answer as written) — it never invents an answer.

Uses Gemini here (not Claude) since that's what's already paid for and
working — an Anthropic API key needs its own separate billing setup from a
Claude Pro subscription, which isn't set up yet. PRD §7 allows Claude for
parsing/structuring tasks like this one, so this can move over later if
Anthropic API billing gets set up.

1. Get a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Set it as a secret on your Supabase project (from `web/`, after `supabase link`):
   ```bash
   supabase secrets set GEMINI_API_KEY=<your-key>
   ```
3. Deploy the function:
   ```bash
   supabase functions deploy structure-bank-text
   ```
4. Nothing else to configure — `.txt`/`.json`/`.docx`/`.pdf` import all work
   without this button ever being clicked; it only activates on request,
   for files the free pass couldn't fully clean up.

## Running locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## What's built (see `../PRD_OnThi_Web.md` §9 for the full phase order)

- **Auth**: Google sign-in, OAuth callback, sign-out, route protection
  (`src/proxy.ts` redirects signed-out requests to `/login`).
- **Library** (`/`): Term → Subject → Bank tree, add/delete term, add/delete
  subject, three-action subject cards (PRD §4.2).
- **Import** (`/import`): `.txt`/`.json` parse client-side immediately;
  `.docx`/`.pdf` go through `extract-bank-text` then an editable
  "confirm & fix" box before parsing — same parser and preview either way.
  A free regex pass (`normalizeExtractedText`) cleans up common formatting
  (missing line breaks, Vietnamese answer markers, page-number noise)
  automatically; a "Structure with AI" fallback (`structure-bank-text`,
  Gemini) handles whatever that pass can't. Assumes the source already has
  a full answer key (PRD §4.4's missing-answer flow — Gemini *generating*
  an answer that isn't in the source — is a later phase).
- **Test flow** (`/subjects/[id]/setup`): setup → live test → results as one
  client-side state machine, so an abandoned test loses progress by
  construction (PRD §4.7) — nothing to remember not to persist.
- DB schema + RLS for `profiles`/`terms`/`subjects`/`banks`/`questions`/`options`.
  `bank_shares` (PRD §6) isn't created yet — that's Phase 5, and until it
  exists every table's RLS is owner-only.
- Global styling: Arial everywhere per PRD §5, `<sup>`/`<sub>` convention
  for math notation documented in `globals.css`.

## Not built yet

- Image/scanned-PDF import (OCR), and visual-highlight answer detection
  (PRD §4.4.2) — both planned alongside deeper Gemini integration
- Answer authoring screen + AI (Gemini) *generation* flow for banks without
  any answer in the source at all (PRD §4.4) — distinct from the
  `structure-bank-text` fallback above, which only extracts answers already
  present in the text
- Generating a full question set from unstructured theory content (PRD §4.4.1)
- Sharing (`bank_shares`, request/accept/revoke, scoped RLS) — PRD §4.5
