// Persists a parsed bank (PRD §4.3 import flow, steps 1-4). Parsing itself
// happens client-side in ImportView (same as the prototype's FileReader
// path) — this Server Action only runs once the user has reviewed the
// preview and confirmed, and does the actual writes: raw file to Storage,
// then subject (if new) / bank / questions / options to Postgres.
"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { DraftQuestion } from "@/lib/types";

// Supabase Storage rejects object keys containing characters outside a
// fairly narrow safe set — Vietnamese diacritics ("Đ", "Ề") and other
// non-ASCII characters in a real filename produce an "Invalid key" error
// at upload time, even though the filename itself is perfectly valid on
// the user's machine. This transliterates it into a safe ASCII slug for
// the Storage path only; the original file's bytes/content are untouched.
function sanitizeFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot).toLowerCase() : "";
  const base = dot > 0 ? name.slice(0, dot) : name;
  const safeBase =
    base
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "") // strip combining accents (ề -> e, ...)
      .replace(/Đ/g, "D")
      .replace(/đ/g, "d")
      .replace(/[^a-zA-Z0-9]+/g, "-") // spaces/punctuation/remaining non-ASCII -> hyphen
      .replace(/^-+|-+$/g, "")
      .slice(0, 100) || "file";
  return `${safeBase}${ext}`;
}

export interface ConfirmImportInput {
  subjectId: string; // an existing subject's id, or "__new__"
  newSubjectName?: string;
  newSubjectTermId?: string;
  bankName: string;
  questions: DraftQuestion[];
  // The original uploaded file, not the human-edited text that got parsed
  // into `questions` — PRD §5 Auditability wants the actual source kept,
  // so a docx/PDF's confirm-and-fix edits don't overwrite what's archived.
  sourceFile: File;
  sourceFileType: "txt" | "json" | "docx" | "pdf";
}

export async function confirmImport(input: ConfirmImportInput) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  let subjectId = input.subjectId;
  if (subjectId === "__new__") {
    if (!input.newSubjectTermId) {
      throw new Error("Pick a term for the new subject.");
    }
    const name = (input.newSubjectName || "Untitled").trim() || "Untitled";
    const { data: subject, error } = await supabase
      .from("subjects")
      .insert({ name, term_id: input.newSubjectTermId, owner_id: user.id })
      .select("id")
      .single();
    if (error || !subject) throw new Error(error?.message ?? "Failed to create subject.");
    subjectId = subject.id;
  }

  // Every format this phase supports (.txt/.json directly, .docx/.pdf via
  // the confirm-and-fix step) goes through parseTextBank/parseJsonBank,
  // which reject any question missing an ANSWER — so the bank can go
  // straight to 'ready' once everything below succeeds. Formats without a
  // guaranteed answer key (image/scanned-PDF via OCR, or AI-suggested
  // answers) are a later phase and will need to land in 'draft' instead,
  // going through §4.4's AI-generation/review flow.
  const { data: bank, error: bankError } = await supabase
    .from("banks")
    .insert({
      subject_id: subjectId,
      name: input.bankName,
      status: "draft",
      source_file_type: input.sourceFileType,
    })
    .select("id")
    .single();
  if (bankError || !bank) throw new Error(bankError?.message ?? "Failed to create bank.");

  const storagePath = `${user.id}/${bank.id}/${sanitizeFileName(input.sourceFile.name)}`;
  const { error: uploadError } = await supabase.storage
    .from("bank-sources")
    .upload(storagePath, input.sourceFile, {
      contentType: input.sourceFile.type || "application/octet-stream",
    });
  if (uploadError) throw new Error(uploadError.message);
  await supabase.from("banks").update({ source_file_path: storagePath }).eq("id", bank.id);

  const now = new Date().toISOString();
  const questionRows = input.questions.map((q, idx) => ({
    bank_id: bank.id,
    order_index: idx,
    stem: q.text,
    image_url: q.image || null,
    explanation: q.explain || null,
    answer_source: "human" as const,
    explanation_source: q.explain ? ("human" as const) : null,
    answer_confirmed_by: user.id,
    answer_confirmed_at: now,
  }));

  const { data: insertedQuestions, error: qError } = await supabase
    .from("questions")
    .insert(questionRows)
    .select("id");
  if (qError || !insertedQuestions) throw new Error(qError?.message ?? "Failed to save questions.");

  // Relies on Postgres preserving row order for a single multi-row
  // INSERT...RETURNING, so insertedQuestions[i] lines up with
  // input.questions[i] — that's what makes zipping them by index safe.
  const optionRows = input.questions.flatMap((q, qIdx) =>
    q.order.map((letter, optIdx) => ({
      question_id: insertedQuestions[qIdx].id,
      order_index: optIdx,
      label: q.options[letter],
      is_correct: letter === q.answer,
    })),
  );

  const { error: optError } = await supabase.from("options").insert(optionRows);
  if (optError) throw new Error(optError.message);

  await supabase.from("banks").update({ status: "ready" }).eq("id", bank.id);

  revalidatePath("/");
  redirect("/");
}
