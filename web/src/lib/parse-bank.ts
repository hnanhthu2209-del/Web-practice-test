// Plain-text and JSON bank parsers, ported line-for-line from
// onthi-prototype.html's parseTextBank/parseJsonBank (see BANK_FORMAT.md for
// the format spec). Behavior must stay identical — same line-numbered error
// messages, same handling of blank lines inside multi-line question stems —
// since existing question bank files (Practice-test-collection/) were
// written against this exact parser.
import type { DraftQuestion } from "@/lib/types";

export interface ParsedBank {
  subject: string;
  questions: DraftQuestion[];
  errors: string[];
}

export function parseTextBank(raw: string): ParsedBank {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  let subject = "Untitled";
  const questions: DraftQuestion[] = [];
  const errors: string[] = [];

  type Cur = {
    text: string;
    image: string;
    options: Record<string, string>;
    order: string[];
    answer: string | null;
    explain: string;
    startLine: number;
  };
  let cur: Cur | null = null;
  let state: "seek" | "question" | "options" | "answer" | "explain" = "seek";

  function finalizeCurrent() {
    if (!cur) return;
    const text = cur.text.trim();
    if (!text) {
      errors.push(`Line ${cur.startLine}: question ${questions.length + 1} has no question text.`);
    } else if (cur.order.length < 2) {
      errors.push(`Line ${cur.startLine}: "${text.slice(0, 40)}" needs at least 2 options.`);
    } else if (!cur.answer || cur.order.indexOf(cur.answer) === -1) {
      errors.push(
        `Line ${cur.startLine}: "${text.slice(0, 40)}" has ANSWER "${cur.answer || "(missing)"}" which doesn't match any option.`,
      );
    } else {
      const opts: Record<string, string> = {};
      cur.order.forEach((letter) => {
        opts[letter] = cur!.options[letter].trim();
      });
      questions.push({
        text,
        image: cur.image || "",
        options: opts,
        order: cur.order.slice(),
        answer: cur.answer,
        explain: (cur.explain || "").trim(),
      });
    }
    cur = null;
  }

  for (let i = 0; i < lines.length; i++) {
    const raw_ = lines[i];
    const line = raw_.trim();
    const lineNo = i + 1;

    const subjMatch = line.match(/^\[SUBJECT:\s*(.+?)\]$/i);
    if (subjMatch) {
      subject = subjMatch[1].trim();
      continue;
    }

    const qMatch = line.match(/^Q\d*\.\s?(.*)$/);
    if (qMatch) {
      finalizeCurrent();
      cur = { text: qMatch[1] || "", image: "", options: {}, order: [], answer: null, explain: "", startLine: lineNo };
      state = "question";
      continue;
    }

    if (line === "") {
      if (cur && state === "explain") {
        finalizeCurrent();
        state = "seek";
      } else if (cur && state === "question") {
        cur.text += "\n";
      }
      continue;
    }

    const optMatch = line.match(/^([A-Za-z])\.\s?(.*)$/);
    const answerMatch = line.match(/^ANSWER:\s*([A-Za-z])\s*$/i);
    const explainMatch = line.match(/^EXPLAIN:\s*(.*)$/i);
    const imageMatch = line.match(/^IMAGE:\s*(.*)$/i);

    if (!cur) {
      errors.push(`Line ${lineNo}: text found outside of a question block — "${line.slice(0, 50)}".`);
      continue;
    }

    if (imageMatch) {
      if (imageMatch[1].trim()) cur.image = imageMatch[1].trim();
    } else if (answerMatch) {
      cur.answer = answerMatch[1].toUpperCase();
      state = "answer";
    } else if (explainMatch) {
      cur.explain = explainMatch[1];
      state = "explain";
    } else if (state === "explain") {
      cur.explain += " " + line;
    } else if (optMatch && (state === "question" || state === "options")) {
      const letter = optMatch[1].toUpperCase();
      if (cur.order.indexOf(letter) === -1) cur.order.push(letter);
      cur.options[letter] = optMatch[2];
      state = "options";
    } else if (state === "question") {
      cur.text += (cur.text ? "\n" : "") + raw_;
    } else {
      errors.push(`Line ${lineNo}: couldn't parse "${line.slice(0, 50)}" — expected an option (A. ...), ANSWER:, or EXPLAIN:.`);
    }
  }
  finalizeCurrent();

  return { subject, questions, errors };
}

export function parseJsonBank(raw: string): ParsedBank {
  const errors: string[] = [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { subject: "Untitled", questions: [], errors: [`Invalid JSON — ${(e as Error).message}`] };
  }

  type RawQuestion = {
    question?: string;
    options?: Record<string, string>;
    answer?: string;
    image?: string;
    explain?: string;
  };
  const obj = data as { subject?: string; questions?: RawQuestion[] } | null;

  if (!obj || typeof obj !== "object" || !Array.isArray(obj.questions)) {
    return { subject: "Untitled", questions: [], errors: ['JSON must be an object with a "questions" array.'] };
  }

  const questions: DraftQuestion[] = [];
  obj.questions.forEach((q, idx) => {
    if (!q || !q.question || !q.options || !q.answer) {
      errors.push(`Question ${idx + 1} is missing question/options/answer.`);
      return;
    }
    const order = Object.keys(q.options);
    if (order.length < 2) {
      errors.push(`Question ${idx + 1} needs at least 2 options.`);
      return;
    }
    if (order.indexOf(q.answer) === -1) {
      errors.push(`Question ${idx + 1}'s answer "${q.answer}" doesn't match any option key.`);
      return;
    }
    questions.push({
      text: String(q.question),
      image: q.image || "",
      options: q.options,
      order,
      answer: q.answer,
      explain: q.explain || "",
    });
  });

  return { subject: obj.subject || "Untitled", questions, errors };
}
