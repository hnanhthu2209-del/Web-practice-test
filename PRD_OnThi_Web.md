# Thế Giới Của Loài Bò
## Product Requirements Document

**Version:** 2.0 (Cloud rewrite)
**Status:** Draft
**Base:** Evolves the single-file HTML/localStorage prototype into a shared, cloud-backed web app.

---

## 1. Background & Goal

The current version of the app (previously prototyped as "ÔnThi") is a single HTML file with question banks stored in the browser's `localStorage`. It works well for one person on one machine but cannot be shared: sending the file to someone else gives them an empty library, not your imported banks.

**Goal of this version:** turn it into a real multi-user web app, now named **"Thế Giới Của Loài Bò"**, where:
- Each user has their own private library of question banks.
- Users can post banks from richer source formats (docx, PDF, images), not just `.txt`/`.json`.
- Users can optionally use AI (Gemini) to generate missing answers and explanations for banks that don't have them.
- Users can share a *fully answered* bank with another specific user, with explicit consent from the bank owner.
- Viewers of a shared bank can take tests and review answers, but can never edit anything.

Everything else about the existing product — test-taking UX, shuffle behavior, scoring, flagging, explanation-letter remapping, math notation fidelity — carries forward unchanged in spirit, just re-hosted on real infrastructure.

---

## 2. Tech Stack

| Layer | Choice |
|---|---|
| Frontend | Next.js (React), deployed as a PWA |
| Backend / DB | Supabase (Postgres, Auth, Storage, Edge Functions, Cron) |
| Auth | Supabase Auth — **Google OAuth only**, no email/password |
| File processing | Supabase Edge Functions (docx/PDF/image text extraction) |
| AI answer generation | Google Gemini API (structured JSON output), called server-side only |
| Hosting | Vercel (or equivalent), Supabase cloud project |

Reuses the same stack and RLS-based access-control pattern already proven on the bakery-app project.

---

## 3. User Roles

There are no fixed "roles" in the DB sense — permission is entirely relative to each bank:

| Relationship to a bank | Can do |
|---|---|
| **Owner** (posted the bank) | Import, edit, trigger AI generation, confirm/edit answers & explanations, manage sharing requests, delete |
| **Shared viewer** (accepted share) | Take tests, view results, view confirmed answers/explanations | 
| **Everyone else** | No access to that bank's content at all (not even aggregate visibility beyond what the owner allows via the sharing directory, if implemented) |

There is **no crowdsourcing role** — no user other than the owner can ever contribute or alter answer/explanation content on a bank they don't own.

---

## 4. Functional Requirements

### 4.1 Authentication
- Sign in via Google only (Supabase Auth, Google provider).
- On first login, a `profiles` row is created (id = auth user id, display name, email, avatar).
- No separate password flow, no admin-created accounts (unlike the bakery app's model) — this is a self-serve public product.

### 4.2 Library structure
- Same Term → Subject → Bank hierarchy as the prototype.
- Subjects and banks are private to their owner by default.
- Each subject shows: Take test, + Import bank, Delete subject (same simplified card as prototype).
- Bank switching / bank deletion happens from the "Set up your test" screen via dropdown + Delete bank button (unchanged from prototype).

### 4.3 Importing question banks
Supported source formats (expanded from prototype's `.txt`/`.json`):
- `.txt` / `.json` — parsed with the existing plain-text/JSON parser, unchanged.
- `.docx` — text extracted via a docx-parsing library (e.g. Mammoth) in an Edge Function.
- `.pdf` — text extracted directly; if the PDF is scanned/image-based, falls back to OCR.
- Images (`.png`/`.jpg` etc.) — processed via OCR.

**Import flow (all formats):**
1. Raw file uploaded to Supabase Storage (kept for audit/reprocessing — never discarded after import).
2. Edge Function extracts raw text (direct parse or OCR as needed).
3. Text is run through the existing heuristic parser where the structure matches the known format; otherwise the user is dropped into a manual "confirm & fix" preview screen (pre-filled where possible) before anything is saved — same principle as the prototype's "report the malformed line" behavior, never a silent best-guess commit.
4. On confirm, `questions`/`options` rows are created. If the source had no answer key, all `options.is_correct` are `null` and the question is left unanswered (see §4.4).

**Bank naming (changed from prototype):** the prototype's automatic FE/PT tagging and serial numbering (`FE-01`, `PT-01`, content labels like `PT - Vector Space`) is **removed**. Instead, at upload the user types a free-text **bank name** for the file being imported — optionally pre-filled from the source filename as a starting suggestion, but always editable before the import is confirmed, never auto-assigned silently. This name is stored on the bank and persists with it permanently, shown everywhere the bank is referenced (subject's bank dropdown, test-setup screen, shared-bank listings, results history). It can be renamed again at any later time from the test-setup screen ("Rename bank"), the same place the old "Set topic" / "Edit topic" control lived.

### 4.4 Missing answers & explanations (AI generation)

**Constraint (hard rule):** every question has **exactly one** correct answer. This is enforced at the database level via a partial unique index (one `is_correct = true` row per question), not just in the UI.

**Flow for a bank imported without an answer key:**
1. Questions start with `answer_source = null`, no option marked correct, no explanation.
2. The bank **owner only** can trigger "Generate answers with AI" (Gemini). No other user, including shared viewers, can trigger or see this control.
3. Gemini is called server-side (Edge Function) with structured JSON output (one schema-enforced correct option + explanation per question), using the project's Unicode math notation convention in the prompt so explanations come back pre-formatted correctly.
4. Results are stored as **pending** (`pending_correct_option_id`, `pending_explanation`) — never written directly into the live `is_correct`/`explanation` fields.
5. The owner reviews each question via an answer-entry screen (repurposed test-taking UI in "author mode"), pre-filled with Gemini's suggestion. They can accept as-is or edit before confirming.
6. On confirm: the pending values are copied into the live fields, `answer_source` is set to `ai_gemini` (or `human` if the owner edited it), `answer_confirmed_by`/`answer_confirmed_at` are set, pending fields are cleared.
7. Owners can also skip AI entirely and hand-enter answers/explanations directly via the same screen.

**No crowdsourcing:** shared viewers never submit, suggest, or influence answers/explanations in any way. Only the owner has write access to answer/explanation content, enforced by RLS.

**Permanent AI attribution:** once a question's answer or explanation has ever come from Gemini, that provenance is shown **forever**, on every screen where the question is visible (owner's own review, shared viewer's test review) — it does not disappear once confirmed. Answer and explanation track provenance **independently**, since an owner might accept the AI's answer but rewrite the explanation, or vice versa. Example badges:
- `Answer: AI (Gemini) · confirmed` + `Explanation: AI (Gemini) · confirmed`
- `Answer: AI (Gemini) · confirmed` + `Explanation: edited by owner`
- No badge at all if both were always human-entered.

### 4.4.1 Future extension (v2 of this function): generating full MCQs from theory content

**Not built in this version** — recorded here so the distinction from §4.4 isn't lost before it's scoped for real.

§4.4 covers one specific case: a source file that's *already structured as questions* but missing an answer key. A separate, harder case is a source file that isn't structured as questions at all — plain theory content (lecture notes, a textbook chapter, slides exported as text/paragraphs). For that case, a future version could let the owner ask Gemini to **author an entirely new question set from scratch**, rather than just filling in answers to questions that already exist:

1. Owner imports a theory/paragraph source (not a pre-formatted bank) and triggers "Generate questions with AI."
2. Gemini reads the source and generates a full set of multiple-choice questions targeting the theory's **core terms and concepts**, each with its own options, one correct answer, and an explanation — same structured-JSON/Unicode-math-convention approach as §4.4 step 3.
3. Every generated question is written to **pending** fields only, never live — reusing the same `pending_*` / provenance machinery §4.4 already defines, not a separate mechanism.
4. The owner must review and confirm **every** generated question (not a spot-check) via the same author-mode review screen before any of it is live, exactly as in §4.4 steps 5-6. The same permanent AI-attribution rule applies.
5. Because this path invents questions rather than just answers, it carries materially higher hallucination risk than §4.4 (wrong answer key vs. a fabricated or off-topic question) — the all-questions-confirmed gate is a hard requirement here, not just a UI nicety.

Open for later scoping: how many questions to generate per source, difficulty/coverage controls, and how this interacts with the `banks.status` state machine (§6) — likely needs its own pre-`draft` state since there's no question set at all until Gemini produces one.

### 4.4.2 Future extension: visual-highlight answer fallback for docx/PDF import

**Not built in this version** — recorded here so the design isn't lost before it's scoped for real. Depends on §4.4.1's Gemini integration existing first; do not build ahead of that.

Some docx/PDF sources never write out an explicit answer marker (`ANSWER:`, `ĐÁP ÁN:`, etc.) at all — the correct option is only indicated visually, via bold text, a highlight color, or similar formatting in the original document. The plain-text extraction this phase's import pipeline uses (§4.3, `extract-bank-text`) discards all formatting by design, so it has no way to see this signal — a question like that just comes out of extraction with no detectable answer.

The intended fallback order, once the AI phase exists:
1. Try marker-based detection first (current behavior, §4.3's normalization step recognizes `ANSWER:` and its Vietnamese synonyms).
2. For any question where no marker was found, fall back to a Gemini **vision** call against the rendered source region for that question — this needs to be vision specifically, not classic OCR, since detecting "this option is bold/highlighted relative to the others" requires reading visual styling, not just text content.
3. Whatever the vision call determines lands in the same `pending_correct_option_id` mechanism as §4.4 — never written live without owner confirmation. Attribution should distinguish this path from a pure-reasoning Gemini answer (e.g. `AI (Gemini, visual)` vs. `AI (Gemini)`), since a misread highlight is a different failure mode than a misreasoned answer and the owner may want to weigh them differently.

This is a docx-first feature in practice — reliably extracting per-run styling from a PDF is a much harder problem than from docx's structured XML, so PDF support here may lag or never fully match docx.

### 4.5 Sharing (consent-based, two-party)

- Banks are **private by default**. No user can view another user's bank content without an accepted share.
- A bank only becomes **shareable once every question in it is confirmed** (`bank.status = 'ready'`). Partially-answered or AI-pending banks cannot be shared under any circumstance — this is enforced in RLS, not just hidden in the UI.
- Discovery: a lightweight directory can expose aggregate, content-free metadata only (e.g. "MAE101: 2 ready banks from other users") to let users know something exists worth requesting — no question text, answers, or explanations are ever exposed pre-share.
- Request flow:
  1. Requesting user sends a share request for a specific bank.
  2. Owner reviews and chooses scope: whole bank, or a specific topic/subset.
  3. Owner accepts, declines, or ignores the request.
  4. On accept, the viewer gets read access per RLS, scoped to what the owner granted.
- Either party can **revoke** an accepted share at any time; access is removed immediately (RLS-enforced, not just soft state).
- Shared viewers can: take tests, view scored results, view the per-question review including confirmed answers and explanations (with AI-attribution badges intact). They **cannot**: edit any question/option/explanation, delete anything, re-share the bank to a third party, or trigger AI generation.

### 4.6 Test-taking experience
Unchanged from the prototype:
- Pick all questions or a random subset.
- Optional countdown timer (presets or custom minutes), auto-submits at 0:00.
- Configurable pass threshold.
- Question order shuffles by default; answer-option order reshuffles by default per attempt.
- Explanation letter references remap live to match the shuffled option order shown that attempt.
- Flagged questions get a yellow border in the question grid, independent of the blue "answered" fill.
- Images in questions (`IMAGE:` field / uploaded image) render on import preview, live test, and results review.
- Scoring: `correct/total`, percent, 10-point grade (`(correct/total)×10`), pass/fail chip, time used, full review with explanations.

### 4.7 Persistence
- All library data lives in Supabase Postgres (not `localStorage`), synced across devices for a given logged-in user.
- Raw uploaded source files retained in Supabase Storage.
- In-progress (unsubmitted) tests are **not** persisted if abandoned — same intentional behavior as the prototype, matching real exam conditions.

---

## 5. Non-Functional Requirements

- **Font:** **Arial** for everything that is read — question text, options, prose, forms — as this document originally specified. **Baloo 2** is loaded in `layout.tsx` via `next/font` (self-hosted, no runtime request to Google, Vietnamese subset included) and used *only* for display: the app name, headings, and figures the eye should land on. It is a heavy rounded face, right for a few words and tiring across a 50-question paper. Question text in the live test is set in Arial at regular weight — the design's heavy Baloo reads well on an artboard holding one question and shouts on the fortieth of a real paper, and bold carries no meaning when every question has it; size alone gives the hierarchy. Arial also draws the maths symbols the banks use (π θ → √ ∀ ∃ ∈ ∫ ∞) and Vietnamese diacritics itself, so body text never splits across two faces. A rendered LaTeX expression still uses KaTeX's own fonts, since only those can draw a fraction bar or stretch a radical; that exception is confined to `.katex` spans, with operator names and `\text{...}` pulled back to the app's face.
- **Page background:** plain white everywhere except `/login`, which alone paints `.paper-field` (cream `--paper` plus the faint grain). The texture was on `<body>` and so sat behind every screen; it is kept where the page is nearly empty and it makes the card read as paper, and dropped where people are reading question text for an hour.
- **Visual design:** defined by `design-con-bo.html`. Three rules carry it — every surface outlined in 2px ink (`--ink`), shadows solid and offset (`5px 5px 0`) rather than blurred, and generous corners with pills for anything interactive. Tokens live in `globals.css`; the shared shapes in `components/ui/kit.ts`.
- **Math notation fidelity:** the prototype's Unicode-glyph approach (¬ ∧ ∨ → ∀ ∃ ⌊⌋ ⌈⌉ √, superscripts like `eˣ⁻¹`, `Aᵀ`) renders unevenly. `next/font` self-hosts only the subsets we request (latin, latin-ext, vietnamese), which cover 26 of the 40 superscript and 5 of the 32 subscript codepoints the importer knows — so a single run such as `²⁰²³` draws `²³` from the webfont and `⁰` from a fallback, in 96 places across the current banks. **Fix:** superscripts and subscripts must be expressed using semantic `<sup>`/`<sub>` HTML markup wrapping ordinary characters (e.g. `e<sup>x-1</sup>`, `A<sup>T</sup>`), which the webfont always has. Logical operators, set notation, and root/arrow symbols (¬ ∧ ∨ → ∀ ∃ √) remain literal Unicode, since there is no markup equivalent; they sit outside the subsets too, so `--font-fallback` in `globals.css` names the faces that draw them rather than leaving it to the browser's last resort. This rule applies everywhere math appears: import preview, live test, results review, and any AI-generated explanations (Gemini must be prompted to output in this same convention).
- **Math notation, two-dimensional:** the convention above covers symbols and exponents but cannot express a fraction, a root's scope, a limit or an integral — structures that are two-dimensional on the page. Those are written as **LaTeX between dollars** (`$\frac{\pi}{2}$` inline, `$$...$$` display) and rendered with **KaTeX**; see `BANK_FORMAT.md`. The two notations coexist per expression, so banks written before this stay valid with no migration. Rendering is opt-in per expression: nothing outside dollars is ever treated as math, and an expression KaTeX cannot parse falls back to showing its own source rather than an error. KaTeX runs with `trust: false`, so bank content cannot emit links, images or event handlers through it.
- **Security:** all access control enforced via Postgres Row Level Security, not solely application-layer checks. Gemini API key stored as a Supabase secret, called only from Edge Functions, never exposed client-side.
- **Data integrity:** single-correct-answer constraint enforced via DB-level partial unique index, not just form validation.
- **Auditability:** raw source files are never discarded after import/parsing, enabling reprocessing if the parser or AI generation improves later.

---

## 6. Data Model (Summary)

| Table | Purpose |
|---|---|
| `profiles` | User identity (Google-linked) |
| `subjects` | Term → Subject grouping, owned per user |
| `banks` | A user-named collection of questions (free-text `name`, set at upload, editable later); tracks `status` state machine |
| `questions` | Stem, image, explanation, `answer_source`, `explanation_source`, `pending_*` fields, confirmation metadata |
| `options` | Per-question answer choices; `is_correct` constrained to at most one `true` per question |
| `bank_shares` | Owner ↔ viewer consent record: scope, status (`pending`/`accepted`/`declined`/`revoked`) |

**`banks.status` state machine:**
`draft` → `ai_pending` → `owner_reviewing` → `ready`
Only `ready` banks (100% of questions confirmed) can be shared. Status is recomputed automatically after any AI-generation or confirm-answer action — never manually set.

---

## 7. Explicitly Out of Scope (this version)

- Crowdsourced answer suggestions from viewers (rejected in favor of owner-only confirmation).
- Partial-bank sharing while the bank is still incomplete (all-or-nothing per bank; topic-level scoped sharing is a possible future refinement, not built now).
- Public/anonymous access — Google login is required for all use, including viewing shared banks.
- Automatic re-sharing or transfer of shared content to a third party by a viewer.
- Any AI provider other than Gemini for answer/explanation generation (Claude may still be used elsewhere, e.g. for parsing raw imports, but answer generation is Gemini-specific per this PRD).
- Generating an entire question set from unstructured theory content (see §4.4.1) — this version only generates answers/explanations for questions that already exist.

---

## 8. Open Questions / Future Considerations

- Should the content-free "directory" (§4.5) exist at all in v1, or should sharing start purely by direct user lookup (search by email/display name)? Affects whether unauthenticated discovery surfaces exist.
- Topic-level scoped sharing for large banks (e.g. sharing one `.txt` source's worth of questions within a subject before the whole subject is done) — flagged as a natural v2 knob once all-or-nothing sharing proves limiting in practice.
- Whether to eventually support providers beyond Google for login, if user demand requires it.
- Rate limiting / cost control on Gemini calls for large banks (e.g. CSI106's 260-question set) — batching strategy and per-user usage caps not yet defined.

---

## 9. Build Order (recommended)

1. **Core multi-tenant platform:** Next.js/Supabase scaffold, Google auth, `profiles`/`subjects`/`banks`/`questions`/`options` schema with RLS, port existing `.txt`/`.json` import and test-taking UI, apply the `<sup>/<sub>` math rendering convention.
2. **Expanded import:** docx/PDF/image → text extraction (Edge Function) → confirm & fix preview → save.
3. **Answer/explanation authoring:** manual answer-entry screen (author mode), single-correct-answer DB constraint, provenance fields.
4. **AI generation:** Gemini integration behind the same review screen, pending-state fields, permanent attribution badges.
5. **Sharing:** `bank_shares` table, `ready`-status gating, request/accept/revoke flow, scoped RLS for viewers.
