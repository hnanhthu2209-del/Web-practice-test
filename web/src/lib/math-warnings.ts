// Flags questions whose maths looks damaged, for the import screen's preview.
//
// This never edits anything. Extraction destroys the information a repair
// would need — a PDF's ¹³₆C reaches us as "13 6 C", and nothing left in the
// text says whether that was a nuclide, three list items, or a number
// followed by option C. Guessing would silently change what a question means,
// and a confidently wrong practice question is worse than a visibly broken
// one. So the job here is only to say "look at this one", turning a
// proofread of fifty questions into a look at three.
//
// Precision matters more than recall for exactly that reason: a check that
// cries wolf teaches you to ignore the whole column, at which point the real
// breakage sails through too. Every rule below is therefore either exact (it
// asks KaTeX whether an expression actually renders) or keyed to a shape that
// doesn't occur in correctly-written text. Anything merely suspicious is left
// out on purpose.
import katex from "katex";
import "katex/contrib/mhchem";
import {
  findMathSpans,
  NON_VARIABLE_CHAR,
  stripMathSpans,
  VARIABLE_CHAR,
} from "@/lib/math-notation";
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
// eˣ⁻¹, aₙ). PRD §5 is right that Arial lacks those glyphs, and the banks in
// Practice-test-collection/ hold 264 of them — but that is a pre-existing
// style question across the whole library, not damage done by this import.
// Reporting it here would flag a quarter of every bank and bury the findings
// below, which is exactly how a warning column gets ignored. It belongs in a
// separate one-off migration.

// A LaTeX command sitting outside any $...$ — the dollars were forgotten, so
// it will render as literal backslash text.
const LOOSE_COMMAND = /\\(?:frac|sqrt|ce|sum|int|lim|cdot|times|alpha|beta|pi|theta|le|ge|ne|approx|begin)\b/;

// "13 6 C" — two numbers then an element symbol, which is what a stacked
// nuclide (¹³₆C) collapses into. Written correctly it would be $\ce{...}$, so
// in plain prose this shape means the notation was flattened.
// The space before the symbol may or may not survive extraction: "13 6 C" and
// "4 2He" are the same notation flattened.
const FLATTENED_NUCLIDE = /\b\d{1,3}\s+\d{1,3}\s*[A-Z][a-z]?\b/;

// Two bare single-letter variables side by side inside a formula — what a
// fraction or root collapses to once its bar and radical are gone
// ("T = 2π√(l/g)" -> "T = 2π l g"). Nothing symbolic survives to key on, so
// this keys on the adjacency, and only where an "=" marks it as a formula.
// Anchored to end of LINE (the m flag, and [ \t] rather than \s so the
// anchor can't skip over a newline). The suggester is handed the whole
// Confirm & Fix box at once, so an end-of-STRING anchor matched only the
// final line of an entire bank — the checker flagged these options while
// the suggester silently offered nothing for them.
// Anchored to the end of the field: a collapsed formula ends there, while
// set/logic notation that puts two letters together carries on afterwards.
const FLATTENED_VARIABLES = new RegExp(
  `(?<!${NON_VARIABLE_CHAR})${VARIABLE_CHAR}\\s+${VARIABLE_CHAR}` +
    `(?!${NON_VARIABLE_CHAR})(?=[ \\t]*\\.?[ \\t]*$)`,
  "mu",
);

// "1 2π" — a lone digit, a space, then a coefficient of π. A real product is
// written "2π"; a digit stranded in front of one is the wreckage of a
// fraction like 1/(2π), which is the exact case in the extract-bank-text
// header comment ("f = 1/(2π)·√(k/m)" extracting as "f = 1 2π m k").
// Both directions: "1,78 π" is 1,78/π, "π 4" is π/4 — physics banks contain
// each, and extraction loses the bar either way.
const FLATTENED_FRACTION = /\b\d+(?:[.,]\d+)?\s+\d*\s*π(?!\w)|(?:\d*)\s*π\s+\d+(?:[.,]\d+)?(?!\w)/;

// A root sign with nothing attached to it. "√2" and "√(k/m)" are fine; a "√"
// followed by a space has lost whatever it was covering.
const UNSCOPED_ROOT = /√(?:\s|$)/;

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
      if (FLATTENED_NUCLIDE.test(prose)) {
        add(
          "looks like a nuclide flattened by extraction (¹³₆C becomes “13 6 C”) — write $\\ce{^{13}_{6}C}$",
          excerptAround(prose, FLATTENED_NUCLIDE),
        );
      }
      if (FLATTENED_FRACTION.test(prose)) {
        add(
          "looks like a fraction flattened by extraction (1/(2π) becomes “1 2π”) — write $\\frac{1}{2\\pi}$",
          excerptAround(prose, FLATTENED_FRACTION),
        );
      }
      if (prose.includes("=") && FLATTENED_VARIABLES.test(prose)) {
        add(
          "two variables side by side in a formula — a fraction bar or √ was lost in extraction (T = 2π√(l/g) becomes “T = 2π l g”)",
          excerptAround(prose, FLATTENED_VARIABLES),
        );
      }
      if (UNSCOPED_ROOT.test(prose)) {
        add(
          "a √ with nothing under it — extraction drops what a root covers; write $\\sqrt{k/m}$",
          excerptAround(prose, UNSCOPED_ROOT),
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
