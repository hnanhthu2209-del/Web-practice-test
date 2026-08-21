// Fetches everything a test session needs from one bank — called from the
// client when "Start test" is clicked, not during page render, since we
// only want this (potentially large) payload once the user has actually
// committed to a bank and setup config. Not a plain data.ts function
// because it's invoked from a Client Component (TestFlow), which requires
// either a Server Action or an API route.
"use server";

import { createClient } from "@/lib/supabase/server";
import type { FetchedQuestion } from "@/lib/test-session";

export async function getBankQuestionsForTest(bankId: string) {
  const supabase = await createClient();

  const { data: bank } = await supabase
    .from("banks")
    .select("id, name")
    .eq("id", bankId)
    .single();
  if (!bank) throw new Error("Bank not found.");

  // The `options!options_question_id_fkey` hint disambiguates which FK to
  // embed on — questions<->options has two relationships (options.question_id,
  // and questions.pending_correct_option_id for the not-yet-built AI-answer
  // flow), so PostgREST can't infer "the options belonging to this question"
  // on its own and errors with "more than one relationship was found."
  const { data: questions, error } = await supabase
    .from("questions")
    .select(
      "id, stem, image_url, explanation, options!options_question_id_fkey(id, label, is_correct, order_index)",
    )
    .eq("bank_id", bankId)
    .order("order_index", { ascending: true })
    .order("order_index", { referencedTable: "options", ascending: true });
  if (error) throw new Error(error.message);

  return {
    bank,
    questions: (questions ?? []) as unknown as FetchedQuestion[],
  };
}
