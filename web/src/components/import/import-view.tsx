// Interactive body of the import screen (PRD §4.3): pick a destination
// subject, drop a .txt/.json file, review the parsed preview (or its
// errors), name the bank, confirm. Parsing runs client-side via FileReader
// (same as the prototype) so the preview appears instantly with no round
// trip; only confirmImport() talks to the server.
"use client";

import { useState, useTransition } from "react";
import { parseJsonBank, parseTextBank, type ParsedBank } from "@/lib/parse-bank";
import { confirmImport } from "@/app/import/actions";

interface SubjectOption {
  id: string;
  name: string;
  term_id: string;
}

interface TermOption {
  id: string;
  name: string;
}

const NEW_SUBJECT = "__new__";

export function ImportView({
  subjects,
  terms,
  preselectedSubjectId,
}: {
  subjects: SubjectOption[];
  terms: TermOption[];
  preselectedSubjectId?: string;
}) {
  const initialSubjectId =
    preselectedSubjectId && subjects.some((s) => s.id === preselectedSubjectId)
      ? preselectedSubjectId
      : subjects[0]?.id ?? NEW_SUBJECT;

  const [subjectId, setSubjectId] = useState(initialSubjectId);
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectTermId, setNewSubjectTermId] = useState(terms[0]?.id ?? "");
  const [bankName, setBankName] = useState("");
  const [fileName, setFileName] = useState("");
  const [raw, setRaw] = useState("");
  const [format, setFormat] = useState<"txt" | "json">("txt");
  const [parsed, setParsed] = useState<ParsedBank | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const isNewSubject = subjectId === NEW_SUBJECT || subjects.length === 0;

  function handleFile(file: File) {
    const isJson = /\.json$/i.test(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result);
      const result = isJson ? parseJsonBank(text) : parseTextBank(text);
      setRaw(text);
      setFileName(file.name);
      setFormat(isJson ? "json" : "txt");
      setParsed(result);
      setError(null);
      if (!bankName.trim()) {
        setBankName(file.name.replace(/\.(txt|json)$/i, ""));
      }
    };
    reader.readAsText(file);
  }

  const canConfirm =
    !!parsed &&
    parsed.questions.length > 0 &&
    bankName.trim().length > 0 &&
    (!isNewSubject || (newSubjectName.trim().length > 0 && !!newSubjectTermId));

  function handleConfirm() {
    if (!parsed) return;
    setError(null);
    startTransition(async () => {
      try {
        await confirmImport({
          subjectId,
          newSubjectName: isNewSubject ? newSubjectName : undefined,
          newSubjectTermId: isNewSubject ? newSubjectTermId : undefined,
          bankName: bankName.trim(),
          questions: parsed.questions,
          sourceFileName: fileName,
          sourceRaw: raw,
          sourceFileType: format,
        });
      } catch (e) {
        // redirect() from the Server Action throws internally on success —
        // only genuine failures have a message, so this won't misfire.
        setError((e as Error).message || "Import failed.");
      }
    });
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-6">
      <h1 className="mb-4 text-xl font-semibold">Import a question bank</h1>

      <div className="mb-4 rounded-lg border border-zinc-200 p-4">
        <label className="mb-1 block text-sm font-medium">Import into subject</label>
        {subjects.length > 0 ? (
          <select
            className="w-full rounded border border-zinc-300 px-2 py-1 text-sm"
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value)}
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value={NEW_SUBJECT}>+ New subject…</option>
          </select>
        ) : (
          <p className="text-sm text-zinc-500">No subjects yet — this will create one.</p>
        )}

        {isNewSubject && (
          <div className="mt-3 flex gap-2">
            <input
              className="flex-1 rounded border border-zinc-300 px-2 py-1 text-sm"
              placeholder="e.g. CSI106 (leave blank to use the file's own subject)"
              value={newSubjectName}
              onChange={(e) => setNewSubjectName(e.target.value)}
            />
            {terms.length > 0 ? (
              <select
                className="rounded border border-zinc-300 px-2 py-1 text-sm"
                value={newSubjectTermId}
                onChange={(e) => setNewSubjectTermId(e.target.value)}
              >
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm text-red-700">
                Add a term on the library page first.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="mb-4 rounded-lg border border-dashed border-zinc-300 p-6 text-center">
        <p className="mb-2 text-sm text-zinc-600">
          Choose a .txt or .json file exported from this app (or drafted the same way).
        </p>
        <input
          type="file"
          accept=".txt,.json,text/plain,application/json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
          }}
        />
      </div>

      {parsed && (
        <div className="mb-4 rounded-lg border border-zinc-200 p-4">
          <h2 className="mb-2 font-medium">
            Preview — {parsed.subject} · {parsed.questions.length} question
            {parsed.questions.length === 1 ? "" : "s"}
          </h2>

          {parsed.errors.length > 0 && (
            <div className="mb-3 rounded border border-red-300 bg-red-50 p-3">
              <p className="mb-1 text-sm font-medium text-red-800">
                {parsed.errors.length} line{parsed.errors.length > 1 ? "s" : ""} couldn&rsquo;t be parsed
              </p>
              <ul className="list-inside list-disc text-sm text-red-700">
                {parsed.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {parsed.questions.length > 0 && (
            <>
              <div className="max-h-96 overflow-y-auto rounded border border-zinc-200">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-zinc-50">
                    <tr>
                      <th className="p-2">#</th>
                      <th className="p-2">Question</th>
                      <th className="p-2">Options</th>
                      <th className="p-2">Answer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.questions.map((q, i) => (
                      <tr key={i} className="border-t border-zinc-100 align-top">
                        <td className="p-2 text-zinc-500">{i + 1}</td>
                        <td className="max-w-xs whitespace-pre-wrap p-2">
                          {q.text}
                          {q.image && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={q.image} alt="Question diagram" className="mt-2 max-w-full" />
                          )}
                        </td>
                        <td className="whitespace-pre-wrap p-2 text-zinc-600">
                          {q.order.map((l) => `${l}. ${q.options[l]}`).join("\n")}
                        </td>
                        <td className="p-2 font-medium">{q.answer}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4">
                <label className="mb-1 block text-sm font-medium">Bank name</label>
                <input
                  className="w-full rounded border border-zinc-300 px-2 py-1 text-sm"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. FE Spring 2026, Vector Space practice…"
                />
              </div>

              {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

              <button
                onClick={handleConfirm}
                disabled={!canConfirm || isPending}
                className="mt-4 rounded bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {isPending ? "Adding…" : `Add as new bank (${parsed.questions.length} Q)`}
              </button>
            </>
          )}
        </div>
      )}
    </main>
  );
}
