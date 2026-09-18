// Results/review screen, ported from the prototype's renderResults.
// Scoring itself already happened in scoreSession() (test-session.ts) —
// this is purely presentational.
//
// Styled from screen 1e of design-con-bo.html, which adds two things the
// screen didn't have: a filter across the review list (All / Wrong /
// Flagged), because after a 50-question paper the wrong ones are the only
// ones worth reading; and a line from the mascot that responds to how it
// went, since a bare "0 / 30" is a bleak thing to be handed.
"use client";

import Image from "next/image";
import { useState } from "react";
import { fmtTime, type ResultsData } from "@/lib/test-session";
import { MathText } from "@/components/math-text";
import { btnGhost, btnPrimary, card, display, shadowSm } from "@/components/ui/kit";

type Filter = "all" | "wrong" | "flagged";

/** What the cow says, by how the attempt went. */
function mascotLine(pct: number, answered: number): string {
  if (answered === 0) return "Ôi không… chưa câu nào được chọn. Làm lại một lượt nhé, bò ở đây chờ bạn!";
  if (pct >= 90) return "Xuất sắc! Bò tự hào về bạn lắm đó.";
  if (pct >= 70) return "Tốt lắm! Xem lại vài câu sai là ổn ngay.";
  if (pct >= 50) return "Qua rồi nhé! Ôn thêm mấy câu sai cho chắc.";
  return "Chưa đạt, nhưng không sao — xem lại câu sai rồi thử lại nhé!";
}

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
  const [filter, setFilter] = useState<Filter>("all");

  const wrongCount = r.review.filter((x) => !x.isCorrect).length;
  const flaggedCount = r.review.filter((x) => x.flagged).length;
  const answeredCount = r.review.filter((x) => x.given).length;

  const shown = r.review.filter((item) =>
    filter === "wrong" ? !item.isCorrect : filter === "flagged" ? item.flagged : true,
  );

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 p-4 sm:p-6">
      <div className={`${card} mb-5 overflow-hidden p-0`}>
        <div className="flex flex-col gap-4 sm:flex-row">
          {/* The headline number, on its own field of colour so pass and
              fail are legible before a single word is read. */}
          <div
            className={`flex flex-col items-center justify-center gap-1 p-6 sm:w-[210px] sm:border-r-2 sm:border-ink ${
              r.pass ? "bg-green-soft" : "bg-pink-soft"
            }`}
          >
            <div className={`${display} text-[44px] leading-none`}>{r.pct}%</div>
            <div className="text-xs font-medium text-ink-soft">correct</div>
            <div
              className={`mt-2 rounded-full border-2 border-ink px-3.5 py-1 text-sm font-bold ${
                r.pass ? "bg-green text-paper" : "bg-pink text-ink"
              }`}
            >
              {r.pass ? "Pass" : "Fail"}
            </div>
            <div className="mt-1 text-center text-[11px] text-ink-soft">
              threshold {r.threshold}%
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col justify-center gap-3 p-5">
            <div>
              <h1 className={`${display} text-xl`}>{r.bankLabel} — results</h1>
              <p className="text-sm text-ink-soft">
                {r.autoSubmitted
                  ? "Time ran out — submitted automatically with whatever was answered."
                  : "Submitted manually."}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="h-10 w-10 flex-none overflow-hidden rounded-full border-2 border-ink bg-surface-sunken">
                <Image src="/cow-mascot.png" alt="" width={40} height={40} className="h-full w-full object-cover" />
              </div>
              <p className="rounded-[14px] border-2 border-ink bg-yellow-soft px-3 py-2 text-sm">
                {mascotLine(r.pct, answeredCount)}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button onClick={onBackToLibrary} className={`${btnGhost} text-sm`}>
                Back to banks
              </button>
              <button onClick={onChangeSetup} className={`${btnGhost} text-sm`}>
                Change setup
              </button>
              <button onClick={onRetake} className={`${btnPrimary} text-sm`}>
                New turn (reshuffled)
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="SCORE" value={`${r.correct} / ${r.total}`} sub={`${r.points.toFixed(1)} / 10`} tone="bg-surface" />
        <StatCard
          label="RESULT"
          value={r.pass ? "Pass" : "Fail"}
          sub={`threshold ${r.threshold}%`}
          tone={r.pass ? "bg-green-soft" : "bg-pink-soft"}
        />
        <StatCard
          label="TIME USED"
          value={fmtTime(r.timeUsedSec)}
          sub={r.timerOn && r.timeAllottedSec !== null ? `of ${fmtTime(r.timeAllottedSec)}` : "no timer"}
          tone="bg-surface"
        />
        <StatCard label="FLAGGED" value={String(flaggedCount)} sub="marked for review" tone="bg-yellow-soft" />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className={`${display} mr-1 text-lg`}>Review</h2>
        <FilterChip active={filter === "all"} onClick={() => setFilter("all")} label={`All ${r.total}`} />
        <FilterChip active={filter === "wrong"} onClick={() => setFilter("wrong")} label={`Wrong ${wrongCount}`} />
        <FilterChip active={filter === "flagged"} onClick={() => setFilter("flagged")} label={`Flagged ${flaggedCount}`} />
      </div>

      {shown.length === 0 && (
        <div className={`${card} p-6 text-center text-sm text-ink-soft`}>
          {filter === "wrong" ? "Nothing wrong — every question was correct." : "Nothing flagged in this attempt."}
        </div>
      )}

      <div className="space-y-3">
        {shown.map((item) => {
          // Numbered by position in the whole attempt, not in the filtered
          // view, so "Q7" still means the same question after filtering.
          const number = r.review.indexOf(item) + 1;
          return (
            <div
              key={item.q.id}
              className={`rounded-[16px] border-2 border-ink p-4 ${item.isCorrect ? "bg-green-soft" : "bg-pink-soft"}`}
            >
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className={`${display} grid h-8 min-w-8 place-items-center rounded-[10px] border-2 border-ink bg-surface px-1.5 text-sm`}>
                  Q{number}
                </span>
                <span
                  className={`rounded-full border-2 px-3 py-0.5 text-[11px] font-bold ${
                    item.isCorrect
                      ? "border-green bg-surface text-green-deep"
                      : "border-pink-mid bg-surface text-pink-deep"
                  }`}
                >
                  {item.isCorrect ? "Correct" : item.given ? "Incorrect" : "Unanswered"}
                </span>
                {item.flagged && (
                  <span className="rounded-full border-2 border-ink bg-yellow px-3 py-0.5 text-[11px] font-bold">
                    ⚑ flagged
                  </span>
                )}
              </div>

              <div className="text-sm font-medium whitespace-pre-wrap">
                <MathText text={item.q.text} />
              </div>
              {item.q.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.q.image} alt="Question diagram" className="mt-2 max-w-full rounded-[12px] border-2 border-ink" />
              )}

              <div className="mt-3 space-y-2">
                <AnswerRow
                  icon={item.isCorrect ? "✓" : "✕"}
                  tone={item.isCorrect ? "green" : "pink"}
                  label="Your answer"
                  body={
                    item.given ? (
                      <>
                        {item.given}. <MathText text={item.q.options[item.given]} />
                      </>
                    ) : (
                      "— not answered"
                    )
                  }
                />
                {!item.isCorrect && (
                  <AnswerRow
                    icon="✓"
                    tone="green"
                    label="Correct answer"
                    body={
                      <>
                        {item.q.answer}. <MathText text={item.q.options[item.q.answer]} />
                      </>
                    }
                  />
                )}
              </div>

              {item.q.explain && (
                <div className="mt-3 rounded-[12px] border-2 border-ink bg-surface p-3 text-sm">
                  <MathText text={item.q.explain} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </main>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border-2 border-ink px-3.5 py-1 text-xs font-semibold transition-colors ${
        active ? "bg-ink text-paper" : "bg-surface text-ink hover:bg-surface-sunken"
      }`}
    >
      {label}
    </button>
  );
}

function StatCard({ label, value, sub, tone }: { label: string; value: string; sub: string; tone: string }) {
  return (
    <div className={`${tone} ${shadowSm} rounded-[14px] border-2 border-ink p-3`}>
      <div className="text-[10px] font-medium tracking-wide text-ink-soft">{label}</div>
      <div className={`${display} text-lg`}>{value}</div>
      <div className="text-[11px] text-ink-faint">{sub}</div>
    </div>
  );
}

function AnswerRow({
  icon,
  tone,
  label,
  body,
}: {
  icon: string;
  tone: "green" | "pink";
  label: string;
  body: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2 text-sm">
      <span
        className={`mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-full border-2 border-ink text-[11px] font-extrabold ${
          tone === "green" ? "bg-green-soft text-green-deep" : "bg-surface text-pink-deep"
        }`}
        aria-hidden
      >
        {icon}
      </span>
      <span>
        <span className="text-ink-soft">{label}: </span>
        {body}
      </span>
    </div>
  );
}
