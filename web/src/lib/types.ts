// Shared shapes for the Term -> Subject -> Bank -> Question -> Option
// hierarchy (PRD §6). Mirrors the DB columns directly (snake_case) rather
// than mapping to camelCase, since every read here goes straight from a
// Supabase query result into these types with no transform step.

export type BankStatus = "draft" | "ai_pending" | "owner_reviewing" | "ready";

export interface Term {
  id: string;
  name: string;
}

export interface Subject {
  id: string;
  term_id: string;
  name: string;
}

export interface Bank {
  id: string;
  subject_id: string;
  name: string;
  status: BankStatus;
  question_count: number;
}

// One parsed answer option before it has a database id (import preview /
// the live test session both need this shape before anything is saved).
export interface DraftOption {
  letter: string;
  text: string;
}

export interface DraftQuestion {
  text: string;
  image: string;
  options: Record<string, string>;
  order: string[];
  answer: string;
  explain: string;
}
