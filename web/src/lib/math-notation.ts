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

/**
 * What a single-letter variable can look like. A PDF sets maths variables in
 * italic, and encodes them from the Mathematical Alphanumeric block rather
 * than as ASCII: "T = 𝑙 g" uses U+1D459, not "l". Physics papers likewise use
 * ℓ (U+2113) for length. None of these match [a-zA-Z], which is why a whole
 * pendulum question's worth of damaged formulas went unnoticed.
 */
export const VARIABLE_CHAR = String.raw`[a-zA-Z\u{1D400}-\u{1D7CB}\u{2100}-\u{214F}]`;

/** The same set plus digits and accented letters — what must NOT sit against
 * a variable for it to count as standalone. */
export const NON_VARIABLE_CHAR = String.raw`[A-Za-zÀ-ỹ\d\u{1D400}-\u{1D7CB}\u{2100}-\u{214F}]`;

/**
 * An italic/script maths letter written back as its plain equivalent: inside
 * $…$ KaTeX italicises variables itself, and \frac{𝑙}{g} would not parse.
 * Returns null for anything that isn't a single letter after normalising, so
 * symbols that merely live in those blocks (™, №) can't be mistaken for one.
 */
export function plainVariable(char: string): string | null {
  const plain = char.normalize("NFKC");
  return /^[a-zA-Z]$/.test(plain) ? plain : null;
}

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
