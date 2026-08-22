// Live test-taking screen, ported from the prototype's renderTest/
// startTimer/finishTest. All state (answers, flags, current question,
// remaining time) lives in this component's memory only — nothing is
// written to the DB or any storage until the user submits, matching PRD
// §4.7 ("in-progress tests are not persisted if abandoned").
"use client";

import { useEffect, useRef, useState } from "react";
import { fmtTime, type SessionQuestion } from "@/lib/test-session";
import { MathText } from "@/components/math-text";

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
    <main className="mx-auto w-full max-w-4xl flex-1 p-6">
      <div className="mb-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-zinc-200 pb-3">
        <div>
          <div className="font-medium">{bankLabel}</div>
          <div className="text-sm text-zinc-500">
            {answeredCount} / {total} answered
          </div>
        </div>
        <div className="justify-self-center">
          {timerOn && timeRemainingSec !== null && (
            <span
              className={`font-mono text-lg ${timerCritical ? "text-red-600" : timerWarning ? "text-amber-600" : ""}`}
            >
              {fmtTime(timeRemainingSec)}
            </span>
          )}
        </div>
        <button
          onClick={handleExit}
          className="justify-self-end rounded border border-red-300 px-3 py-1 text-sm text-red-700"
        >
          Exit test
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-[1fr_220px]">
        <div>
          <div className="rounded-lg border border-zinc-200 p-5">
            <div className="mb-2 text-xs font-medium text-zinc-400">
              QUESTION {currentIndex + 1} OF {total}
              {flags[q.id] && <span className="ml-2 text-amber-600">· flagged</span>}
            </div>
            <div className="whitespace-pre-wrap text-base">
              <MathText text={q.text} />
            </div>
            {q.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={q.image} alt="Question diagram" className="mt-3 max-w-full" />
            )}
            <div className="mt-4 flex flex-col gap-2">
              {q.order.map((letter) => (
                <button
                  key={letter}
                  onClick={() => setAnswers((a) => ({ ...a, [q.id]: letter }))}
                  className={`flex items-start gap-3 rounded border-2 px-3 py-2 text-left text-sm transition-colors ${
                    answers[q.id] === letter
                      ? "border-zinc-800 bg-zinc-200 text-zinc-900"
                      : "border-zinc-200 hover:border-zinc-400"
                  }`}
                >
                  <span className="font-semibold">{letter}</span>
                  <span>
                    <MathText text={q.options[letter]} />
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between">
              <button
                onClick={() => setFlags((f) => ({ ...f, [q.id]: !f[q.id] }))}
                className={`rounded border px-3 py-1 text-xs ${
                  flags[q.id] ? "border-amber-400 bg-amber-50 text-amber-700" : "border-zinc-300"
                }`}
              >
                {flags[q.id] ? "Flagged" : "Flag for review"}
              </button>
              <div className="flex gap-2">
                <button
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  disabled={currentIndex === 0}
                  className="rounded border border-zinc-300 px-3 py-1 text-sm disabled:opacity-40"
                >
                  ← Previous
                </button>
                <button
                  onClick={() => setCurrentIndex((i) => Math.min(total - 1, i + 1))}
                  disabled={currentIndex === total - 1}
                  className="rounded border border-zinc-300 px-3 py-1 text-sm disabled:opacity-40"
                >
                  Next →
                </button>
              </div>
            </div>
          </div>
          <button
            onClick={handleSubmit}
            className="mt-4 w-full rounded bg-black py-3 text-sm font-medium text-white"
          >
            Submit test
          </button>
        </div>

        <div className="rounded-lg border border-zinc-200 p-4">
          <div className="mb-2 text-sm font-medium">Questions</div>
          <div className="grid grid-cols-5 gap-1.5">
            {questions.map((qq, i) => {
              const isCurrent = i === currentIndex;
              const isAnswered = !!answers[qq.id];
              const isFlagged = !!flags[qq.id];
              return (
                <button
                  key={qq.id}
                  onClick={() => setCurrentIndex(i)}
                  className={`aspect-square rounded text-xs font-medium ${
                    isCurrent
                      ? "ring-2 ring-black"
                      : ""
                  } ${
                    isAnswered ? "bg-zinc-800 text-white" : "bg-zinc-100 text-zinc-600"
                  } ${isFlagged ? "outline outline-2 outline-amber-400" : ""}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <div className="mt-3 space-y-1 text-xs text-zinc-500">
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-zinc-800" /> Answered
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-zinc-100" /> Unanswered
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-zinc-100 outline outline-2 outline-amber-400" /> Flagged
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
