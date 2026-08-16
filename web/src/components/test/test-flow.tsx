// State machine tying setup -> live test -> results together, mirroring the
// prototype's single State object with a `view` field. Everything here is
// in-memory React state and nothing is written anywhere until submit
// (PRD §4.7) — reloading this page mid-test loses it, same as the
// prototype, because there's no persistence layer to lose it *from*.
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getBankQuestionsForTest } from "@/app/subjects/[subjectId]/test-actions";
import { buildSession, scoreSession, type ResultsData, type SessionQuestion, type SetupConfig } from "@/lib/test-session";
import type { Bank } from "@/lib/types";
import { SetupView } from "./setup-view";
import { SessionView } from "./session-view";
import { ResultsView } from "./results-view";

function defaultConfig(bank: Bank | undefined): SetupConfig {
  return {
    countMode: "all",
    customCount: Math.min(10, bank?.question_count ?? 1),
    shuffleQuestions: true,
    shuffleOptions: true,
    timerOn: false,
    timerMinutes: 45,
    passThreshold: 50,
  };
}

type View = "setup" | "test" | "results";

export function TestFlow({
  subject,
  initialBanks,
  initialBankId,
}: {
  subject: { id: string; name: string };
  initialBanks: Bank[];
  initialBankId?: string;
}) {
  const router = useRouter();
  const [banks, setBanks] = useState(initialBanks);
  const startingBankId =
    initialBankId && initialBanks.some((b) => b.id === initialBankId)
      ? initialBankId
      : initialBanks[0]?.id;
  const [bankId, setBankId] = useState(startingBankId ?? "");
  const [config, setConfig] = useState<SetupConfig>(() =>
    defaultConfig(initialBanks.find((b) => b.id === startingBankId)),
  );
  const [view, setView] = useState<View>("setup");
  const [isStarting, setIsStarting] = useState(false);
  const [sessionQuestions, setSessionQuestions] = useState<SessionQuestion[]>([]);
  const [sessionMeta, setSessionMeta] = useState<{
    bankLabel: string;
    timerOn: boolean;
    timerMinutes: number;
    passThreshold: number;
  } | null>(null);
  const [results, setResults] = useState<ResultsData | null>(null);

  // Redirecting is a side effect, so it happens in an effect rather than
  // during render (deleting the last bank from the setup screen is what
  // triggers this — nothing left here to configure a test for).
  useEffect(() => {
    if (banks.length === 0) router.push("/");
  }, [banks.length, router]);
  if (banks.length === 0) return null;

  const currentBank = banks.find((b) => b.id === bankId);

  async function startTest() {
    if (!currentBank) return;
    setIsStarting(true);
    try {
      const { questions } = await getBankQuestionsForTest(currentBank.id);
      const built = buildSession(questions, config);
      setSessionQuestions(built);
      setSessionMeta({
        bankLabel: `${subject.name} · ${currentBank.name}`,
        timerOn: config.timerOn,
        timerMinutes: config.timerMinutes,
        passThreshold: config.passThreshold,
      });
      setView("test");
    } finally {
      setIsStarting(false);
    }
  }

  if (view === "test" && sessionMeta) {
    return (
      <SessionView
        bankLabel={sessionMeta.bankLabel}
        questions={sessionQuestions}
        timerOn={sessionMeta.timerOn}
        timerMinutes={sessionMeta.timerMinutes}
        onExit={() => setView("setup")}
        onFinish={({ answers, flags, timeUsedSec, timeAllottedSec, autoSubmitted }) => {
          setResults(
            scoreSession(sessionQuestions, answers, flags, {
              bankLabel: sessionMeta.bankLabel,
              passThreshold: sessionMeta.passThreshold,
              timerOn: sessionMeta.timerOn,
              timeUsedSec,
              timeAllottedSec,
              autoSubmitted,
            }),
          );
          setView("results");
        }}
      />
    );
  }

  if (view === "results" && results) {
    return (
      <ResultsView
        results={results}
        onBackToLibrary={() => router.push("/")}
        onChangeSetup={() => setView("setup")}
        onRetake={() => {
          void startTest();
        }}
      />
    );
  }

  return (
    <SetupView
      subjectName={subject.name}
      banks={banks}
      bankId={bankId}
      onBankChange={(id) => {
        setBankId(id);
        setConfig(defaultConfig(banks.find((b) => b.id === id)));
      }}
      onBankRenamed={(id, name) =>
        setBanks((prev) => prev.map((b) => (b.id === id ? { ...b, name } : b)))
      }
      onBankDeleted={(id) => {
        setBanks((prev) => {
          const remaining = prev.filter((b) => b.id !== id);
          if (id === bankId && remaining.length > 0) setBankId(remaining[0].id);
          return remaining;
        });
      }}
      config={config}
      onConfigChange={setConfig}
      onCancel={() => router.push("/")}
      onStart={() => {
        if (!isStarting) void startTest();
      }}
      starting={isStarting}
    />
  );
}
