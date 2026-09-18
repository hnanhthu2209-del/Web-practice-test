// The "tidy the maths" panel in the import screen's Confirm & Fix box.
//
// Every suggestion here only changes spelling, never meaning — Unicode
// exponents to <sup>, LaTeX that was never wrapped in dollars — so one button
// applies the lot. Applying 900 of them across the banks was verified not to
// alter a single question, answer or parse error.
//
// Reconstructing maths that extraction destroyed was offered here too once,
// as a separate group needing individual confirmation. It's gone: the vision
// path handles that by reading the page image, where the structure still
// exists to be read rather than guessed at.
"use client";

import { useMemo, useState } from "react";
import { applyMathFixes, suggestMathFixes, type MathFix } from "@/lib/math-autofix";
import { MathText } from "@/components/math-text";

export function MathFixSuggestions({
  text,
  onApply,
}: {
  text: string;
  onApply: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const fixes = useMemo(() => suggestMathFixes(text), [text]);

  if (fixes.length === 0) return null;

  return (
    <div className="mt-3 rounded border border-sky-300 bg-sky-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          onClick={() => setOpen((v) => !v)}
          className="text-sm font-medium text-sky-900 underline-offset-2 hover:underline"
        >
          {open ? "▾" : "▸"} Tidy the maths — {fixes.length} suggestion
          {fixes.length === 1 ? "" : "s"}
        </button>
        <button
          onClick={() => onApply(applyMathFixes(text, fixes))}
          className="rounded bg-sky-700 px-3 py-1 text-xs font-medium text-white"
        >
          Apply all {fixes.length}
        </button>
      </div>

      {open && (
        <div className="mt-3">
          <p className="mb-2 text-xs text-sky-900">
            Each of these changes only how the notation is written, never what a
            question says.
          </p>
          <FixList fixes={fixes.slice(0, 10)} text={text} onApply={onApply} />
          {fixes.length > 10 && (
            <p className="mt-1 text-xs text-sky-800">
              …and {fixes.length - 10} more of the same kind.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function FixList({
  fixes,
  text,
  onApply,
}: {
  fixes: MathFix[];
  text: string;
  onApply: (next: string) => void;
}) {
  return (
    <ul className="space-y-2">
      {fixes.map((fix) => (
        <li
          key={`${fix.start}-${fix.label}`}
          className="rounded border-2 border-ink bg-white p-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink">{fix.label}</span>
            <code className="rounded bg-surface-sunken px-1 line-through">{fix.from}</code>
            <span className="text-ink-faint">→</span>
            <code className="rounded bg-surface-sunken px-1">{fix.to}</code>
            <span className="text-ink-faint">shows as</span>
            {/* Rendered by the component the live test uses, so this preview is
                exactly what a test-taker would see after applying. */}
            <span className="rounded border-2 border-ink px-1.5 py-0.5">
              <MathText text={fix.to} />
            </span>
            <button
              onClick={() => onApply(applyMathFixes(text, [fix]))}
              className="ml-auto rounded border-2 border-ink px-2 py-0.5 font-medium"
            >
              Apply
            </button>
          </div>
          <p className="mt-1 text-ink-soft">{fix.why}</p>
        </li>
      ))}
    </ul>
  );
}
