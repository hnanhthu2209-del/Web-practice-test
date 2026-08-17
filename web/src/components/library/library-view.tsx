// The home page's interactive body (PRD §4.2: Term -> Subject -> Bank
// library). page.tsx fetches the data server-side and hands it to this
// Client Component, since adding/deleting terms and subjects needs local
// UI state (which inline form is open) that a Server Component can't hold.
"use client";

import { useState, useTransition } from "react";
import { addSubject, addTerm, deleteTerm } from "@/app/actions";
import { runAction } from "@/lib/run-action";
import type { LibraryTerm } from "@/lib/data/library";
import { InlineAddForm } from "./inline-add-form";
import { SubjectCard } from "./subject-card";

export function LibraryView({ terms }: { terms: LibraryTerm[] }) {
  const [addingTerm, setAddingTerm] = useState(false);
  const [, startTransition] = useTransition();
  const isEmpty = terms.every((t) => t.subjects.length === 0);

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 p-6">
      <div className="mb-4">
        {addingTerm ? (
          <InlineAddForm
            placeholder="e.g. Term 2, Summer 2026…"
            confirmLabel="Add term"
            onConfirm={(name) => {
              startTransition(() => runAction(() => addTerm(name)));
              setAddingTerm(false);
            }}
            onCancel={() => setAddingTerm(false)}
          />
        ) : (
          <button
            onClick={() => setAddingTerm(true)}
            className="rounded border border-zinc-300 px-3 py-1 text-sm"
          >
            + Add term
          </button>
        )}
      </div>

      {isEmpty && (
        <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center">
          <h2 className="font-semibold">No subjects yet</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Add a window for each course — MAD101, CSI106, whatever you&rsquo;re
            studying this term — then import a bank into it.
          </p>
        </div>
      )}

      {terms.map((term) => (
        <TermSection key={term.id} term={term} allowDelete={terms.length > 1} />
      ))}
    </main>
  );
}

function TermSection({
  term,
  allowDelete,
}: {
  term: LibraryTerm;
  allowDelete: boolean;
}) {
  const [addingSubject, setAddingSubject] = useState(false);
  const [, startTransition] = useTransition();
  const canDeleteTerm = allowDelete && term.subjects.length === 0;

  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center gap-3">
        <h2 className="font-semibold">
          {term.name}
          {term.subjects.length > 0 && (
            <span className="ml-2 text-sm font-normal text-zinc-500">
              · {term.subjects.length} subject{term.subjects.length === 1 ? "" : "s"}
            </span>
          )}
        </h2>
        {canDeleteTerm && (
          <button
            onClick={() => startTransition(() => runAction(() => deleteTerm(term.id)))}
            className="text-sm text-zinc-500 underline"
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
          <div className="rounded-lg border border-zinc-200 p-4">
            <div className="mb-2 text-sm font-medium">New subject in {term.name}</div>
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
            className="rounded-lg border border-dashed border-zinc-300 p-4 text-sm text-zinc-500 hover:border-zinc-400"
          >
            + Add subject
          </button>
        )}
      </div>
    </section>
  );
}
