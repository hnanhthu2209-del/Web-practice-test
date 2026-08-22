// Renders question/option/explanation text with support for the PRD §5
// math convention: <sup>/<sub> tags for exponents/indices (e.g.
// "e<sup>x-1</sup>"), everything else literal Unicode. Plain `{text}` JSX
// interpolation (used everywhere before this) escapes ALL text, so a typed
// <sup> tag showed up as literal angle brackets instead of a raised
// exponent — this fixes that without dangerouslySetInnerHTML: only the
// <sup>/<sub> tags themselves are turned into real elements, their
// contents are still inserted as plain text children (React escapes those
// normally), and anything that isn't a matched sup/sub tag is left as
// plain text too. No other HTML is ever interpreted — safe against
// imported or AI-generated content containing arbitrary markup.
import type { ReactNode } from "react";

const SUP_SUB = /<(sup|sub)>([\s\S]*?)<\/\1>/gi;

export function MathText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  const regex = new RegExp(SUP_SUB);
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const Tag = match[1].toLowerCase() as "sup" | "sub";
    parts.push(<Tag key={key++}>{match[2]}</Tag>);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return <>{parts}</>;
}
