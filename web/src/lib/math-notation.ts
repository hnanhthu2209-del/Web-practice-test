// The one definition of what counts as a maths span in bank text, shared by
// the renderer (components/math-text.tsx) and the checker
// (lib/math-warnings.ts). They must agree exactly: if the checker looked for
// expressions in a slightly different place than the renderer draws them, it
// would either miss real breakage or warn about text that renders perfectly.
//
// Kept as pattern SOURCE strings rather than finished RegExps so the renderer
// can splice them into one alternation (its own scan also has to handle
// <sup>/<sub>), while the checker uses them on their own. Group numbering
// stays consistent because the order below is the order they're combined in.

/** A literal dollar written "\$", so it can never open an expression. */
export const ESCAPED_DOLLAR = String.raw`\\\$`;

/** PRD §5's exponent/index markup, e.g. "e<sup>x-1</sup>". */
export const SUP_SUB = String.raw`<(sup|sub)>([\s\S]*?)<\/\1>`;

/** Display maths: $$...$$ */
export const DISPLAY_MATH = String.raw`\$\$([^$]+?)\$\$`;

/**
 * Inline maths: $...$ — requiring a non-space, non-$ character just inside
 * both dollars is what keeps ordinary prose about money ("costs $5 and $10
 * total") from being read as an expression.
 */
export const INLINE_MATH = String.raw`\$(?![\s$])([^$\n]+?)(?<!\s)\$`;

export interface MathSpan {
  /** The LaTeX between the delimiters. */
  tex: string;
  /** The whole match including delimiters, for reporting and fallbacks. */
  source: string;
  display: boolean;
  start: number;
  end: number;
}

const SPANS = new RegExp(`${ESCAPED_DOLLAR}|${DISPLAY_MATH}|${INLINE_MATH}`, "g");

/** Every maths expression in a string, in order. Escaped dollars are skipped. */
export function findMathSpans(text: string): MathSpan[] {
  const spans: MathSpan[] = [];
  const regex = new RegExp(SPANS);
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const [whole, displayTex, inlineTex] = match;
    if (whole === "\\$") continue;
    spans.push({
      tex: displayTex ?? inlineTex,
      source: whole,
      display: displayTex !== undefined,
      start: match.index,
      end: match.index + whole.length,
    });
  }
  return spans;
}

/** The text with every maths expression removed — what's left is prose. */
export function stripMathSpans(text: string): string {
  let out = "";
  let cursor = 0;
  for (const span of findMathSpans(text)) {
    out += text.slice(cursor, span.start);
    cursor = span.end;
  }
  return out + text.slice(cursor);
}
