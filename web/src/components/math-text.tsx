// Renders question/option/explanation text for every screen that shows bank
// content (live test, results review, import preview). Three notations are
// understood, and a bank may mix all three freely:
//
//   1. PRD §5's convention — <sup>/<sub> tags around normal characters
//      ("e<sup>x-1</sup>", "A<sup>T</sup>") with operators as literal
//      Unicode (¬ ∧ ∨ → ∀ ∃ √). Plain {text} interpolation escapes those
//      tags into visible angle brackets, so they are turned into real
//      elements here.
//   2. LaTeX between dollars — "$\frac{\pi}{2}$" inline, "$$...$$" on its
//      own line — rendered with KaTeX. Added because convention 1 cannot
//      express a fraction, a root's scope, or a limit at all: those arrive
//      from .docx/.pdf extraction as flattened nonsense ("f = 1 2π m k")
//      and there was no notation available to write them correctly by hand
//      afterwards.
//   3. Everything else, which stays literal text.
//
// Existing banks are unaffected: nothing is treated as maths unless it sits
// between dollars, so the many banks written in convention 1 keep rendering
// exactly as before, and no migration is needed.
//
// On the two rules this deliberately bends, both worth knowing before
// extending it:
//   - PRD §5 sets one face for the whole app. KaTeX must use its own fonts
//     to place a fraction bar or stretch a radical, so maths spans are not
//     in it. The exception is confined to .katex spans by KaTeX's own
//     stylesheet; all surrounding text is untouched, and globals.css pulls
//     the plain words KaTeX passes through back to the app's face.
//   - BANK_FORMAT.md previously said Unicode "not LaTeX". Both are now
//     accepted, LaTeX being opt-in per expression.
import type { ReactNode } from "react";
import katex from "katex";
// Extends KaTeX with \ce{...} (mhchem), which ships with KaTeX itself. Needed
// because chemistry and nuclear notation is otherwise laborious to write by
// hand: a nuclide is "\ce{^{13}_{6}C}" rather than "{}^{13}_{6}\mathrm{C}",
// and it also gets the spacing, bond and arrow conventions right in equations
// like "\ce{2H2 + O2 -> 2H2O}". Side-effect import: it registers the commands
// on the katex instance imported above, so it must come after it.
import "katex/contrib/mhchem";
import {
  DISPLAY_MATH,
  ESCAPED_DOLLAR,
  INLINE_MATH,
  SUP_SUB,
} from "@/lib/math-notation";

// Order matters: the escape comes first so "\$" can never open a maths span,
// and $$...$$ is tried before $...$ so display maths isn't read as an empty
// inline one. Built from the shared patterns in lib/math-notation.ts so the
// import screen's checker looks for expressions in exactly the places this
// draws them.
const SEGMENT = new RegExp(
  [ESCAPED_DOLLAR, SUP_SUB, DISPLAY_MATH, INLINE_MATH].join("|"),
  "gi",
);

export function MathText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  const regex = new RegExp(SEGMENT);
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const [whole, tag, tagContent, displayTex, inlineTex] = match;

    if (whole === "\\$") {
      parts.push("$");
    } else if (tag) {
      const Tag = tag.toLowerCase() as "sup" | "sub";
      parts.push(<Tag key={key++}>{tagContent}</Tag>);
    } else {
      const tex = displayTex ?? inlineTex;
      parts.push(
        <TeX key={key++} tex={tex} display={displayTex !== undefined} source={whole} />,
      );
    }
    lastIndex = match.index + whole.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return <>{parts}</>;
}

// KaTeX emits a block of markup rather than a React tree, so this is the one
// place the app injects HTML directly. It is safe specifically because the
// HTML is produced by KaTeX and never comes from the bank itself: with
// `trust: false` (the default) KaTeX refuses the only commands that can emit
// a URL or raw markup — \href, \url, \includegraphics, \htmlClass and
// friends — and escapes every character of the expression it renders. Bank
// text still reaches this component unescaped-by-us and untrusted; it is the
// KaTeX output, not the input, that is inserted.
//
// An expression KaTeX can't parse falls back to showing the source verbatim,
// dollars included, rather than KaTeX's red error markup: whoever is fixing
// the bank needs to see what they typed, and a test-taker should never be
// shown a rendering error in place of a question.
function TeX({ tex, display, source }: { tex: string; display: boolean; source: string }) {
  let html: string;
  try {
    html = katex.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      trust: false,
      strict: false, // tolerate the odd non-standard command instead of failing the whole expression
    });
  } catch {
    return <>{source}</>;
  }
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}
