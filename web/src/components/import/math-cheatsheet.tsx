// Collapsed notation reference, shown under the "Confirm & fix" editor.
//
// Fixing extracted maths by hand is the normal case (the app deliberately
// never guesses a repair — see lib/math-warnings.ts for why), and the whole
// job is retyping a handful of shapes: a fraction, a root, a nuclide. Having
// them here, next to the box being edited and rendered exactly as the test
// will render them, is the difference between a quick fix and a detour
// through BANK_FORMAT.md.
"use client";

import { useState } from "react";
import { MathText } from "@/components/math-text";

const ENTRIES: { what: string; write: string }[] = [
  { what: "Fraction", write: String.raw`$\frac{1}{2\pi}$` },
  { what: "Square root", write: String.raw`$\sqrt{k/m}$` },
  { what: "Both together", write: String.raw`$f = \frac{1}{2\pi}\sqrt{\frac{k}{m}}$` },
  { what: "Power / index", write: String.raw`$x^{n-1}$, $a_n$` },
  { what: "Nuclide", write: String.raw`$\ce{^{13}_{6}C}$` },
  { what: "Chemical equation", write: String.raw`$\ce{2H2 + O2 -> 2H2O}$` },
  { what: "Integral", write: String.raw`$\int_0^1 x^2\,dx$` },
  { what: "Limit", write: String.raw`$\lim_{x\to 0}\frac{\sin x}{x}$` },
  { what: "Matrix", write: String.raw`$\begin{bmatrix}1&2\\3&4\end{bmatrix}$` },
  { what: "Literal dollar sign", write: String.raw`\$5` },
];

export function MathCheatsheet() {
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-3 border-t border-zinc-200 pt-3">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-sm font-medium text-zinc-700 underline-offset-2 hover:underline"
      >
        {open ? "▾" : "▸"} Writing maths ({ENTRIES.length} patterns)
      </button>

      {open && (
        <div className="mt-2">
          <p className="mb-2 text-xs text-zinc-500">
            Anything between <code>$…$</code> is rendered as maths. Everything else stays
            plain text, so only reach for this where plain text can&rsquo;t cope — a
            fraction, a root&rsquo;s scope, a nuclide. Symbols Arial already has
            (¬ ∧ ∨ → ∀ ∃ √) are fine as they are.
          </p>
          <table className="w-full text-left text-xs">
            <thead className="text-zinc-500">
              <tr>
                <th className="py-1 pr-3 font-medium">For</th>
                <th className="py-1 pr-3 font-medium">Type this</th>
                <th className="py-1 font-medium">Shows as</th>
              </tr>
            </thead>
            <tbody>
              {ENTRIES.map((entry) => (
                <tr key={entry.what} className="border-t border-zinc-100 align-middle">
                  <td className="py-1.5 pr-3 whitespace-nowrap text-zinc-600">{entry.what}</td>
                  <td className="py-1.5 pr-3">
                    <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono">{entry.write}</code>
                  </td>
                  {/* Rendered by the same component the live test uses, so what's
                      previewed here is exactly what a test-taker will see. */}
                  <td className="py-1.5">
                    <MathText text={entry.write} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
