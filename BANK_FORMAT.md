# Question Bank Format for Import

Reference for formatting `.txt` question banks so they import cleanly into `onthi-prototype.html`.

## Required structure

```
[SUBJECT: MAD101]

Q1. Question text goes here.
A. First option
B. Second option
C. Third option
D. Fourth option
ANSWER: A
EXPLAIN: Optional explanation shown after the test is submitted.

Q2. Next question...
A. ...
B. ...
ANSWER: B
```

## Rules the parser enforces

| Element | Rule |
|---|---|
| **Header** | First line must be `[SUBJECT: <name>]` — sets which subject the bank imports under. |
| **Question marker** | Must start with `Q` + digits + a period: `Q1.`, `Q2.`, etc. — anything else (`Câu 1:`, `1.`, `Question 1`) is **not** recognized and breaks parsing. |
| **Options** | Lines starting with a single letter + period: `A.`, `B.`, `C.` ... Minimum 2 options, no fixed maximum (up to E has been used). |
| **Answer** | `ANSWER: <letter>` — must exactly match one of the option letters used. |
| **Explanation** | `EXPLAIN: <text>` — optional. If present, shown on the results/review screen after submission. |
| **Blank line** | One blank line between questions. Blank lines *inside* a question's text are preserved (useful for multi-line pseudocode). |
| **Multi-line question text** | Just keep writing lines after `Qn.` before the first `A.` line — everything is captured as the question body, formatting preserved. |

## What breaks it

- Section headers, dividers, or metadata lines (`=== TOPIC 1 ===`, `PHẦN 1:`, a title page) — anything that isn't a `Q`/option/`ANSWER`/`EXPLAIN` line while inside or between questions causes a "text found outside a question block" error. Strip these out before import.
- A source-numbering scheme other than `Qn.` (e.g. `Câu n:`, bare `n.`, `n)`) — always convert to `Qn.`.
- `ANSWER:` pointing to a letter that isn't one of the listed options.

## Conventions to follow

These aren't required by the parser, but keep banks consistent with the rest of the collection.

- **Correct answer always at position A** in the source file. The app reshuffles option order on every test attempt anyway, so this is purely for readability while authoring/reviewing — it does *not* affect what the test-taker sees.
- **Math notation — Unicode first, LaTeX where Unicode can't cope.**
  - *Default:* real Unicode operators `¬ ∧ ∨ → ∀ ∃ ⌊⌋ ⌈⌉ √`, with exponents and indices as `<sup>`/`<sub>` tags (`e<sup>x-1</sup>`, `a<sub>n</sub>`) rather than Unicode superscript codepoints (`x²`, `aₙ`) — the page font only has glyphs for some of those, so a run like `²⁰²³` ends up drawn in two different fonts. The `<sup>` form uses ordinary characters, which always match the surrounding text.
  - *Where that isn't enough:* wrap LaTeX in dollars and it is rendered with KaTeX — `$\frac{\pi}{2}$` inline, `$$...$$` for a display block. Use it for anything with two-dimensional structure that plain text genuinely cannot express: fractions, a root's scope, limits, integrals, matrices, e.g. `$f = \frac{1}{2\pi}\sqrt{\frac{k}{m}}$`.
  - Prefer the plain form for simple things — `x + 1` needs no dollars, and `$x + 1$` only makes the source harder to read.
  - A `$` in ordinary prose is safe: an expression must have no space just inside either dollar, so `costs $5 and $10` is left alone. Write `\$` if you need a literal dollar right next to text.
  - An expression KaTeX can't parse is displayed as its own source (dollars included) rather than an error, so a typo is visible and fixable in the import preview.
  - Matrices: `$\begin{bmatrix}1&2\\3&4\end{bmatrix}$`, or `[1 2; 3 4]` inline for a throwaway one.
  - **Nuclides and chemistry:** write `$\ce{^{13}_{6}C}$` for ¹³₆C — mass number above, atomic number below, both before the symbol. Do **not** try to build this from `<sup>`/`<sub>`: those place the two numbers side by side rather than stacked, which is the wrong notation. Whole equations work too — `$\ce{^{235}_{92}U -> ^{231}_{90}Th + ^{4}_{2}He}$`, `$\ce{2H2 + O2 -> 2H2O}$`, `$\ce{SO4^2-}$` — and get the spacing and arrows right automatically. Plain LaTeX (`${}^{13}_{6}\text{C}$`) also works if you prefer it.
    - Extraction usually destroys this notation: a PDF's stacked ¹³₆C comes out as `13 6 C`, because those numbers sit beside the symbol rather than in the reading order. Rewriting it as `$\ce{^{13}_{6}C}$` in the Confirm & Fix box is the fix.
- **Explanation ends with the answer letter in parentheses**, e.g. `...so the answer is 22 (A).` — the app's remapping logic looks for `(X)` patterns (any letter in parentheses, anywhere in the text) and rewrites them to match wherever that option lands after shuffling.
  - **Every letter you reference in an explanation must be wrapped in parentheses**, e.g. `(B)`, `(C)` — a bare letter mention (`B is wrong because...`) will *not* get remapped and goes stale after shuffling. This was a real bug hit once and fixed with a script; wrap letters from the start to avoid it.
- **Diagram-dependent questions** (graphs, trees, weighted-edge pictures): the plain-text format can't carry images, so either exclude them or redescribe the diagram in words/edge-lists inside the question text itself (e.g. `"vertices a,b,c,d with edges a-b=4, a-c=3, ..."`) — verify the description actually solves to the marked answer before including it.
- **Duplicate detection**: when reformatting a new source, check it against existing banks (question text/content) before importing, so the same content isn't imported twice under a different filename.

## Verifying a bank before handing it off

1. Open the app, go to **+ Import bank**, select the file — the preview screen shows question count and flags any parse errors with the offending line number.
2. If it previews clean, add it as a bank and take a test to confirm: shuffled option order still matches `ANSWER:`, and `EXPLAIN:` text correctly tracks the shuffled letter.
