# ÔnThi — FPT Practice Test Trainer: Project Summary

A single-file, client-side web app for practicing FPT University multiple-choice
exams. No backend, no build step — everything lives in one HTML file, and all
your imported question banks are saved in the browser's local storage.

## Where things are

| What | Path |
|---|---|
| The app | `onthi-prototype.html` |
| Question bank source files | `Practice-test-collection/First_sem/<SUBJECT>/` |
| Import format reference | `BANK_FORMAT.md` |

**To open the app:** double-click `onthi-prototype.html` — it opens in your
default browser, no server needed.

## What the app does

- **Library organized as Term → Subject → Banks.** Each subject (e.g. MAD101,
  MAE101) is its own window; every file you import into it becomes a new bank.
- **Import only, file-based.** Upload a `.txt` or `.json` question bank file —
  no manual question-entry form.
- **Bank naming.** Banks are tagged `FE` or `PT`, each with its own serial
  (`FE-01`, `PT-01`, ...). Once a subject has 2+ banks of the same type, they
  switch to content labels instead of bare numbers — e.g. `PT - Vector Space`,
  `FE - Discrete Math`. The topic can be set at import time (a "Topic" field,
  also auto-filled if the source file is named `TYPE - Topic.txt`) or edited
  later from the test-setup screen ("Set topic" / "Edit topic").
- **Simplified subject cards.** Each subject window shows exactly three
  actions: Take test, + Import bank, Delete subject. Switching between a
  subject's banks and deleting an individual bank both happen from the
  "Set up your test" screen via a bank dropdown + Delete bank button.
- **Configurable test runs.** Pick all questions or a random subset, an
  optional countdown timer (presets or custom minutes, auto-submits at
  0:00), and a pass threshold. Question order shuffles by default; answer-option
  order also reshuffles by default on every attempt.
- **Images in questions.** An optional `IMAGE:` line (data URI or URL) per
  question, rendered on the import preview, the live test screen, and the
  results review.
- **Scoring.** Results show `correct/total`, percent, and a 10-point grade
  (`(correct/total)×10`, matching the Vietnamese grading scale), a pass/fail
  chip, time used, and a full per-question review with explanations.
- **Persistence.** Everything you import is saved automatically to the
  browser's local storage (key `onthi_library_v1`) — survives closing the tab
  and reopening the file later. This is per-browser/per-machine only: sending
  someone the HTML file does **not** share your imported banks with them (they'd
  get a fresh copy seeded with just the built-in MAD101 pool below). An
  in-progress test is *not* saved if you leave it before submitting
  (intentional, matches real exam behavior).
- **Built-in seed data.** The MAD101 FE pool (66 Q) is hardcoded directly into
  the app's source so it's never empty on first launch.

## Design details worth knowing

- **Typography:** headings, question text, and answer options all use one
  consistent sans font throughout; question text uses a proportional
  (non-monospace) font, so plain-text "stacked" fractions built with
  space-padding won't visually align — inline fraction notation (`a/(b+c)`,
  parenthesizing both sides when either isn't a single simple token) is the
  reliable option.
- **Math notation:** question banks use real Unicode math symbols (¬ ∧ ∨ → ∀ ∃
  ⌊⌋ ⌈⌉ √ ↑, superscripts like `x²`/`eˣ⁻¹`/`Aᵀ`/`A⁻¹`) rather than LaTeX or
  ASCII approximations (`x^2`, `->`), to stay faithful to the source material
  and match the app's display. Exception: fractional exponents (`x^(2/3)`)
  intentionally keep caret+parens notation since there's no clean single-glyph
  Unicode superscript for a fraction.
- **Flagged questions** in the question-number grid get a yellow border while
  keeping their existing blue "answered" fill — flag state and answer state
  are visually independent.
- **Explanation accuracy under shuffling:** each question's explanation text
  references its correct option by letter, e.g. `...so the answer is 22 (A).`
  Since option order reshuffles per attempt, the app remaps those letter
  references live so the explanation always points at the letter actually
  shown that attempt.
- **Import validation:** the plain-text parser reports the specific malformed
  line on failure rather than failing silently, and preserves blank lines
  inside multi-line question stems (needed for pseudocode/multi-part questions).

## Question bank content

All banks live under `Practice-test-collection/First_sem/<SUBJECT>/` in the
app's plain-text import format (see `BANK_FORMAT.md` for the syntax).

| Subject | Files | Questions |
|---|---|---|
| **CSI106** | `CSI106_100_Conceptual_MCQs.txt`, `CSI106_SP26_B5_FE.txt`, `On_Tap_CSI106_Full_50Q.txt`, `PT3.txt` | 260 |
| **MAD101** | `MAD101_SP26_FE_new.txt`, `MAD101_SP26_FE_RE_new.txt`, `MAD101_SP26_B5_FE.txt` (+ source PDFs/screenshots) | 148 |
| **MAE101** | `MAE101_SP26_B5_FE.txt`, `MAE101_SP26_B5_FE_RE.txt`, `MAE101_SP26_C2_FE.txt`, `MAE101_SP26_FE_RE.txt`, `PT - Matrix and Determinant.txt`, `PT - Vector Space.txt` | 254 |
| **PFP191** | `PFP191_SP26_FE.txt`, `PFP191_SP26_B5_FE.txt` | 100 |
| **SSA101** | `FE_SP26_DaNang.txt` | 50 |

**~812 questions total.** The two `PT - ...` MAE101 files (Matrix and
Determinant; Vector Space, 30 Q each) were written from scratch in the style
of the course's lecture slides rather than copied from any source PDF; the
rest are transcribed/cleaned from real FPT exam material, with math notation
normalized to the Unicode convention above and a pass made to catch
inconsistencies (asymmetric fractions, leftover ASCII arrows/carets, etc.).

## How this was verified (not just written)

Features have been exercised through the actual running app rather than
assumed from the code: simulating real file uploads through the browser's
`FileReader` path, clicking through shuffled tests and checking the DOM
output, confirming score math after deliberately answering a known subset
correctly, importing banks with images to confirm they render on the preview/
test/review screens, and reloading mid-session to confirm local-storage
persistence survives a real refresh.
