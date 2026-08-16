// Read-only queries backing the library home page (PRD §4.2). Plain async
// functions, not Server Actions — called directly from Server Components,
// no "use server" boundary needed since nothing here mutates data. RLS
// already scopes every query to the signed-in owner, so there's no
// owner_id filter to write by hand.
import { createClient } from "@/lib/supabase/server";
import type { Bank, Subject, Term } from "@/lib/types";

export interface LibraryTerm extends Term {
  subjects: LibrarySubject[];
}

export interface LibrarySubject extends Subject {
  banks: Bank[];
}

export async function getLibrary(): Promise<LibraryTerm[]> {
  const supabase = await createClient();

  const [{ data: terms }, { data: subjects }, { data: banks }] =
    await Promise.all([
      supabase
        .from("terms")
        .select("id, name")
        .order("created_at", { ascending: true }),
      supabase
        .from("subjects")
        .select("id, term_id, name")
        .order("created_at", { ascending: true }),
      supabase
        .from("banks")
        .select("id, subject_id, name, status, questions(count)")
        .order("created_at", { ascending: true }),
    ]);

  const banksBySubject = new Map<string, Bank[]>();
  for (const row of banks ?? []) {
    const bank: Bank = {
      id: row.id,
      subject_id: row.subject_id,
      name: row.name,
      status: row.status,
      question_count: row.questions?.[0]?.count ?? 0,
    };
    const list = banksBySubject.get(bank.subject_id) ?? [];
    list.push(bank);
    banksBySubject.set(bank.subject_id, list);
  }

  const subjectsByTerm = new Map<string, LibrarySubject[]>();
  for (const subject of subjects ?? []) {
    const list = subjectsByTerm.get(subject.term_id) ?? [];
    list.push({ ...subject, banks: banksBySubject.get(subject.id) ?? [] });
    subjectsByTerm.set(subject.term_id, list);
  }

  return (terms ?? []).map((term) => ({
    ...term,
    subjects: subjectsByTerm.get(term.id) ?? [],
  }));
}

// Used by the import screen's subject/term pickers — deliberately lighter
// than getLibrary() since it doesn't need bank/question counts.
export async function getSubjectsAndTerms() {
  const supabase = await createClient();
  const [{ data: subjects }, { data: terms }] = await Promise.all([
    supabase.from("subjects").select("id, name, term_id").order("created_at", { ascending: true }),
    supabase.from("terms").select("id, name").order("created_at", { ascending: true }),
  ]);
  return { subjects: subjects ?? [], terms: terms ?? [] };
}

// Used by the test-setup screen (subject + all its banks, so switching
// banks in the dropdown doesn't need a round trip).
export async function getSubjectWithBanks(subjectId: string) {
  const supabase = await createClient();
  const [{ data: subject }, { data: banks }] = await Promise.all([
    supabase.from("subjects").select("id, term_id, name").eq("id", subjectId).single(),
    supabase
      .from("banks")
      .select("id, subject_id, name, status, questions(count)")
      .eq("subject_id", subjectId)
      .order("created_at", { ascending: true }),
  ]);

  if (!subject) return null;

  return {
    subject: subject as Subject,
    banks: (banks ?? []).map((row) => ({
      id: row.id,
      subject_id: row.subject_id,
      name: row.name,
      status: row.status,
      question_count: row.questions?.[0]?.count ?? 0,
    })) as Bank[],
  };
}
