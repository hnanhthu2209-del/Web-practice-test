// One subject's card in the library grid. Exactly three actions per PRD
// §4.2 ("simplified subject cards"): Take test, + Import bank, Delete
// subject — bank switching/renaming/deleting lives on the setup screen
// instead, not here.
//
// Styled from the subject cards in design-con-bo.html. The design also shows
// a "last attempt" line ("Lần gần nhất: 32/50 · 64%"); there is no attempts
// table in the schema yet, so that line is left out rather than filled with
// something invented.
"use client";

import Link from "next/link";
import { useTransition } from "react";
import { deleteSubject } from "@/app/actions";
import { runAction } from "@/lib/run-action";
import type { LibrarySubject } from "@/lib/data/library";
import { btnDanger, btnGhost, btnPrimary, card, display } from "@/components/ui/kit";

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
    <div className={`${card} flex flex-col gap-1 p-4`}>
      <span className={`${display} text-lg`}>{subject.name}</span>
      <span className="text-sm text-ink-soft">
        {subject.banks.length} bank{subject.banks.length === 1 ? "" : "s"} ·{" "}
        {questionCount} question{questionCount === 1 ? "" : "s"} total
      </span>
      {!hasBanks && <span className="text-sm text-ink-faint">No banks imported yet.</span>}
      <div className="mt-3 flex flex-wrap gap-2">
        {hasBanks && (
          <Link href={`/subjects/${subject.id}/setup`} className={`${btnPrimary} px-4 py-1.5 text-sm`}>
            Take test
          </Link>
        )}
        <Link href={`/import?subject=${subject.id}`} className={`${btnGhost} px-3.5 py-1.5 text-sm`}>
          + Import bank
        </Link>
        <button
          onClick={handleDelete}
          disabled={isPending}
          className={`${btnDanger} px-3.5 py-1.5 text-sm`}
        >
          Delete subject
        </button>
      </div>
    </div>
  );
}
