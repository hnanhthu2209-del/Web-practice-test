// Interactive body of the import screen (PRD §4.3): pick a destination
// subject, drop a file, review the parsed preview (or its errors), name
// the bank, confirm.
//
// .txt/.json parse client-side immediately (same as the prototype's
// FileReader path). .docx/.pdf can't — there's no Q1./A./ANSWER: structure
// in a raw document, so those go through an extra step: the
// extract-bank-text Edge Function pulls plain text out of the file, then
// the owner edits that text into the app's bank format in an editable
// "confirm & fix" box before it's run through the exact same parser. Only
// confirmImport() talks to the server for the final save.
"use client";

import { useMemo, useState, useTransition } from "react";
import {
  normalizeExtractedText,
  parseJsonBank,
  parseTextBank,
  restoreImageData,
  stripImageData,
  toCanonicalText,
  type ParsedBank,
} from "@/lib/parse-bank";
import { confirmImport } from "@/app/import/actions";
import { createClient } from "@/lib/supabase/client";
import { MathText } from "@/components/math-text";
import { MathFixSuggestions } from "@/components/import/math-fix-suggestions";
import { findMathWarnings, groupWarningsByQuestion } from "@/lib/math-warnings";
import { btnGhost, btnPrimary, card, display, field, selectField } from "@/components/ui/kit";

interface SubjectOption {
  id: string;
  name: string;
  term_id: string;
}

interface TermOption {
  id: string;
  name: string;
}

type SourceFormat = "txt" | "json" | "docx" | "pdf";

const NEW_SUBJECT = "__new__";

// supabase-js's FunctionsHttpError.message is always the generic "Edge
// Function returned a non-2xx status code" — the actual {error: "..."}
// body our functions send back is only reachable via .context, the raw
// Response object. Without this, every failure looked identical and gave
// no clue what actually went wrong server-side.
async function describeFnError(fnError: unknown): Promise<string> {
  const context = (fnError as { context?: Response })?.context;
  if (context instanceof Response) {
    try {
      const body = await context.clone().json();
      if (typeof body?.error === "string") return body.error;
      if (typeof body?.capacityError === "string") return body.capacityError;
    } catch {
      // body wasn't JSON — fall through to the generic message below
    }
  }
  return fnError instanceof Error ? fnError.message : "Request failed.";
}

function detectFormat(fileName: string): SourceFormat | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".txt")) return "txt";
  if (lower.endsWith(".docx")) return "docx";
  if (lower.endsWith(".pdf")) return "pdf";
  return null;
}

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
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [format, setFormat] = useState<SourceFormat>("txt");
  const [rawText, setRawText] = useState(""); // editable for docx/pdf; final text for txt
  // Shown for docx/pdf from the start (raw extraction always needs review),
  // and turned on for any format once "Structure with AI" has run — its
  // result should be reviewable/editable too, not just a take-it-or-
  // leave-it preview.
  const [showFixBox, setShowFixBox] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  // A picked .pdf waits here until the owner says whether it contains maths:
  // the two paths read the same file in completely different ways and only
  // they know which applies.
  const [awaitingReadChoice, setAwaitingReadChoice] = useState<File | null>(null);
  const [isReadingWithAI, setIsReadingWithAI] = useState(false);
  const [isStructuring, setIsStructuring] = useState(false);
  const [structuringStatus, setStructuringStatus] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedBank | null>(null);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  const [pdfImages, setPdfImages] = useState<string[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const isNewSubject = subjectId === NEW_SUBJECT || subjects.length === 0;

  async function handleFile(file: File) {
    const fmt = detectFormat(file.name);
    if (!fmt) {
      setError("Unsupported file type — use .txt, .json, .docx, or .pdf.");
      return;
    }
    setSourceFile(file);
    setFormat(fmt);
    setParsed(null);
    setError(null);
    setImageNotice(null);
    setPdfImages([]);
    setRawText("");
    setShowFixBox(false);
    if (!bankName.trim()) {
      setBankName(file.name.replace(/\.(txt|json|docx|pdf)$/i, ""));
    }

    if (fmt === "txt" || fmt === "json") {
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result);
        setRawText(text);
        setParsed(fmt === "json" ? parseJsonBank(text) : parseTextBank(text));
      };
      reader.readAsText(file);
      return;
    }

    // A PDF can be read two ways and the right one depends on the paper, so
    // ask rather than guess. (.docx keeps going straight to text extraction:
    // Word stores its images and structure properly, and the AI path takes
    // PDFs only.)
    if (fmt === "pdf") {
      setAwaitingReadChoice(file);
      return;
    }

    await extractAsText(file);
  }

  // The free path: text out of the file, cleaned up by regex, reviewed here.
  async function extractAsText(file: File) {
    setIsExtracting(true);
    try {
      const supabase = createClient();
      const formData = new FormData();
      formData.append("file", file);
      const { data, error: fnError } = await supabase.functions.invoke<{
        text?: string;
        error?: string;
        imagesEmbedded?: number; // docx: extracted and auto-placed in the text
        imagesFound?: number; // pdf: total detected (may exceed extracted count)
        pdfImages?: string[]; // pdf: extracted thumbnails, not auto-placed
        imagesTruncated?: boolean; // pdf: some images deliberately not extracted
      }>("extract-bank-text", { body: formData });
      if (fnError) throw new Error(await describeFnError(fnError));
      if (!data?.text?.trim()) {
        throw new Error(
          data?.error ||
            "No text could be extracted — this might be a scanned/image-only PDF, which isn't supported yet.",
        );
      }
      setRawText(normalizeExtractedText(data.text));
      setShowFixBox(true);

      if (data.imagesEmbedded) {
        setImageNotice(
          `${data.imagesEmbedded} image${data.imagesEmbedded === 1 ? "" : "s"} found in this document and embedded automatically — check below that each landed on the right question before confirming.`,
        );
      } else if (data.imagesFound) {
        const thumbnails = data.pdfImages ?? [];
        setPdfImages(thumbnails);
        // Distinguishes "here are your images" from "some are missing and
        // here's why" — otherwise a deliberately skipped image (too large,
        // or past the page/time limit) is indistinguishable from a bug.
        const plural = data.imagesFound === 1 ? "" : "s";
        if (thumbnails.length === 0) {
          setImageNotice(
            `${data.imagesFound} image${plural} detected in this PDF, but none could be prepared as thumbnails — they're likely full-page scans rather than figures. Add any you need manually as an IMAGE: line.`,
          );
        } else {
          setImageNotice(
            `${data.imagesFound} image${plural} detected in this PDF${
              data.imagesTruncated ? `, ${thumbnails.length} shown below` : ""
            } — automatic placement isn't supported for PDFs, so use the thumbnails below: "Copy IMAGE: line" for the one that belongs to a question, then paste it into the right spot in the text.${
              data.imagesTruncated
                ? " The rest were skipped as too large or beyond the page limit; add those manually if you need them."
                : ""
            }`,
          );
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Extraction failed.");
    } finally {
      setIsExtracting(false);
    }
  }

  // The AI path: Gemini is shown the PDF itself, so it can read notation that
  // text extraction destroys — fractions, roots, nuclides. Costs quota, so
  // it's the deliberate choice for a maths paper rather than the default.
  async function readWithAI(file: File) {
    setIsReadingWithAI(true);
    setError(null);
    try {
      const supabase = createClient();
      const formData = new FormData();
      formData.append("file", file);
      const { data, error: fnError } = await supabase.functions.invoke<{
        subject?: string;
        questions?: ParsedBank["questions"];
        error?: string;
        capacityError?: string;
        retryAfterSec?: number;
        pagesRead?: number;
        callsFailed?: number;
      }>("read-bank-pdf", { body: formData });
      if (fnError) throw new Error(await describeFnError(fnError));
      if (data?.error) throw new Error(data.error);
      if (data?.capacityError) throw new Error(data.capacityError);
      if (data?.retryAfterSec) {
        throw new Error(
          `AI reading is busy right now — try again in about ${data.retryAfterSec} seconds.`,
        );
      }
      if (!data?.questions?.length) {
        throw new Error("Gemini couldn't find any questions with an answer in this paper.");
      }

      const canonical = toCanonicalText(data.subject || "Untitled", data.questions);
      setRawText(canonical);
      setShowFixBox(true);
      setParsed(parseTextBank(canonical));
      if (data.callsFailed) {
        setError(
          `${data.callsFailed} page range${data.callsFailed === 1 ? "" : "s"} couldn't be read, so some questions may be missing — check against the paper before confirming.`,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reading failed.");
    } finally {
      setIsReadingWithAI(false);
    }
  }

  function handleParse() {
    setParsed(parseTextBank(rawText));
  }

  // Runs KaTeX over every expression in the bank, so it's memoised on the
  // parse result rather than repeating on each keystroke in the editor above.
  const mathWarnings = useMemo(
    () => groupWarningsByQuestion(findMathWarnings(parsed?.questions ?? [])),
    [parsed],
  );

  // Fallback for text the regex normalizer couldn't fully clean up — hands
  // the raw text to Gemini to structure instead of pattern-matching.
  // Result is serialized back to canonical Q1./A./ANSWER: text and routed
  // through the same editable "Confirm & fix" box as the docx/pdf path,
  // rather than being set as a read-only preview — Gemini can misread a
  // question too, and this is the only point where that can be corrected
  // before it's saved.
  //
  // The Edge Function enforces a shared free-tier quota (see its header
  // comment for the three limits). A per-minute hit comes back as
  // retryAfterSec — that window passes quickly, so this waits and retries
  // automatically (a handful of times) instead of failing outright, which
  // is what makes it feel like a queue rather than a hard rejection. A
  // daily/per-user cap comes back as capacityError, which isn't retryable
  // — surfaced directly instead.
  const MAX_QUEUE_RETRIES = 3;

  async function handleStructureWithAI() {
    setIsStructuring(true);
    setError(null);
    try {
      const supabase = createClient();
      // Image data stays here and never goes to Gemini — only a short token
      // per image does, which comes back attached to its question.
      const { text: textForAi, images: strippedImages } = stripImageData(rawText);
      for (let attempt = 0; ; attempt++) {
        const { data, error: fnError } = await supabase.functions.invoke<{
          subject?: string;
          questions?: ParsedBank["questions"];
          error?: string;
          retryAfterSec?: number;
          capacityError?: string;
          chunksFailed?: number; // long documents are structured in several passes
        }>("structure-bank-text", { body: { text: textForAi } });
        if (fnError) throw new Error(await describeFnError(fnError));
        if (data?.error) throw new Error(data.error);
        if (data?.capacityError) throw new Error(data.capacityError);

        if (data?.retryAfterSec) {
          if (attempt >= MAX_QUEUE_RETRIES) {
            throw new Error("AI structuring is busy right now — try again in a few minutes.");
          }
          setStructuringStatus(
            `Busy right now — retrying in ${data.retryAfterSec}s (attempt ${attempt + 1}/${MAX_QUEUE_RETRIES})…`,
          );
          await new Promise((resolve) => setTimeout(resolve, data.retryAfterSec! * 1000));
          continue;
        }

        if (!data?.questions?.length) {
          throw new Error("Gemini couldn't find any questions in this text.");
        }
        const canonical = toCanonicalText(
          data.subject || "Untitled",
          restoreImageData(data.questions, strippedImages),
        );
        setRawText(canonical);
        setShowFixBox(true);
        setParsed(parseTextBank(canonical));
        // A long document is structured in several passes; if one of them
        // failed the result is still usable but incomplete, and saying so
        // is what stops it looking like the source was missing questions.
        if (data.chunksFailed) {
          setError(
            `${data.chunksFailed} section${data.chunksFailed === 1 ? "" : "s"} of this document couldn't be structured, so some questions may be missing below — check against the original before confirming, or run it again.`,
          );
        }
        break;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Structuring failed.");
    } finally {
      setIsStructuring(false);
      setStructuringStatus(null);
    }
  }

  const canConfirm =
    !!sourceFile &&
    !!parsed &&
    parsed.questions.length > 0 &&
    bankName.trim().length > 0 &&
    (!isNewSubject || (newSubjectName.trim().length > 0 && !!newSubjectTermId));

  function handleConfirm() {
    if (!parsed || !sourceFile) return;
    setError(null);
    startTransition(async () => {
      try {
        await confirmImport({
          subjectId,
          newSubjectName: isNewSubject ? newSubjectName : undefined,
          newSubjectTermId: isNewSubject ? newSubjectTermId : undefined,
          bankName: bankName.trim(),
          questions: parsed.questions,
          sourceFile,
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
      <h1 className={`${display} mb-4 text-2xl`}>Import a question bank</h1>

      <div className={`${card} mb-4 p-4`}>
        <label className="mb-1 block text-sm font-medium">Import into subject</label>
        {subjects.length > 0 ? (
          <select
            className={selectField}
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
          <p className="text-sm text-ink-soft">No subjects yet — this will create one.</p>
        )}

        {isNewSubject && (
          <div className="mt-3 flex gap-2">
            <input
              className={`${field} flex-1`}
              placeholder="e.g. CSI106 (leave blank to use the file's own subject)"
              value={newSubjectName}
              onChange={(e) => setNewSubjectName(e.target.value)}
            />
            {terms.length > 0 ? (
              <select
                className={`${selectField} w-auto`}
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

      <div className="mb-4 rounded-lg border-2 border-dashed border-ink-faint p-6 text-center">
        <p className="mb-2 text-sm text-ink-soft">
          Choose a .txt, .json, .docx, or .pdf file. .docx/.pdf need a quick review after
          upload — .txt/.json exported from this app parse immediately.
        </p>
        <input
          type="file"
          accept=".txt,.json,.docx,.pdf,text/plain,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
          className="inline-block text-sm text-ink-soft file:mr-3 file:rounded-full file:border-2 file:border-ink file:bg-pink file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink hover:file:bg-pink-mid"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        {isExtracting && <p className="mt-3 text-sm text-ink-soft">Extracting text…</p>}
        {isReadingWithAI && (
          <p className="mt-3 text-sm text-ink-soft">
            Reading the paper with AI — this takes a minute for a long paper…
          </p>
        )}

        {/* Asked rather than guessed, because the two paths suit different
            papers and only the owner knows which this is. Text is the default
            for a reason: it's instant, free, and perfect on prose papers
            (310/310 questions across the plain banks here). It is only maths
            notation it cannot carry, and that is exactly what the AI path is
            for — at the cost of a slice of the daily free-tier quota. */}
        {awaitingReadChoice && !isExtracting && !isReadingWithAI && (
          <div className="mt-3 rounded border-2 border-ink bg-surface-sunken p-3">
            <p className="text-sm font-medium">Does this paper contain formulas?</p>
            <p className="mt-1 text-xs text-ink-soft">
              Extracting text from a PDF flattens anything two-dimensional — a fraction
              becomes “1 2π”, a root loses what it covered, ¹³₆C becomes “13 6 C”. If this
              paper has maths, let the AI read the pages instead, where that notation is
              still visible.
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button
                onClick={() => {
                  const file = awaitingReadChoice;
                  setAwaitingReadChoice(null);
                  void readWithAI(file);
                }}
                className={`${btnPrimary} text-sm`}
              >
                Yes — read with AI
              </button>
              <button
                onClick={() => {
                  const file = awaitingReadChoice;
                  setAwaitingReadChoice(null);
                  void extractAsText(file);
                }}
                className={`${btnGhost} text-sm`}
              >
                No — plain text (instant, free)
              </button>
            </div>
            <p className="mt-2 text-xs text-ink-soft">
              Either way you review everything before it&rsquo;s saved. Reading with AI uses
              about one request per 4 pages of your daily allowance.
            </p>
          </div>
        )}
      </div>

      {error && !parsed && <p className="mb-4 text-sm text-red-700">{error}</p>}

      {imageNotice && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          {imageNotice}
        </div>
      )}

      {pdfImages.length > 0 && (
        <div className={`${card} mb-4 p-4`}>
          <h2 className={`${display} mb-2 text-lg`}>Extracted images ({pdfImages.length})</h2>
          <div className="flex flex-wrap gap-3">
            {pdfImages.map((uri, i) => (
              <div key={i} className="w-32 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={uri}
                  alt={`Extracted image ${i + 1}`}
                  className="mb-1 h-24 w-32 rounded border-2 border-ink object-contain"
                />
                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(`IMAGE: ${uri}`);
                    setCopiedIndex(i);
                    setTimeout(() => setCopiedIndex((cur) => (cur === i ? null : cur)), 2000);
                  }}
                  className="w-full rounded-full border-2 border-ink bg-surface px-3 py-1 text-xs"
                >
                  {copiedIndex === i ? "Copied!" : "Copy IMAGE: line"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {showFixBox && rawText && (
        <div className={`${card} mb-4 p-4`}>
          <h2 className={`${display} mb-1 text-lg`}>Confirm &amp; fix</h2>
          <p className="mb-2 text-sm text-ink-soft">
            Text below is already in <code>Q1. question</code> / <code>A. option</code> /{" "}
            <code>ANSWER: A</code> form (auto-cleaned, or structured by Gemini if you used
            that fallback) — review it, fix anything wrong, then parse. See{" "}
            <code>BANK_FORMAT.md</code> for the exact format.
          </p>
          {/* The outline and the radius live on the wrapper, not the
              textarea, so overflow-hidden clips the scrollbar to the rounded
              corners instead of letting it sit on top of them. The textarea
              itself is borderless and transparent, and resize is off because
              the drag grip is drawn in that same corner. */}
          <div className="overflow-hidden rounded-[14px] border-2 border-ink bg-surface">
            <textarea
              className="pretty-scroll block h-64 w-full resize-none bg-transparent p-3 font-mono text-xs focus:outline-none"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />
          </div>
          <button
            onClick={handleParse}
            className={`${btnGhost} mt-2 text-sm`}
          >
            Parse
          </button>
          {/* Applying a fix re-parses immediately, but only once there's
              already a preview to keep in step — before that, "Parse" is
              still the deliberate first step. */}
          <MathFixSuggestions
            text={rawText}
            onApply={(next) => {
              setRawText(next);
              if (parsed) setParsed(parseTextBank(next));
            }}
          />
        </div>
      )}

      {parsed && (
        <div className={`${card} mb-4 p-4`}>
          <h2 className={`${display} mb-2 text-lg`}>
            Preview — {parsed.subject} · {parsed.questions.length} question
            {parsed.questions.length === 1 ? "" : "s"}
          </h2>

          {/* Amber, not red, and never blocking: these questions parsed fine,
              their maths notation just won't render as written. Every check
              behind this is exact (see lib/math-warnings.ts), so a mark here
              always means a real problem. */}
          {mathWarnings.size > 0 && (
            <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3">
              <p className="text-sm font-medium text-amber-900">
                {mathWarnings.size} question{mathWarnings.size > 1 ? "s" : ""} have maths
                that won&rsquo;t render — marked ⚠ below
              </p>
              <p className="mt-1 text-xs text-amber-800">
                Fix these in the box above, then parse again — see “Writing maths” there
                for the patterns.
              </p>
            </div>
          )}

          {parsed.errors.length > 0 && (
            <div className="mb-3 rounded border border-red-300 bg-red-50 p-3">
              <p className="mb-1 text-sm font-medium text-red-800">
                {parsed.errors.length} line{parsed.errors.length > 1 ? "s" : ""} couldn&rsquo;t be parsed
              </p>
              <ul className="mb-2 list-inside list-disc text-sm text-red-700">
                {parsed.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
              <button
                onClick={() => void handleStructureWithAI()}
                disabled={isStructuring}
                className="rounded border border-red-300 bg-white px-3 py-1 text-sm font-medium text-red-800 disabled:opacity-50"
              >
                {isStructuring ? (structuringStatus ?? "Asking Gemini…") : "Structure with AI"}
              </button>
              <p className="mt-1 text-xs text-red-700">
                Reads the text directly instead of pattern-matching — worth trying if
                the errors above are hard to fix by hand. Still review the result below
                before confirming. This app stays on Gemini&rsquo;s free tier, so it&rsquo;s
                occasionally busy at peak usage.
              </p>
            </div>
          )}

          {parsed.questions.length > 0 && (
            <>
              <div className="max-h-96 overflow-y-auto rounded-[14px] border-2 border-ink">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-surface-sunken">
                    <tr>
                      <th className="p-2">#</th>
                      <th className="p-2">Question</th>
                      <th className="p-2">Options</th>
                      <th className="p-2">Answer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.questions.map((q, i) => (
                      <tr
                        key={i}
                        className={`border-t-2 border-line align-top ${
                          mathWarnings.has(i) ? "bg-amber-50" : ""
                        }`}
                      >
                        <td className="p-2 text-ink-soft">
                          {i + 1}
                          {mathWarnings.has(i) && <span className="ml-1 text-amber-600">⚠</span>}
                        </td>
                        <td className="max-w-xs whitespace-pre-wrap p-2">
                          <MathText text={q.text} />
                          {q.image && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={q.image} alt="Question diagram" className="mt-2 max-w-full" />
                          )}
                          {mathWarnings.get(i)?.map((warning, w) => (
                            <p key={w} className="mt-1 text-xs text-amber-800">
                              ⚠ {warning.message}
                              {warning.excerpt && (
                                <>
                                  {" "}
                                  <code className="rounded bg-amber-100 px-1">{warning.excerpt}</code>
                                </>
                              )}
                            </p>
                          ))}
                        </td>
                        <td className="whitespace-pre-wrap p-2 text-ink-soft">
                          <MathText text={q.order.map((l) => `${l}. ${q.options[l]}`).join("\n")} />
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
                  className={field}
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. FE Spring 2026, Vector Space practice…"
                />
              </div>

              {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

              <button
                onClick={handleConfirm}
                disabled={!canConfirm || isPending}
                className={`${btnPrimary} mt-4 text-sm`}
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
