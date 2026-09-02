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

// Exam papers very often print the correct answers as a key at the END of
// the paper ("Đáp án: 1-A 2-C 3-B ...") instead of beside each question.
// Nothing downstream can cope with that on its own: the parser only ever
// looks inside one question block, so every single question comes out with
// no answer and the whole import fails. Handing it to Gemini doesn't rescue
// it either — long documents are split into chunks, and the key sits in the
// last one, so while the earlier chunks are being structured the answers
// simply aren't there to find.
//
// Detection is deliberately conservative, because a false positive would
// invent answers out of ordinary prose: a run of at least MIN_KEY_PAIRS
// "number -> letter" pairs, packed tightly enough that no real sentence
// could sit between them, following a heading that announces a key. Where
// several such runs exist the longest wins. Verified against every bank in
// Practice-test-collection/ with zero false positives.
const KEY_HEADING = /(?:đáp\s*án|answer\s*key|answers|key)\b/gi;
const KEY_PAIR = /(\d{1,3})\s*[-–—.:)]?\s*([A-Fa-f])(?=\s|$)/g;
const MIN_KEY_PAIRS = 5;
const MAX_GAP_BETWEEN_PAIRS = 12;

function extractAnswerKey(raw: string): { key: Map<number, string>; text: string } {
  const heading = new RegExp(KEY_HEADING);
  let best: { start: number; end: number; pairs: [number, string][] } | null = null;

  let headingMatch: RegExpExecArray | null;
  while ((headingMatch = heading.exec(raw)) !== null) {
    const afterHeading = headingMatch.index + headingMatch[0].length;
    const tail = raw.slice(afterHeading);
    const pairScan = new RegExp(KEY_PAIR);
    const pairs: [number, string][] = [];
    let cursor = 0;
    let pairMatch: RegExpExecArray | null;
    while ((pairMatch = pairScan.exec(tail)) !== null) {
      // Anything more than a separator's worth of text between two pairs
      // means the key has ended and normal prose has resumed.
      if (pairMatch.index - cursor > MAX_GAP_BETWEEN_PAIRS) break;
      pairs.push([Number(pairMatch[1]), pairMatch[2].toUpperCase()]);
      cursor = pairMatch.index + pairMatch[0].length;
    }
    if (pairs.length >= MIN_KEY_PAIRS && (!best || pairs.length > best.pairs.length)) {
      best = { start: headingMatch.index, end: afterHeading + cursor, pairs };
    }
  }

  if (!best) return { key: new Map(), text: raw };
  // The key is removed as well as read: left in place, its bare numbers and
  // letters would be re-split into bogus questions and options by the rules
  // below.
  return {
    key: new Map(best.pairs),
    text: `${raw.slice(0, best.start)} ${raw.slice(best.end)}`,
  };
}

// Only fills in questions that don't already state an answer, so a document
// carrying both per-question markers and a summary key keeps the marker.
function applyAnswerKey(text: string, key: Map<number, string>): string {
  if (key.size === 0) return text;
  return text
    .split(/^(?=Q\d+\.)/m)
    .map((block) => {
      const numberMatch = block.match(/^Q(\d+)\./);
      if (!numberMatch || /^ANSWER:/m.test(block)) return block;
      const letter = key.get(Number(numberMatch[1]));
      return letter ? `${block.trimEnd()}\nANSWER: ${letter}\n` : block;
    })
    .join("");
}

// Splits option markers off the run-together text extraction produces, e.g.
// "...trong đoạn mạch A. trễ pha B. cùng pha" -> one line per option.
//
// The shape of an option marker — a single letter, a full stop, a space — is
// also the shape of a UNIT and of a one-letter answer, which is why matching
// on shape alone corrupted physics and chemistry banks wholesale:
//
//   "A. 0,5 m. B. 2,0 m."      the metres became options, so every question
//   "A. 144 V. B. 221 V."      about a length or a voltage lost its real ones
//   "A. N. B. P. C. O. D. M."  electron shells, each shell name read as an
//                              option marker for a following empty option
//
// What actually separates them is sequence: options run A, B, C, D, so a
// letter is a marker only where it is the next one due. A metre after option
// A is not B, a shell name N is not B, and neither can be mistaken for one.
// This also keeps the case that shape-matching got right — "A. 2 B. 4 C. 6",
// where numeric option values sit directly against the next marker.
//
// The expected letter restarts at A on each question, and again after an
// ANSWER line, so a question whose marker was missed upstream doesn't strand
// the counter mid-alphabet for the rest of the document.
function insertOptionBreaks(text: string): string {
  const pieces: string[] = [];
  let expected = "A";
  let last = 0;
  const scan = /(?:^|\n)(?:Q\d+\.|ANSWER:)|(\s)([A-Za-z])\.(?=\s)/g;
  let match: RegExpExecArray | null;

  while ((match = scan.exec(text)) !== null) {
    const [, gap, letter] = match;
    if (letter === undefined) {
      expected = "A";
      continue;
    }
    if (letter.toUpperCase() !== expected) continue;

    pieces.push(text.slice(last, match.index), "\n");
    last = match.index + gap.length;
    expected = String.fromCharCode(expected.charCodeAt(0) + 1);
  }

  pieces.push(text.slice(last));
  return pieces.join("");
}

// Best-effort cleanup for text pulled out of a .docx/.pdf by
// extract-bank-text, run once before it's shown in the import screen's
// "confirm & fix" textarea. Three problems are common in extracted text that
// parseTextBank can't handle on its own, so this fixes them heuristically
// rather than teaching the canonical grammar new dialects:
//
// 1. Line breaks are gone — extraction flattens everything into one blob,
//    but the parser is line-based. This inserts a newline before each
//    recognized boundary (question start, option letter, answer/explain
//    marker).
// 2. Vietnamese source conventions ("ĐÁP ÁN:", bare "1." numbering,
//    "A)" options) don't match the parser's English/period-based keywords,
//    so those get rewritten to the canonical form (ANSWER:/EXPLAIN:/Q1./
//    "A.") as part of the same pass.
// 3. The answers live in a key at the end of the paper rather than beside
//    each question — see extractAnswerKey above.
//
// This is intentionally imperfect — it's a heuristic over free-form prose,
// so an abbreviation or a mid-sentence number can still get mis-split.
// That's why the result lands in an editable textarea for review rather
// than being parsed automatically (PRD §4.3: never a silent best-guess
// commit) — parseTextBank itself is untouched, still the same strict
// grammar used for direct .txt/.json import.
export function normalizeExtractedText(raw: string): string {
  // Before anything else: the rules below would tear a "1-A 2-C 3-B" key
  // apart into fake questions and options ("1." becomes a question start),
  // destroying the answers instead of recovering them.
  const { key, text: withoutKey } = extractAnswerKey(raw);
  let text = withoutKey;

  // Strip page-number markers before anything else, so they can't get
  // mistaken for a question/answer boundary below. Deliberately narrow: only
  // explicit "Trang N"/"Page N" text and "- N -" footers, never a bare
  // number alone — math-heavy banks (MAD101, MAE101) legitimately contain
  // standalone numbers in question content, and stripping those blind would
  // silently corrupt real questions instead of just cleaning up noise.
  text = text.replace(/\b(?:Trang|Page)\s*\d+(?:\s*[/\-]\s*\d+)?\b/gi, " ");
  text = text.replace(/(?:^|\s)-\s*\d{1,4}\s*-(?=\s|$)/g, " ");

  // Answer/explanation markers -> canonical English. Covers the common
  // Vietnamese phrasings for "the answer is..." seen in FPT-style banks —
  // extend this list if a real source uses a phrasing not covered here.
  text = text.replace(
    /(?:Đáp\s*án(?:\s*đúng)?|Câu\s*trả\s*lời|Trả\s*lời|Chọn(?:\s*đáp\s*án)?)\s*:/gi,
    "\nANSWER:",
  );
  text = text.replace(/Gi[ảa]i\s*th[íi]ch\s*:/gi, "\nEXPLAIN:");

  // A source that already uses the literal English markers gets no newline
  // inserted by the rules above (they only rewrite the Vietnamese
  // variants) — in a fully flattened blob with zero existing line breaks,
  // that leaves "ANSWER: B" glued to the previous option and even the next
  // question's marker. Force a break before the canonical markers too.
  text = text.replace(/\b(ANSWER|EXPLAIN):/gi, "\n$1:");

  // "Câu N:" / "Câu N." -> canonical "QN."
  text = text.replace(/\bC[âa]u\s*(\d+)\s*[.:]/gi, "\nQ$1.");

  // Bare "N." / "N)" starting a new question -> canonical "QN.". Only
  // treated as a question start when followed by (optionally through a
  // quote mark) an uppercase letter, so a decimal like "2.5" mid-sentence
  // isn't mistaken for question 2. Also excludes a preceding "Q"/"q" — a
  // source that already writes "Q1." would otherwise get its "1." matched
  // too, splitting off a stray orphaned "Q" line.
  //
  // The two negative lookaheads keep it from firing on a number that is
  // plainly part of the CONTENT rather than a question marker. Both cases
  // are routine in physics/maths banks and each one wrecked a real question:
  //
  //   "A. trễ pha π/2. B. cùng pha."  -> the fraction's denominator became a
  //                                      question, tearing options B/C/D off
  //                                      their question and into a phantom one
  //   "A. 6. B. 13. C. 7."            -> every numeric option value became a
  //                                      question ("Q6.", "Q13."), leaving the
  //                                      options themselves empty
  //
  // A genuine question number is followed by question text, never straight
  // by the next option marker or an answer marker — which is exactly what
  // distinguishes those cases. A denominator glued to the preceding "/" is
  // ruled out in the lookbehind as well, for when extraction keeps the slash.
  //
  // The third lookahead covers the same content-number problem where the
  // NEXT question has already been rewritten to canonical form by the "Câu N"
  // rule above: in "D. sớm pha π/2. Q3. ..." the denominator is followed by a
  // real question marker, so nothing local marks it as content — except that
  // a question never begins immediately with another question's number.
  // The lookbehind also rejects a digit attached to a letter, which is what a
  // figure or component label looks like: "…đồ thị ở hình H2. Khi C = C2…"
  // was splitting a question in half at "H2.", and unlike the cases above the
  // text after it reads exactly like a question stem, so nothing later can
  // tell it was wrong. A real question number never has a letter jammed
  // against its left side.
  text = text.replace(
    /(?<![\dQq/\p{L}])(\d{1,3})[.)]\s+(?![A-Za-z][.)]\s)(?!(?:ANSWER|EXPLAIN)\b)(?!Q\d)(?=["'“‘(]?[A-ZÀ-Ỹ])/gu,
    "\nQ$1. ",
  );

  // A source that already writes "Q2." can still end up glued to whatever
  // precedes it (e.g. right after "ANSWER: B" with no separating break) —
  // force a line break before any Q<number>. marker regardless of origin.
  text = text.replace(/\bQ(\d+)\.\s*/g, "\nQ$1. ");

  // Option markers: "A)"/"a)" -> canonical "A. "
  text = text.replace(/\s([A-Za-z])\)\s*/g, "\n$1. ");

  // Break before a period-style option marker in case it's still glued to
  // the previous sentence (e.g. "...NHẤT? A. Option text").
  text = insertOptionBreaks(text);

  // Collapse the run of blank lines all the insertions above leave behind.
  const normalized = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line, idx, arr) => line !== "" || arr[idx - 1] !== "")
    .join("\n")
    .trim();

  // Last, once questions are actually on their own lines and can be matched
  // by number.
  return applyAnswerKey(normalized, key);
}

// Inverse of parseTextBank: turns structured questions back into the
// canonical Q1./A./ANSWER: text. Used to route the AI-structuring
// fallback's result (structure-bank-text) back through the same editable
// "Confirm & fix" textarea the docx/PDF path uses, so a misread question
// can be fixed by hand and re-parsed instead of only offering a read-only
// preview with no way to correct it before import.
// An embedded image is a base64 data URI that can run to hundreds of
// kilobytes. Handing that to Gemini along with the text would be both
// ruinous (it is tokenised like any other text, dwarfing the questions it
// belongs to and breaking the size-based chunking) and pointless — the model
// has no reason to reproduce a long opaque blob verbatim, so images came
// back mangled or, as the schema had no image field at all, silently
// dropped. Swapping each URI for a short token keeps every image tied to its
// own question across the round trip at almost no cost, and the real data
// never leaves the browser.
const IMAGE_TOKEN = /\[\[IMG_(\d+)\]\]/;

export function stripImageData(text: string): { text: string; images: string[] } {
  const images: string[] = [];
  const stripped = text.replace(/^IMAGE:\s*(.+)$/gim, (_match, uri: string) => {
    images.push(uri.trim());
    return `IMAGE: [[IMG_${images.length - 1}]]`;
  });
  return { text: stripped, images };
}

export function restoreImageData<T extends { text: string; image: string }>(
  questions: T[],
  images: string[],
): T[] {
  return questions.map((q) => {
    let text = q.text;
    let image = q.image;
    // The token may come back in the image field as asked, or left inline in
    // the question text if the model treated it as prose — accept either
    // rather than losing the image over a formatting choice.
    if (!IMAGE_TOKEN.test(image)) {
      const inText = text.match(IMAGE_TOKEN);
      if (inText) {
        image = inText[0];
        text = text.replace(inText[0], "").replace(/^IMAGE:\s*$/gim, "").trim();
      }
    }
    const match = image.match(IMAGE_TOKEN);
    if (match) image = images[Number(match[1])] ?? "";
    return { ...q, text, image };
  });
}

export function toCanonicalText(subject: string, questions: DraftQuestion[]): string {
  const lines: string[] = [];
  if (subject && subject !== "Untitled") {
    lines.push(`[SUBJECT: ${subject}]`, "");
  }
  questions.forEach((q, i) => {
    lines.push(`Q${i + 1}. ${q.text}`);
    if (q.image) lines.push(`IMAGE: ${q.image}`);
    q.order.forEach((letter) => lines.push(`${letter}. ${q.options[letter]}`));
    lines.push(`ANSWER: ${q.answer}`);
    if (q.explain) lines.push(`EXPLAIN: ${q.explain}`);
    lines.push("");
  });
  return lines.join("\n").trim();
}
