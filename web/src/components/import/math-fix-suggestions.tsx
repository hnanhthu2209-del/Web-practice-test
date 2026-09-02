// The "write the maths for me" panel in the import screen's Confirm & Fix box.
//
// Suggestions come from lib/math-autofix.ts in two kinds and are presented as
// two separate groups on purpose, because they carry different risk:
//
//   mechanical — only the spelling changes, so these get a single "apply all"
//     button. Applying 900 of them across a bank was verified not to alter a
//     single question, answer or parse error.
//   guess — the rewrite reconstructs something extraction destroyed. Each is
//     shown beside the original text with its reasoning and applied on its
//     own; there is deliberately no bulk button, because accepting a
//     reconstruction is a judgement about what the question means and that
//     belongs to the person who can check it against the source.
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

  const mechanical = fixes.filter((f) => f.confidence === "mechanical");
  const guesses = fixes.filter((f) => f.confidence === "guess");

  return (
    <div className="mt-3 rounded border border-sky-300 bg-sky-50 p-3">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-sm font-medium text-sky-900 underline-offset-2 hover:underline"
      >
        {open ? "▾" : "▸"} Write maths for me — {fixes.length} suggestion
        {fixes.length === 1 ? "" : "s"}
        {guesses.length > 0 && ` (${guesses.length} needing a check)`}
      </button>

      {open && (
        <div className="mt-3 space-y-4">
          {mechanical.length > 0 && (
            <section>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-sky-900">
                  <strong>{mechanical.length} safe to apply.</strong> Only the spelling
                  changes — nothing here alters what a question says.
                </p>
                <button
                  onClick={() => onApply(applyMathFixes(text, mechanical))}
                  className="rounded bg-sky-700 px-3 py-1 text-xs font-medium text-white"
                >
                  Apply all {mechanical.length}
                </button>
              </div>
              <FixList fixes={mechanical.slice(0, 8)} text={text} onApply={onApply} />
              {mechanical.length > 8 && (
                <p className="mt-1 text-xs text-sky-800">
                  …and {mechanical.length - 8} more of the same kind.
                </p>
              )}
            </section>
          )}

          {guesses.length > 0 && (
            <section>
              <p className="mb-2 text-xs text-amber-900">
                <strong>{guesses.length} rebuilt from a guess.</strong> Extraction destroyed
                the original structure, so check each against the source paper before
                applying — there is no “apply all” for these on purpose.
              </p>
              <FixList fixes={guesses} text={text} onApply={onApply} />
            </section>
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
          className="rounded border border-zinc-200 bg-white p-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-zinc-700">{fix.label}</span>
            <code className="rounded bg-zinc-100 px-1 line-through">{fix.from}</code>
            <span className="text-zinc-400">→</span>
            <code className="rounded bg-zinc-100 px-1">{fix.to}</code>
            <span className="text-zinc-400">shows as</span>
            {/* Rendered by the component the live test uses, so this preview is
                exactly what a test-taker would see after applying. */}
            <span className="rounded border border-zinc-200 px-1.5 py-0.5">
              <MathText text={fix.to} />
            </span>
            <button
              onClick={() => onApply(applyMathFixes(text, [fix]))}
              className="ml-auto rounded border border-zinc-300 px-2 py-0.5 font-medium"
            >
              Apply
            </button>
          </div>
          <p className="mt-1 text-zinc-500">{fix.why}</p>
        </li>
      ))}
    </ul>
  );
}
