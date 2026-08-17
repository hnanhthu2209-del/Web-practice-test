// One subject's card in the library grid. Exactly three actions per PRD
// §4.2 ("simplified subject cards"): Take test, + Import bank, Delete
// subject — bank switching/renaming/deleting lives on the setup screen
// instead, not here.
"use client";

import Link from "next/link";
import { useTransition } from "react";
import { deleteSubject } from "@/app/actions";
import { runAction } from "@/lib/run-action";
import type { LibrarySubject } from "@/lib/data/library";

export function SubjectCard({ subject }: { subject: LibrarySubject }) {
  const [isPending, startTransition] = useTransition();
  const hasBanks = subject.banks.length > 0;
  const questionCount = subject.banks.reduce((sum, b) => sum + b.question_count, 0);

  function handleDelete() {
    const bankWord = subject.banks.length === 1 ? "bank" : "banks";
    const confirmed = window.confirm(
      `Delete "${subject.name}"? This removes all ${subject.banks.length} ${bankWord} (${questionCount} questions total) — this can't be undone.`,
    );
    if (!confirmed) return;
    startTransition(() => runAction(() => deleteSubject(subject.id)));
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-4">
      <span className="font-semibold">{subject.name}</span>
      <span className="text-sm text-zinc-500">
        {subject.banks.length} bank{subject.banks.length === 1 ? "" : "s"} ·{" "}
        {questionCount} question{questionCount === 1 ? "" : "s"} total
      </span>
      {!hasBanks && (
        <span className="text-sm text-zinc-400">No banks imported yet.</span>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {hasBanks && (
          <Link
            href={`/subjects/${subject.id}/setup`}
            className="rounded bg-black px-3 py-1 text-sm font-medium text-white"
          >
            Take test
          </Link>
        )}
        <Link
          href={`/import?subject=${subject.id}`}
          className="rounded border border-zinc-300 px-3 py-1 text-sm"
        >
          + Import bank
        </Link>
        <button
          onClick={handleDelete}
          disabled={isPending}
          className="rounded border border-red-300 px-3 py-1 text-sm text-red-700 disabled:opacity-50"
        >
          Delete subject
        </button>
      </div>
    </div>
  );
}
