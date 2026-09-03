// Writes the maths notation for you, so fixing an imported bank is clicking
// rather than looking up LaTeX.
//
// Nothing here is ever applied on its own. The split that governs the whole
// file is between rewrites that are MECHANICAL and rewrites that are a GUESS:
//
//   mechanical — the input already says exactly what it means and only the
//     spelling changes. "x²" is unambiguously x squared; "\frac{1}{2}" sitting
//     outside dollars unambiguously wants to be inside them. Nothing can be
//     lost, so these can be applied in bulk.
//
//   guess — extraction destroyed the structure and the rewrite reconstructs
//     it from a pattern. "13 6 C" is *probably* ¹³₆C, but nothing in the text
//     rules out three list items. These are offered one at a time, next to
//     the original, and are never included in "apply all".
//
// That line is why this is a suggester and not a formatter: a confidently
// wrong practice question is worse than a visibly broken one, so a machine
// may propose a reconstruction but only a person may accept it.
import {
  findMathSpans,
  NON_VARIABLE_CHAR,
  plainVariable,
  VARIABLE_CHAR,
} from "@/lib/math-notation";

export type FixConfidence = "mechanical" | "guess";

export interface MathFix {
  confidence: FixConfidence;
  /** Short label for the list, e.g. "Unicode exponent". */
  label: string;
  /** Why this rewrite is being proposed, in the owner's terms. */
  why: string;
  from: string;
  to: string;
  start: number;
  end: number;
}

// Unicode super/subscript codepoints -> the plain characters they stand for.
// Only characters that unambiguously map back are listed; anything absent is
// left alone rather than guessed at.
const SUPERSCRIPT: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7",
  "⁸": "8", "⁹": "9", "⁺": "+", "⁻": "-", "⁼": "=", "⁽": "(", "⁾": ")",
  "ⁿ": "n", "ⁱ": "i", "ᵀ": "T", "ᵗ": "t", "ᵘ": "u", "ᵃ": "a", "ᵇ": "b", "ᶜ": "c",
  "ᵈ": "d", "ᵉ": "e", "ᵏ": "k", "ᵐ": "m", "ᵒ": "o", "ᵖ": "p", "ʳ": "r", "ˢ": "s",
  "ˣ": "x", "ʸ": "y", "ᶻ": "z", "ᵛ": "v", "ʲ": "j", "ᶠ": "f", "ᵍ": "g", "ʰ": "h", "ˡ": "l",
};

const SUBSCRIPT: Record<string, string> = {
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7",
  "₈": "8", "₉": "9", "₊": "+", "₋": "-", "₌": "=", "₍": "(", "₎": ")",
  "ₐ": "a", "ₑ": "e", "ₒ": "o", "ₓ": "x", "ₕ": "h", "ₖ": "k", "ₗ": "l", "ₘ": "m",
  "ₙ": "n", "ₚ": "p", "ₛ": "s", "ₜ": "t", "ᵢ": "i", "ⱼ": "j", "ᵣ": "r", "ᵤ": "u", "ᵥ": "v",
};

const LATEX_COMMAND =
  /\\(?:frac|sqrt|ce|sum|int|lim|cdot|times|alpha|beta|pi|theta|lambda|omega|le|ge|ne|approx|begin)\b/g;

// The gap between the atomic number and the symbol may or may not survive
// extraction — "13 6 C" and "4 2He" are the same notation, and a paper whose
// options are all nuclides tends to produce the joined form throughout.
const FLATTENED_NUCLIDE = /\b(\d{1,3})\s+(\d{1,3})\s*([A-Z][a-z]?)\b/g;

// Two bare single-letter variables side by side, inside something that is
// visibly a formula. This is what a fraction or a root collapses to once its
// bar and radical sign are gone: "T = 2π√(l/g)" extracts as "T = 2π l g",
// leaving no symbol at all to key on — only the adjacency of two variables
// that no ordinary sentence would put together. Requiring an "=" somewhere in
// the field is what keeps it from firing on prose.
// Anchored to end of LINE (the m flag, and [ \t] rather than \s so the
// anchor can't skip over a newline). The suggester is handed the whole
// Confirm & Fix box at once, so an end-of-STRING anchor matched only the
// final line of an entire bank — the checker flagged these options while
// the suggester silently offered nothing for them.
// Anchored to the end of the field, because that is where a collapsed
// formula lands ("T = 2π l g.") whereas set and logic notation that happens
// to put two letters together — "∀x ∃y P(x,y)", "Z x Z → Z" — carries on
// afterwards. Without the anchor this fired on 16 correct discrete-maths
// questions; with it, on none.
const FLATTENED_VARIABLES = new RegExp(
  `(?<!${NON_VARIABLE_CHAR})(${VARIABLE_CHAR})\\s+(${VARIABLE_CHAR})` +
    `(?!${NON_VARIABLE_CHAR})(?=[ \\t]*\\.?[ \\t]*$)`,
  "gmu",
);

// A fraction whose bar was lost, in both directions — physics banks are full
// of each: "1,78 π H" is 1,78/π henries, "+ π 4 (V)" is a phase of π/4.
// Numerators carry decimals (and Vietnamese banks write them with a comma).
const FLATTENED_FRACTION_OVER_PI = /\b(\d+(?:[.,]\d+)?)\s+(\d*)\s*π(?!\w)/g;
const FLATTENED_PI_OVER_NUMBER = /(\d*)\s*π\s+(\d+(?:[.,]\d+)?)(?!\w)/g;

// A decimal comma is punctuation to LaTeX, which then sets a space after it;
// bracing it keeps "1,78" looking like one number.
const asTeXNumber = (value: string) => value.replace(",", "{,}");

/** Runs of consecutive characters that all belong to one script map. */
function scriptRuns(
  text: string,
  map: Record<string, string>,
): { start: number; end: number; plain: string }[] {
  const runs: { start: number; end: number; plain: string }[] = [];
  let start = -1;
  let plain = "";
  for (let i = 0; i <= text.length; i++) {
    const mapped = i < text.length ? map[text[i]] : undefined;
    if (mapped !== undefined) {
      if (start === -1) start = i;
      plain += mapped;
    } else if (start !== -1) {
      runs.push({ start, end: i, plain });
      start = -1;
      plain = "";
    }
  }
  return runs;
}

/**
 * The extent of a LaTeX expression starting at `from`: the command plus any
 * balanced {...} groups and ^/_ scripts that follow it, so wrapping it in
 * dollars captures the whole thing rather than cutting it in half.
 */
function latexExtent(text: string, from: number): number {
  let i = from;
  while (i < text.length && /[\\a-zA-Z]/.test(text[i])) i++; // the command name
  for (;;) {
    // Look past separators for another group, but only commit to them if one
    // is actually there: consuming a trailing space unconditionally would put
    // the closing "$" after it, and an expression may not end on whitespace.
    let j = i;
    while (j < text.length && (text[j] === " " || text[j] === "^" || text[j] === "_")) j++;
    if (text[j] !== "{") break;

    let depth = 0;
    while (j < text.length) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}") {
        depth--;
        if (depth === 0) { j++; break; }
      }
      j++;
    }
    if (depth !== 0) break; // unbalanced braces — wrap only what's complete
    i = j;
  }
  return i;
}

export function suggestMathFixes(text: string): MathFix[] {
  const fixes: MathFix[] = [];
  // Anything already inside $…$ is finished maths and must be left alone.
  const mathSpans = findMathSpans(text);
  const insideMath = (start: number, end: number) =>
    mathSpans.some((span) => start < span.end && end > span.start);

  const add = (fix: MathFix) => {
    if (insideMath(fix.start, fix.end)) return;
    // Keep the first proposal for any region; later rules must not stack on it.
    if (fixes.some((f) => fix.start < f.end && fix.end > f.start)) return;
    fixes.push(fix);
  };

  // --- mechanical: Unicode scripts -> <sup>/<sub> (PRD §5's convention) ---
  for (const [map, tag, kind] of [
    [SUPERSCRIPT, "sup", "exponent"],
    [SUBSCRIPT, "sub", "index"],
  ] as const) {
    for (const run of scriptRuns(text, map)) {
      add({
        confidence: "mechanical",
        label: `Unicode ${kind}`,
        why: `Arial has no glyph for these characters, so they show as boxes — <${tag}> renders the same ${kind} in Arial`,
        from: text.slice(run.start, run.end),
        to: `<${tag}>${run.plain}</${tag}>`,
        start: run.start,
        end: run.end,
      });
    }
  }

  // --- mechanical: a LaTeX command that was never wrapped in dollars ---
  for (const match of text.matchAll(LATEX_COMMAND)) {
    const start = match.index;
    const end = latexExtent(text, start);
    if (end <= start + match[0].length && !/\{/.test(text.slice(start, end + 1))) {
      // bare command with no argument — wrapping it alone would still not render
      continue;
    }
    add({
      confidence: "mechanical",
      label: "LaTeX missing its dollars",
      why: "this is already LaTeX but sits outside $…$, so it shows as raw backslash text",
      from: text.slice(start, end),
      to: `$${text.slice(start, end)}$`,
      start,
      end,
    });
  }

  // --- guess: notation that extraction flattened ---
  for (const match of text.matchAll(FLATTENED_NUCLIDE)) {
    const [whole, mass, atomic, symbol] = match;
    add({
      confidence: "guess",
      label: "Flattened nuclide",
      why: `a stacked ¹³₆C-style nuclide extracts as "13 6 C"; check the numbers really are mass ${mass} and atomic number ${atomic} before applying`,
      from: whole,
      to: `$\\ce{^{${mass}}_{${atomic}}${symbol}}$`,
      start: match.index,
      end: match.index + whole.length,
    });
  }

  for (const match of text.matchAll(FLATTENED_FRACTION_OVER_PI)) {
    const [whole, numerator, coefficient] = match;
    add({
      confidence: "guess",
      label: "Flattened fraction",
      why: `a fraction over π extracts as "${whole.trim()}" with the division lost; check this really was ${numerator}/(${coefficient}π)`,
      from: whole,
      to: `$\\frac{${asTeXNumber(numerator)}}{${coefficient}\\pi}$`,
      start: match.index,
      end: match.index + whole.length,
    });
  }

  // Only inside something that reads as a formula — see FLATTENED_VARIABLES.
  if (text.includes("=")) {
    for (const match of text.matchAll(FLATTENED_VARIABLES)) {
      const [whole, rawOver, rawUnder] = match;
      const over = plainVariable(rawOver);
      const under = plainVariable(rawUnder);
      if (!over || !under) continue;
      add({
        confidence: "guess",
        label: "Flattened fraction",
        why:
          `"${over} ${under}" side by side is what ${over}/${under} collapses to when the ` +
          `fraction bar is lost. Check the order against the paper — and if a √ was lost ` +
          `too, wrap it: $\\sqrt{\\frac{${over}}{${under}}}$`,
        from: whole,
        to: `$\\frac{${over}}{${under}}$`,
        start: match.index,
        end: match.index + whole.length,
      });
    }
  }

  for (const match of text.matchAll(FLATTENED_PI_OVER_NUMBER)) {
    const [whole, coefficient, denominator] = match;
    add({
      confidence: "guess",
      label: "Flattened fraction",
      why: `a fraction under π extracts as "${whole.trim()}" with the division lost; check this really was ${coefficient}π/${denominator}`,
      from: whole,
      to: `$\\frac{${coefficient}\\pi}{${asTeXNumber(denominator)}}$`,
      start: match.index,
      end: match.index + whole.length,
    });
  }

  return fixes.sort((a, b) => a.start - b.start);
}

/**
 * Applies fixes to the text. Works back to front so each splice can't shift
 * the offsets of the ones not yet applied.
 */
export function applyMathFixes(text: string, fixes: MathFix[]): string {
  let out = text;
  for (const fix of [...fixes].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, fix.start) + fix.to + out.slice(fix.end);
  }
  return out;
}
