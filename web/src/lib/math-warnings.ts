// Checks the maths notation in a bank and reports what won't render, for the
// import screen's preview. It never edits anything.
//
// Scope is deliberately narrow: these rules check notation that someone WROTE
// — an expression KaTeX can't parse, a missing dollar, a LaTeX command that
// never got wrapped. Each is exact, so a warning always means a real problem.
//
// Detecting maths that EXTRACTION destroyed used to live here too, guessing
// at "13 6 C" and "T = 2π l g". That was removed: every paper brought a new
// shape to pattern-match, and no pattern can recover structure that is
// genuinely gone from the text. That job now belongs to the vision path,
// which reads the page image where the fraction bar is still visible.
import katex from "katex";
import "katex/contrib/mhchem";
import { findMathSpans, stripMathSpans } from "@/lib/math-notation";
import type { DraftQuestion } from "@/lib/types";

export interface MathWarning {
  /** Which question, by index into the parsed list. */
  questionIndex: number;
  /** What to tell the owner, phrased as something they can act on. */
  message: string;
  /** The offending fragment, quoted back so it can be found in the text. */
  excerpt: string;
}

// Deliberately NOT checked here: Unicode superscript/subscript glyphs (Aᵀ,
// eˣ⁻¹, aₙ). PRD §5 is right that they render imperfectly — the webfont
// subsets cover only some of them — and the banks in
// Practice-test-collection/ hold 924 runs of them, but that is a pre-existing
// style question across the whole library, not damage done by this import.
// Reporting it here would flag a quarter of every bank and bury the findings
// below, which is exactly how a warning column gets ignored. It belongs in a
// separate one-off migration.

// A LaTeX command sitting outside any $...$ — the dollars were forgotten, so
// it will render as literal backslash text.
const LOOSE_COMMAND = /\\(?:frac|sqrt|ce|sum|int|lim|cdot|times|alpha|beta|pi|theta|le|ge|ne|approx|begin)\b/;





function excerptAround(text: string, pattern: RegExp): string {
  const match = text.match(pattern);
  if (!match) return "";
  const at = match.index ?? 0;
  const from = Math.max(0, at - 20);
  const to = Math.min(text.length, at + match[0].length + 20);
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`;
}

/** Every field of a question that gets rendered as maths. */
function fieldsOf(question: DraftQuestion): { label: string; text: string }[] {
  return [
    { label: "question text", text: question.text },
    ...question.order.map((letter) => ({
      label: `option ${letter}`,
      text: question.options[letter] ?? "",
    })),
    ...(question.explain ? [{ label: "explanation", text: question.explain }] : []),
  ];
}

export function findMathWarnings(questions: DraftQuestion[]): MathWarning[] {
  const warnings: MathWarning[] = [];

  questions.forEach((question, questionIndex) => {
    for (const { label, text } of fieldsOf(question)) {
      if (!text) continue;
      const add = (message: string, excerpt: string) =>
        warnings.push({ questionIndex, message: `${label}: ${message}`, excerpt });

      // Exact: does every expression actually render? This is the check that
      // catches a typo in LaTeX the owner just wrote, and it cannot produce a
      // false positive — KaTeX either parses it or it doesn't.
      for (const span of findMathSpans(text)) {
        try {
          katex.renderToString(span.tex, { throwOnError: true, trust: false, strict: false });
        } catch (e) {
          const reason = e instanceof Error ? e.message.replace(/^KaTeX parse error:\s*/, "") : "";
          add(`this expression won't render — ${reason}`, span.source);
        }
      }

      const prose = stripMathSpans(text);

      // A dollar left outside any expression means a delimiter is missing, so
      // the LaTeX is being shown as raw source. One immediately followed by a
      // digit is skipped: that's a price ("costs $5"), which the renderer
      // already leaves alone, and warning about it would be pure noise.
      const strayDollars = (prose.match(/(?<!\\)\$(?!\d)/g) ?? []).length;
      if (strayDollars > 0) {
        add(
          "a $ with no matching closing $ — the expression will show as raw source (write \\$ for a literal dollar sign)",
          excerptAround(prose, /(?<!\\)\$(?!\d)/),
        );
      }

      if (LOOSE_COMMAND.test(prose)) {
        add(
          "a LaTeX command outside $…$, so it will show as plain text — wrap it in dollars",
          excerptAround(prose, LOOSE_COMMAND),
        );
      }
    }
  });

  return warnings;
}

/** Warnings grouped by question, for rendering next to each preview row. */
export function groupWarningsByQuestion(warnings: MathWarning[]): Map<number, MathWarning[]> {
  const grouped = new Map<number, MathWarning[]>();
  for (const warning of warnings) {
    const list = grouped.get(warning.questionIndex);
    if (list) list.push(warning);
    else grouped.set(warning.questionIndex, [warning]);
  }
  return grouped;
}
