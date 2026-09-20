// Live test-taking screen, ported from the prototype's renderTest/
// startTimer/finishTest. All state (answers, flags, current question,
// remaining time) lives in this component's memory only — nothing is
// written to the DB or any storage until the user submits, matching PRD
// §4.7 ("in-progress tests are not persisted if abandoned").
//
// Styled from screen 1d of design-con-bo.html. The one piece worth knowing:
// a chosen answer is marked by the full treatment — ink outline, pink fill,
// solid shadow, pink letter badge — while unchosen rows keep a quiet grey
// outline. Earlier attempts tinted the background alone and were genuinely
// hard to see.
"use client";

import { useEffect, useRef, useState } from "react";
import { fmtTime, type SessionQuestion } from "@/lib/test-session";
import { MathText } from "@/components/math-text";
import { btnDanger, btnGhost, btnPrimary, card, display, shadowMd } from "@/components/ui/kit";

export function SessionView({
  bankLabel,
  questions,
  timerOn,
  timerMinutes,
  onFinish,
  onExit,
}: {
  bankLabel: string;
  questions: SessionQuestion[];
  timerOn: boolean;
  timerMinutes: number;
  onFinish: (result: {
    answers: Record<string, string>;
    flags: Record<string, boolean>;
    timeUsedSec: number;
    timeAllottedSec: number | null;
    autoSubmitted: boolean;
  }) => void;
  onExit: () => void;
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const timerTotalSec = timerOn ? timerMinutes * 60 : null;
  const [timeRemainingSec, setTimeRemainingSec] = useState<number | null>(timerTotalSec);
  // Date.now() is impure, so it can't run during render — recorded via
  // effect on mount instead, which is early enough that no user action
  // (and therefore no call to finish()) can happen before it's set.
  const startedAtRef = useRef<number | null>(null);
  const finishedRef = useRef(false);
  useEffect(() => {
    startedAtRef.current = Date.now();
  }, []);

  const total = questions.length;
  const q = questions[currentIndex];
  const answeredCount = Object.keys(answers).length;

  function finish(autoSubmitted: boolean) {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const timeUsedSec = timerOn
      ? (timerTotalSec ?? 0) - (timeRemainingSec ?? 0)
      : Math.round((Date.now() - (startedAtRef.current ?? Date.now())) / 1000);
    onFinish({ answers, flags, timeUsedSec, timeAllottedSec: timerTotalSec, autoSubmitted });
  }

  // The interval below is only set up once (on timerOn), so its callback
  // would otherwise close over the answers/flags/timeRemainingSec from that
  // first render forever. Routing auto-submit through a ref that's kept in
  // sync via effect (not during render — refs can't be written there)
  // keeps it reading current state instead.
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });

  useEffect(() => {
    if (!timerOn) return;
    const handle = setInterval(() => {
      setTimeRemainingSec((prev) => {
        if (prev === null) return prev;
        if (prev <= 1) {
          clearInterval(handle);
          finishRef.current(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(handle);
  }, [timerOn]);

  function handleSubmit() {
    const unanswered = total - answeredCount;
    if (unanswered > 0) {
      const confirmed = window.confirm(
        `Submit with ${unanswered} unanswered? They'll be marked wrong, same as a real exam.`,
      );
      if (!confirmed) return;
    }
    finish(false);
  }

  function handleExit() {
    const confirmed = window.confirm(
      "Leave this test? Your answers so far won't be saved.",
    );
    if (confirmed) onExit();
  }

  const timerCritical = timeRemainingSec !== null && timeRemainingSec <= 60;
  const timerWarning = timeRemainingSec !== null && timeRemainingSec <= 300;

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 p-3 sm:p-5">
      <div className={`${card} mb-4 overflow-hidden p-0`}>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-2.5">
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold">{bankLabel}</div>
            <div className="text-xs text-ink-soft">
              {answeredCount} / {total} answered
            </div>
          </div>
          <div className="justify-self-center">
            {timerOn && timeRemainingSec !== null && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border-2 border-ink px-3 py-1 font-mono text-base font-bold ${
                  timerCritical
                    ? "bg-pink text-ink"
                    : timerWarning
                      ? "bg-yellow-soft text-ink"
                      : "bg-paper text-ink"
                }`}
              >
                <span aria-hidden>⏱</span>
                {fmtTime(timeRemainingSec)}
              </span>
            )}
          </div>
          <button onClick={handleExit} className={`${btnDanger} justify-self-end px-3 py-1 text-xs`}>
            Exit test
          </button>
        </div>
        {/* How far through the paper you are, read at a glance. */}
        <div className="h-2 border-t-2 border-ink bg-surface-sunken">
          <div
            className="h-full bg-green transition-[width] duration-300"
            style={{ width: `${total ? ((currentIndex + 1) / total) * 100 : 0}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_232px]">
        <div>
          <div className={`${card} rounded-[16px] p-4 sm:p-5`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-ink px-3 py-1 text-[10px] font-bold tracking-[0.09em] text-paper">
                QUESTION {currentIndex + 1} OF {total}
              </span>
              <button
                onClick={() => setFlags((f) => ({ ...f, [q.id]: !f[q.id] }))}
                className={`inline-flex items-center gap-1.5 rounded-full border-2 border-ink px-3 py-1 text-[11px] font-semibold transition-colors ${
                  flags[q.id] ? "bg-yellow text-ink" : "bg-paper text-ink hover:bg-yellow-soft"
                }`}
              >
                <span aria-hidden>⚑</span>
                {flags[q.id] ? "Flagged" : "Flag for review"}
              </button>
            </div>

            {/* Plain Arial, regular weight, only a little larger than the
                options. The design sets question text in heavy Baloo at
                25px, which looks right on an artboard holding one question
                and wrong on the fortieth of a real paper: a rounded display
                face that size is shouting, and bold carries no meaning when
                every question has it. What marks the stem out is its
                position and the "QUESTION n OF m" chip above it, not its
                size, so the size only has to be enough to lead the eye. */}
            <div className="text-[17px] leading-[1.5] text-pretty whitespace-pre-wrap sm:text-[18px]">
              <MathText text={q.text} />
            </div>

            {q.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={q.image}
                alt="Question diagram"
                className="mt-4 max-w-full rounded-[14px] border-2 border-ink"
              />
            )}

            <div className="mt-4 flex flex-col gap-2">
              {q.order.map((letter) => {
                const chosen = answers[q.id] === letter;
                return (
                  <button
                    key={letter}
                    onClick={() => setAnswers((a) => ({ ...a, [q.id]: letter }))}
                    className={`flex items-center gap-3 rounded-[12px] border-2 px-3.5 py-2.5 text-left transition-all ${
                      chosen
                        ? `border-ink bg-pink-soft ${shadowMd}`
                        : "border-line bg-surface hover:border-ink-faint"
                    }`}
                  >
                    <span
                      className={`grid h-7 w-7 flex-none place-items-center rounded-[8px] border-2 border-ink ${display} text-xs ${
                        chosen ? "bg-pink" : "bg-paper"
                      }`}
                    >
                      {letter}
                    </span>
                    <span className="text-[15px] leading-[1.45] font-medium">
                      <MathText text={q.options[letter]} />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                disabled={currentIndex === 0}
                className={`${btnGhost} px-3 py-1.5 text-xs`}
              >
                ← Previous
              </button>
              <button
                onClick={() => setCurrentIndex((i) => Math.min(total - 1, i + 1))}
                disabled={currentIndex === total - 1}
                className={`${btnGhost} px-3 py-1.5 text-xs`}
              >
                Next →
              </button>
            </div>
          </div>

          <button onClick={handleSubmit} className={`${btnPrimary} mt-3 w-full py-2.5 text-sm`}>
            Submit test
          </button>
        </div>

        <div className={`${card} h-fit p-3`}>
          <div className={`${display} mb-2 text-sm`}>Questions</div>
          <div className="grid grid-cols-5 gap-1">
            {questions.map((qq, i) => {
              const isCurrent = i === currentIndex;
              const isAnswered = !!answers[qq.id];
              const isFlagged = !!flags[qq.id];
              return (
                <button
                  key={qq.id}
                  onClick={() => setCurrentIndex(i)}
                  aria-current={isCurrent ? "true" : undefined}
                  className={`aspect-square rounded-[8px] border-2 border-ink text-[11px] font-bold transition-colors ${
                    isCurrent
                      ? "bg-pink text-ink"
                      : isAnswered
                        ? "bg-ink text-paper"
                        : isFlagged
                          ? "bg-yellow-soft text-ink"
                          : "bg-paper text-ink-soft"
                  }`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <div className="mt-2.5 space-y-1 text-[11px] text-ink-soft">
            <Legend swatch="bg-ink" label="Answered" />
            <Legend swatch="bg-paper" label="Unanswered" />
            <Legend swatch="bg-yellow-soft" label="Flagged" />
            <Legend swatch="bg-pink" label="Current" />
          </div>
        </div>
      </div>
    </main>
  );
}

function Legend({ swatch, label }: { swatch: string; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`h-3 w-3 rounded-[4px] border-2 border-ink ${swatch}`} />
      {label}
    </div>
  );
}
