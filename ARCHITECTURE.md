# Architecture — what every file does and how they connect

A map of this repository: what each file is for, why it exists, and which
other files it talks to.

If you read nothing else, read [The mental model](#the-mental-model) and
[The four flows](#the-four-flows). The per-file tables are reference material
— look things up as needed rather than reading top to bottom.

---

## The mental model

This repo holds **two versions of the same app**:

| | Prototype | Web app |
|---|---|---|
| **Where** | `onthi-prototype.html` | `web/` |
| **What** | One 2,344-line HTML file | Next.js + Supabase |
| **Storage** | Browser localStorage | Postgres in the cloud |
| **Users** | One person, one browser | Many people, each with a private library |
| **Status** | Reference / still works | The real build |

The prototype is kept as a **working reference**, not dead code. When you
wonder "how did the timer behave?" or "how did shuffling work?", the answer
is in there — most `web/` files name the prototype function they were ported
from in their header comment.

The web app has four layers. Data flows down, results flow back up:

```mermaid
flowchart TD
    B["<b>Browser</b><br/>React components — clicks, forms, local UI state"]
    S["<b>Next.js server</b><br/>Server Components read data · Server Actions write it"]
    D["<b>Supabase Postgres</b><br/>Tables + RLS — the database enforces who owns what"]
    E["<b>Edge Functions</b> (Deno)<br/>Heavy/secret work: file parsing, Gemini calls"]

    B -->|"Server Action call"| S
    S -->|"SQL over HTTPS"| D
    B -->|"functions.invoke()"| E
    E -->|"service-role key"| D
    S -.->|"rendered HTML"| B
```

**The one rule that explains most of the code:** the database decides who can
see what, not the app. Every table has Row Level Security, so a query returns
only the signed-in user's rows *even if the app forgets to filter*. This is why
you'll see queries with no `where owner_id = ...` — it would be redundant.

---

## Directory map

```
Web-practice-test/
├── PRD_OnThi_Web.md            ← the spec: what to build and why
├── BANK_FORMAT.md              ← the .txt question-bank file format
├── SUMMARY.md                  ← describes the prototype
├── onthi-prototype.html        ← the original single-file app
├── Practice-test-collection/   ← real question banks (test data)
└── web/                        ← the actual application
    ├── src/
    │   ├── proxy.ts            ← runs on EVERY request (auth gate)
    │   ├── app/                ← routing: URLs → pages
    │   ├── components/         ← the interactive UI
    │   └── lib/                ← logic with no UI attached
    └── supabase/
        ├── migrations/         ← database schema (SQL)
        └── functions/          ← Edge Functions (Deno/TypeScript)
```

**Two naming conventions worth knowing up front:**

- In `app/`, **folder names become URLs**. `app/subjects/[subjectId]/setup/page.tsx`
  serves `/subjects/abc-123/setup`. Square brackets mean "this part varies".
- A file with `"use client"` at the top runs in the **browser** (can use state,
  clicks, `window`). Without it, it runs on the **server** (can read the
  database directly, but has no interactivity). This split drives most of the
  file organization below.

---

## The four flows

### 1. Signing in

Google is the only login method. Everything is private by default.

```mermaid
sequenceDiagram
    participant U as User
    participant P as proxy.ts
    participant L as login/page.tsx
    participant G as Google
    participant C as auth/callback

    U->>P: opens any page
    P->>P: no session?
    P-->>L: redirect to /login
    U->>L: clicks "Sign in with Google"
    L->>G: OAuth redirect
    G->>C: returns with ?code=...
    C->>C: exchangeCodeForSession(code)
    C-->>U: redirect to / (now signed in)
```

`proxy.ts` is the gate. It runs before every page and does two jobs:
**refreshes the session** (tokens expire; Server Components can't write
cookies, so without this you'd be silently logged out mid-use) and
**blocks unauthenticated access** to anything except `/login` and `/auth/*`.

### 2. The library (home page)

```
page.tsx ──getLibrary()──> Postgres
   │                          Term → Subject → Bank tree
   └──> LibraryView (client)
          ├── InlineAddForm ──> addTerm / addSubject ──┐
          └── SubjectCard   ──> deleteSubject ─────────┤
                                                        ↓
                                              revalidatePath("/")
                                                        ↓
                                        page re-fetches, UI updates
```

The pattern here repeats throughout: **a Server Component fetches, a Client
Component interacts.** The page reads data on the server (fast, no loading
spinner), then hands it to `LibraryView`, which needs browser state to track
which inline form is open. Mutations call Server Actions, which end with
`revalidatePath("/")` to tell Next.js "re-run the page query".

### 3. Importing a question bank

The most involved flow — four possible paths depending on the file type.

```mermaid
flowchart TD
    F["User picks a file"] --> T{"File type?"}
    T -->|".txt / .json"| P1["parse-bank.ts<br/>parses instantly in the browser"]
    T -->|".docx / .pdf"| E["<b>extract-bank-text</b> Edge Function<br/>pulls out text + images"]
    E --> N["normalizeExtractedText()<br/>free regex cleanup"]
    N --> P2{"Parsed cleanly?"}
    P2 -->|"yes"| PRE
    P2 -->|"no"| AI["<b>structure-bank-text</b> Edge Function<br/>Gemini reads the messy text"]
    AI --> PRE
    P1 --> PRE["<b>Confirm &amp; Fix</b><br/>editable text + preview table"]
    PRE --> C["confirmImport() Server Action"]
    C --> ST["Storage: original file kept"]
    C --> DB["Postgres: bank + questions + options"]
```

Why so many steps? A `.txt` bank already has the structure the app needs
(`Q1.` / `A.` / `ANSWER:`). A Word or PDF file doesn't — it's just prose. So:

1. **Extract** the raw text server-side (the parsing libraries are too heavy
   for the browser, and PDFs need real work to read).
2. **Normalize** with regex — free and instant, handles the common cases.
3. **Only if that fails**, ask Gemini — costs quota, so it's a fallback, not
   the default.
4. **Always** show the result in an editable box before saving. Both the regex
   and the AI can misread a question, and this is the last point where a human
   can fix it.

**Images** travel as `IMAGE: <data-uri>` lines inside that text. Word images
are placed automatically (Word records where they sit); PDF images can't be
placed reliably, so they appear as thumbnails with a "Copy IMAGE: line" button
to paste manually. Before any Gemini call, image data is swapped for a short
`[[IMG_0]]` token and swapped back afterwards — the real data never leaves the
browser.

### 4. Taking a test

```
setup/page.tsx ──getSubjectWithBanks()──> subject + its banks
      └──> TestFlow  (the state machine — owns which screen shows)
             ├── SetupView    "how many questions? timer?"
             │      └── getBankQuestionsForTest() ──> Postgres
             │             └── buildSession()  shuffle + relabel options
             ├── SessionView  the live test
             │      └── scoreSession()  on submit
             └── ResultsView  score + per-question review
```

`TestFlow` mirrors the prototype's single `State` object with a `view` field.
**Nothing is saved until submit** — refreshing mid-test loses your answers, by
design (PRD §4.7).

---

## File reference

### Repo root — docs and reference

| File | Purpose | Connects to |
|---|---|---|
| `PRD_OnThi_Web.md` | The spec. Numbered sections (§4.1 auth, §4.3 import, §5 conventions, §6 data model) that code comments cite directly | Referenced by nearly every source file's header |
| `BANK_FORMAT.md` | The `.txt` bank format: `Q1.` / `A.` / `ANSWER:` / `EXPLAIN:` / `IMAGE:` | `parse-bank.ts` implements exactly this |
| `SUMMARY.md` | Describes the prototype and its file layout | Companion to `onthi-prototype.html` |
| `onthi-prototype.html` | The original app, self-contained and still runnable | Source of the ported logic in `test-session.ts`, `parse-bank.ts`, the test views |
| `Practice-test-collection/` | Real banks: `.txt` files, source PDFs, screenshots | Test material for the import flow |
| `.claude/launch.json` | Dev helper for serving the prototype locally | Tooling only; not part of the app |

### `web/` — configuration

| File | Purpose | Notes |
|---|---|---|
| `package.json` | Dependencies and scripts (`dev`, `build`, `lint`) | Deliberately small: Next, React, two Supabase packages, and `katex` for math rendering |
| `next.config.ts` | Next.js config | Raises the Server Action body limit to 20MB — the default 1MB rejects any real PDF upload |
| `tsconfig.json` | TypeScript settings | `strict: true`; sets the `@/*` → `src/*` import alias |
| `eslint.config.mjs` | Lint rules | |
| `postcss.config.mjs` | Wires Tailwind 4 into the build | |
| `README.md` | Project overview and setup steps | |
| `AGENTS.md` / `CLAUDE.md` | Auto-written by `next dev`; tells AI tools to read the local Next.js docs before writing code | Regenerated automatically — commit rather than delete |
| `public/` | Static assets from the scaffold | Unused by app code |
| `src/app/favicon.ico` | The browser-tab icon | Picked up automatically by its filename |

### `web/src/app/` — routing

Every `page.tsx` is a **Server Component**: it runs on the server, fetches
data, and renders. Interactivity is delegated to `components/`.

| File | URL | Purpose |
|---|---|---|
| `proxy.ts` *(in `src/`)* | — | Runs on every request: refreshes the session, redirects signed-out users to `/login`. Named `proxy` because Next.js 16 renamed `middleware` |
| `layout.tsx` | all | The HTML shell wrapping every page; renders `SiteHeader`. Loads and self-hosts Baloo 2 (display only) via `next/font`; body text is Arial |
| `globals.css` | all | Design tokens, the font stack and its fallback chain, the `<sup>/<sub>` and KaTeX rules, mascot animation |
| `page.tsx` | `/` | The library. Calls `getLibrary()`, renders `LibraryView` |
| `login/page.tsx` | `/login` | The only page reachable when signed out. Starts Google OAuth |
| `auth/callback/route.ts` | `/auth/callback` | Where Google returns; exchanges the code for a real session |
| `auth/signout/route.ts` | `/auth/signout` | Sign-out. POST-only, so a prefetch can't log you out |
| `import/page.tsx` | `/import` | Loads the subject picker, renders `ImportView` |
| `subjects/[subjectId]/setup/page.tsx` | `/subjects/<id>/setup` | Loads a subject and its banks, renders `TestFlow` |
| `actions.ts` | — | Server Actions for the library: `addTerm`, `deleteTerm`, `addSubject`, `deleteSubject`, `deleteBank`, `renameBank` |
| `import/actions.ts` | — | `confirmImport()` — the only writer of banks/questions/options. Also archives the original file to Storage |
| `subjects/[subjectId]/test-actions.ts` | — | `getBankQuestionsForTest()` — loads a full bank when a test starts |

> **What is a Server Action?** A function marked `"use server"` that a browser
> component can call directly, like a normal function. Next.js turns it into an
> HTTP request behind the scenes. It's how the UI writes to the database without
> a hand-written API.

### `web/src/components/` — the UI

| File | Purpose | Talks to |
|---|---|---|
| `site-header.tsx` | App name, current user, sign-out. Server Component, so no empty-header flash. Renders nothing when signed out | `supabase/server.ts` |
| `math-notation.ts` *(in `lib/`)* | The one definition of what counts as a maths span, shared by the renderer and the checker so they can't drift apart | `math-text.tsx`, `math-warnings.ts` |
| `math-autofix.ts` *(in `lib/`)* | Proposes the LaTeX for you. Splits rewrites into mechanical (only the spelling changes — bulk-appliable) and guesses (reconstructing what extraction destroyed — one at a time, never in bulk). Never applies anything itself | `import/math-fix-suggestions.tsx` |
| `math-warnings.ts` *(in `lib/`)* | Flags questions whose maths looks damaged by extraction. Never edits anything — the information a repair would need is already gone, so guessing would silently change what a question means | `import-view.tsx` |
| `import/math-fix-suggestions.tsx` | The "write maths for me" panel: mechanical fixes behind one button, guesses individually with their reasoning | `math-autofix.ts`, `math-text.tsx` |
| `import/math-cheatsheet.tsx` | Collapsible notation reference under the Confirm & Fix editor, each pattern rendered by the same component the live test uses | `math-text.tsx` |
| `math-text.tsx` | Renders bank text in three notations: `<sup>`/`<sub>` as real superscript/subscript, LaTeX between dollars via **KaTeX** (`$\frac{\pi}{2}$`), and everything else as literal text. The only place the app injects HTML — and only KaTeX's own output, never bank content | Used by `session-view`, `results-view`, `import-view`; `katex` |
| **library/** | | |
| `library-view.tsx` | The home page body: terms, subjects, add/delete controls | `app/actions.ts`, `subject-card`, `inline-add-form` |
| `subject-card.tsx` | One subject: Take test · Import bank · Delete | `app/actions.ts` |
| `inline-add-form.tsx` | Shared "type a name, confirm/cancel" widget | Used twice by `library-view` |
| **import/** | | |
| `import-view.tsx` | The whole import screen: file picker, extraction, AI fallback, image thumbnails, editable text, preview, confirm | `parse-bank.ts`, both Edge Functions, `import/actions.ts` |
| **test/** | | |
| `test-flow.tsx` | State machine: setup → live test → results | Owns the other three views |
| `setup-view.tsx` | Question count, timer, bank switching, bank rename/delete | `app/actions.ts` |
| `session-view.tsx` | The live test: question, options, timer, flags, navigator | `test-session.ts`, `math-text` |
| `results-view.tsx` | Score, pass/fail, per-question review | `test-session.ts`, `math-text` |

### `web/src/lib/` — logic without UI

This is where the thinking lives. These files have no JSX and are the easiest
to reason about (and would be the easiest to unit-test).

| File | Purpose | Why it's separate |
|---|---|---|
| `types.ts` | Shared shapes: `Term`, `Subject`, `Bank` mirror DB columns in `snake_case` so query results drop straight in with no transform; `DraftQuestion` is the parser's in-progress shape, before anything is saved | Used by every layer |
| `parse-bank.ts` | **The format engine.** `parseTextBank`, `parseJsonBank`, `normalizeExtractedText`, `toCanonicalText`, `stripImageData`, `restoreImageData` | Pure text-in/text-out. Implements `BANK_FORMAT.md` |
| `test-session.ts` | `buildSession` (shuffle + relabel), `scoreSession`, `fmtTime` | Pure functions, no I/O — ported from the prototype |
| `data/library.ts` | Read queries: `getLibrary`, `getSubjectsAndTerms`, `getSubjectWithBanks` | Plain async functions, not Server Actions — nothing here writes |
| `run-action.ts` | Wraps a Server Action call so a thrown error shows an alert | Without it, failures were silent: the UI just didn't update |
| `supabase/client.ts` | Supabase client for the **browser** | |
| `supabase/server.ts` | Supabase client for the **server** (reads cookies) | |
| `supabase/middleware.ts` | Session refresh + route protection | Called by `proxy.ts` |

> **Why three Supabase clients?** Each runtime reaches cookies differently. The
> browser has `document.cookie`; a Server Component can read cookies but not
> write them; middleware can do both. Using the wrong one silently breaks
> sessions, so they're kept as three explicit files.

### `web/supabase/migrations/` — the database

SQL files applied in filename order via `supabase db push`. Never edit an
applied migration; add a new one.

| File | Creates |
|---|---|
| `20260816000000_initial_schema.sql` | Tables `profiles`, `terms`, `subjects`, `banks`, `questions`, `options` + all RLS policies. Sharing (`bank_shares`) is deliberately deferred to a later phase |
| `20260816000100_bank_sources_storage.sql` | The `bank-sources` Storage bucket for original uploads, scoped by owner |
| `20260816000200_grants.sql` | Table-level `GRANT`s for the `authenticated` role. **RLS alone isn't enough** — Postgres checks grants first, and without these every query fails with "permission denied" no matter how permissive the policy |
| `20260817000000_ai_usage_events.sql` | Usage log backing the Gemini rate limiter. No grants to `anon`/`authenticated` on purpose — only the Edge Function (service-role) touches it |

**The data model:**

```
Term ──< Subject ──< Bank ──< Question ──< Option
"Fall 2026"  "MAD101"   "FE Practice"  stem+image   label + is_correct
```

Each level belongs to exactly one parent, and everything traces back to one
owner. Deleting a parent cascades to its children.

### `web/supabase/functions/` — Edge Functions

Deno TypeScript deployed separately from the web app
(`supabase functions deploy <name>`). Used for work that can't happen in the
browser: heavy parsing libraries, and anything needing a secret API key.

| File | Purpose | Key details |
|---|---|---|
| `extract-bank-text/index.ts` | `.docx`/`.pdf` → plain text + images | Mammoth for Word, pdf.js for PDF, plus a hand-written PNG encoder. No OCR: a scanned PDF returns no text and is rejected rather than saved as garbage |
| `read-bank-pdf/index.ts` | **Sends the PDF itself to Gemini** and gets back questions with real LaTeX maths. The only path that recovers fractions, roots and nuclides, because it reads the page rather than the flattened text | Chosen at import time when the owner says the paper has formulas; page ranges run concurrently; thinking budget capped |
| `structure-bank-text/index.ts` | Messy text → structured questions, via Gemini | Splits long documents into chunks run concurrently, enforces three free-tier rate limits before spending any call |

> **Why these can't run in the browser:** `extract-bank-text` uses parsing
> libraries far too heavy to ship to a phone. `structure-bank-text` holds the
> Gemini API key — putting that in browser code would publish it to the world.

---

## How it all connects

Arrows point from caller to callee.

```mermaid
flowchart LR
    subgraph browser["Browser"]
        LV["library-view"]
        IV["import-view"]
        TF["test-flow"]
        MT["math-text"]
    end

    subgraph server["Next.js server"]
        PG["page.tsx files"]
        AC["actions.ts"]
        IA["import/actions.ts"]
        TA["test-actions.ts"]
        DL["data/library.ts"]
    end

    subgraph pure["Pure logic"]
        PB["parse-bank.ts"]
        TS["test-session.ts"]
    end

    subgraph cloud["Supabase"]
        DB[("Postgres<br/>+ RLS")]
        STG[("Storage")]
        EF1["extract-bank-text"]
        EF2["structure-bank-text"]
    end

    PG --> DL --> DB
    PG --> LV & IV & TF
    LV --> AC --> DB
    IV --> PB
    IV --> EF1
    IV --> EF2 --> GM["Gemini API"]
    IV --> IA --> DB & STG
    TF --> TA --> DB
    TF --> TS
    TF --> MT
    EF2 --> DB
```

**Files most things depend on** — change these carefully:

| File | Why it's load-bearing |
|---|---|
| `lib/types.ts` | Every layer uses these shapes |
| `lib/parse-bank.ts` | The bank format itself; import breaks if this breaks |
| `lib/supabase/*.ts` | Every database call goes through one of them |
| `proxy.ts` | Every request passes through it |
| `migrations/…_initial_schema.sql` | Defines both the tables and who may read them |

---

## Conventions and traps

Things that are easy to get wrong here, most of them learned the hard way.

**Every file starts with a comment explaining *why* it exists**, not just what
it does — usually citing the PRD section it implements. Keep this up; it's the
fastest way back into unfamiliar code.

**Supabase never throws — it returns `{ data, error }`.** Ignoring `error`
makes failures invisible: the action "succeeds" while nothing happened. Always
check and throw. `run-action.ts` exists so those throws reach the user.

**RLS needs GRANTs too.** A perfect policy still fails with "permission denied"
without a table-level `GRANT` first. That's what the grants migration is for.

**The database is the security boundary, not the UI.** Hiding a button doesn't
protect anything; the RLS policy does.

**Nothing is saved mid-test.** Deliberate (PRD §4.7) — don't "fix" it without
changing the spec.

**Images are just text.** An `IMAGE: <data-uri>` line in the bank text is the
whole mechanism. That's why images survive editing, re-parsing, and the AI
round-trip — they ride along inside the text everything else already handles.

**Gemini is a fallback, not the default.** It runs only when regex parsing
fails. The free tier is enforced by three caps checked *before* any call is
spent. Keep it that way — a "just always use AI" change would blow the quota.

**Edge Function limits are real and unforgiving.** A request gets roughly 150
seconds and limited memory; exceeding either kills the worker with **no error
message and no logs** — the client just sees a bare non-2xx. If an Edge
Function fails mysteriously, suspect a timeout or memory before suspecting your
code's logic. Check `function_edge_logs` for the status: `546` means the worker
was killed, `504` means it timed out.

---

## Where to start for a common change

| Goal | Start here |
|---|---|
| Change how a bank file is parsed | `lib/parse-bank.ts` (+ `BANK_FORMAT.md`) |
| Change the test experience | `components/test/session-view.tsx` |
| Change scoring or shuffling | `lib/test-session.ts` |
| Add a database column | New file in `supabase/migrations/`, then `lib/types.ts` |
| Change what the library shows | `lib/data/library.ts` + `components/library/` |
| Change PDF/Word extraction | `supabase/functions/extract-bank-text/` |
| Change the AI prompt or limits | `supabase/functions/structure-bank-text/` |
| Change who can see what | The RLS policies in the schema migration |
