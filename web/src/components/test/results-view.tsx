// Results/review screen, ported from the prototype's renderResults.
// Scoring itself already happened in scoreSession() (test-session.ts) —
// this is purely presentational.
"use client";

import { fmtTime, type ResultsData } from "@/lib/test-session";
import { MathText } from "@/components/math-text";

export function ResultsView({
  results,
  onBackToLibrary,
  onChangeSetup,
  onRetake,
}: {
  results: ResultsData;
  onBackToLibrary: () => void;
  onChangeSetup: () => void;
  onRetake: () => void;
}) {
  const r = results;

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{r.bankLabel} — results</h1>
          <p className="text-sm text-zinc-500">
            {r.autoSubmitted
              ? "Time ran out — submitted automatically with whatever was answered."
              : "Submitted manually."}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={onBackToLibrary} className="rounded border border-zinc-300 px-3 py-1.5 text-sm">
            Back to banks
          </button>
          <button onClick={onChangeSetup} className="rounded border border-zinc-300 px-3 py-1.5 text-sm">
            Change setup
          </button>
          <button onClick={onRetake} className="rounded bg-black px-3 py-1.5 text-sm font-medium text-white">
            New turn (reshuffled)
          </button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Score" value={`${r.correct} / ${r.total}`} sub={`${r.pct}% correct · ${r.points.toFixed(1)} / 10`} />
        <StatCard
          label="Result"
          value={r.pass ? "Pass" : "Fail"}
          valueClassName={r.pass ? "text-green-700" : "text-red-700"}
          sub={`threshold ${r.threshold}%`}
        />
        <StatCard
          label="Time used"
          value={fmtTime(r.timeUsedSec)}
          sub={r.timerOn && r.timeAllottedSec !== null ? `/ ${fmtTime(r.timeAllottedSec)}` : "no timer"}
        />
        <StatCard
          label="Flagged"
          value={String(r.review.filter((x) => x.flagged).length)}
          sub="marked for review"
        />
      </div>

      <h2 className="mb-3 font-semibold">Review</h2>
      <div className="space-y-3">
        {r.review.map((item, i) => (
          <div
            key={item.q.id}
            className={`rounded-lg border p-4 ${item.isCorrect ? "border-green-200" : "border-red-200"}`}
          >
            <div className="mb-2 flex items-center gap-2 text-sm">
              <span className="font-semibold">Q{i + 1}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  item.isCorrect
                    ? "bg-green-100 text-green-700"
                    : "bg-red-100 text-red-700"
                }`}
              >
                {item.isCorrect ? "Correct" : item.given ? "Incorrect" : "Unanswered"}
              </span>
              {item.flagged && <span className="text-amber-600">⚑ flagged</span>}
            </div>
            <div className="whitespace-pre-wrap text-sm">
              <MathText text={item.q.text} />
            </div>
            {item.q.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.q.image} alt="Question diagram" className="mt-2 max-w-full" />
            )}
            <div className="mt-3 space-y-1 text-sm">
              <div>
                <span className="text-zinc-500">Your answer: </span>
                <span className={item.isCorrect ? "text-green-700" : "text-red-700"}>
                  {item.given ? (
                    <>
                      {item.given}. <MathText text={item.q.options[item.given]} />
                    </>
                  ) : (
                    "— not answered"
                  )}
                </span>
              </div>
              {!item.isCorrect && (
                <div>
                  <span className="text-zinc-500">Correct answer: </span>
                  <span className="text-green-700">
                    {item.q.answer}. <MathText text={item.q.options[item.q.answer]} />
                  </span>
                </div>
              )}
            </div>
            {item.q.explain && (
              <div className="mt-3 rounded bg-zinc-50 p-3 text-sm text-zinc-700">
                <MathText text={item.q.explain} />
              </div>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}

function StatCard({
  label,
  value,
  sub,
  valueClassName,
}: {
  label: string;
  value: string;
  sub: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-lg border border-zinc-200 p-3">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-lg font-semibold ${valueClassName ?? ""}`}>{value}</div>
      <div className="text-xs text-zinc-400">{sub}</div>
    </div>
  );
}
