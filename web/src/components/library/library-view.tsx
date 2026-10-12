// The home page's interactive body (PRD §4.2: Term -> Subject -> Bank
// library). page.tsx fetches the data server-side and hands it to this
// Client Component, since adding/deleting terms and subjects needs local
// UI state (which inline form is open) that a Server Component can't hold.
//
// Styled from screen 1b of design-con-bo.html: a greeting card with the
// mascot, then each term as a section of subject cards. The design's three
// counts (SUBJECTS / BANKS / QUESTIONS) sat beside the greeting and were
// removed — they were a dashboard statistic on a page whose job is to get
// you into a bank, and the numbers never told you anything you would act
// on.
"use client";

import Image from "next/image";
import { useState, useTransition } from "react";
import { addSubject, addTerm, deleteTerm } from "@/app/actions";
import { runAction } from "@/lib/run-action";
import type { LibraryTerm } from "@/lib/data/library";
import { btnGhost, card, display } from "@/components/ui/kit";
import { InlineAddForm } from "./inline-add-form";
import { SubjectCard } from "./subject-card";

export function LibraryView({
  terms,
  greetingName,
}: {
  terms: LibraryTerm[];
  greetingName: string;
}) {
  const [addingTerm, setAddingTerm] = useState(false);
  const [, startTransition] = useTransition();
  const isEmpty = terms.every((t) => t.subjects.length === 0);

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 p-4 sm:p-6">
      <div className={`${card} mb-6 flex flex-wrap items-center gap-4 p-5`}>
        <div className="h-[58px] w-[58px] flex-none overflow-hidden rounded-full border-2 border-ink bg-surface-sunken">
          <Image
            src="/cow-mascot.png"
            alt=""
            width={58}
            height={58}
            priority
            className="h-full w-full object-cover"
          />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className={`${display} text-xl`}>
            {greetingName ? `Chào ${greetingName}!` : "Chào bạn!"}
          </h1>
          <p className="text-sm text-ink-soft">
            Hôm nay ôn môn nào? Chọn một môn để bắt đầu.
          </p>
        </div>
      </div>

      {isEmpty && (
        <div className={`${card} mb-6 p-8 text-center`}>
          <h2 className={`${display} text-lg`}>No subjects yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">
            Add a window for each course — MAD101, CSI106, whatever you&rsquo;re
            studying this term — then import a bank into it.
          </p>
        </div>
      )}

      {terms.map((term) => (
        <TermSection key={term.id} term={term} allowDelete={terms.length > 1} />
      ))}

      <div className="mt-2">
        {addingTerm ? (
          <div className={`${card} max-w-md p-4`}>
            <div className="mb-2 text-sm font-semibold">New term</div>
            <InlineAddForm
              placeholder="e.g. Term 2, Summer 2026…"
              confirmLabel="Add term"
              onConfirm={(name) => {
                startTransition(() => runAction(() => addTerm(name)));
                setAddingTerm(false);
              }}
              onCancel={() => setAddingTerm(false)}
            />
          </div>
        ) : (
          <button onClick={() => setAddingTerm(true)} className={btnGhost}>
            + Add term
          </button>
        )}
      </div>
    </main>
  );
}

function TermSection({ term, allowDelete }: { term: LibraryTerm; allowDelete: boolean }) {
  const [addingSubject, setAddingSubject] = useState(false);
  const [, startTransition] = useTransition();
  const canDeleteTerm = allowDelete && term.subjects.length === 0;

  return (
    <section className="mb-8">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className={`${display} text-lg`}>{term.name}</h2>
        {term.subjects.length > 0 && (
          <span className="text-sm text-ink-soft">
            {term.subjects.length} subject{term.subjects.length === 1 ? "" : "s"}
          </span>
        )}
        {canDeleteTerm && (
          <button
            onClick={() => startTransition(() => runAction(() => deleteTerm(term.id)))}
            className="text-sm text-ink-faint underline underline-offset-2 hover:text-pink-deep"
          >
            Remove term
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {term.subjects.map((subject) => (
          <SubjectCard key={subject.id} subject={subject} />
        ))}

        {addingSubject ? (
          <div className={`${card} p-4`}>
            <div className="mb-2 text-sm font-semibold">New subject in {term.name}</div>
            <InlineAddForm
              placeholder="e.g. MAD101"
              confirmLabel="Add subject"
              onConfirm={(name) => {
                startTransition(() => runAction(() => addSubject(term.id, name)));
                setAddingSubject(false);
              }}
              onCancel={() => setAddingSubject(false)}
            />
          </div>
        ) : (
          <button
            onClick={() => setAddingSubject(true)}
            className="rounded-[18px] border-2 border-dashed border-ink-faint p-6 text-sm font-semibold text-ink-soft transition-colors hover:border-ink hover:bg-surface"
          >
            + Add subject
          </button>
        )}
      </div>
    </section>
  );
}
