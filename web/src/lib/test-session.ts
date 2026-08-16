// Pure session-building logic for the live test, ported from the
// prototype's shuffle()/startTest(). Kept separate from any component so it
// stays easy to reason about: given a bank's full question set and a setup
// config, produce the shuffled, letter-remapped question list a session
// runs on. No I/O here — DB fetching lives in test-actions.ts.

export interface FetchedOption {
  id: string;
  label: string;
  is_correct: boolean;
}

export interface FetchedQuestion {
  id: string;
  stem: string;
  image_url: string | null;
  explanation: string | null;
  options: FetchedOption[]; // already ordered by order_index
}

export interface SessionOption {
  letter: string;
  text: string;
}

export interface SessionQuestion {
  id: string;
  text: string;
  image: string | null;
  order: string[];
  options: Record<string, string>;
  answer: string; // correct letter, post-shuffle
  explain: string; // explanation with letter references remapped
}

export interface SetupConfig {
  countMode: "all" | "custom";
  customCount: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  timerOn: boolean;
  timerMinutes: number;
  passThreshold: number;
}

export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function buildSession(
  questions: FetchedQuestion[],
  config: SetupConfig,
): SessionQuestion[] {
  const pool = questions.slice();
  let selected =
    config.countMode === "custom" && config.customCount < pool.length
      ? shuffle(pool).slice(0, config.customCount)
      : pool.slice();
  if (config.shuffleQuestions) selected = shuffle(selected);

  return selected.map((q) => {
    // Original letters come from each option's position in the DB (A, B,
    // C, D... by order_index) — the explanation text was authored against
    // that order, so remapping needs to know it before any shuffle happens.
    const withOrigLetters = q.options.map((opt, idx) => ({
      ...opt,
      origLetter: String.fromCharCode(65 + idx),
    }));
    const shuffled = config.shuffleOptions ? shuffle(withOrigLetters) : withOrigLetters;

    const order: string[] = [];
    const options: Record<string, string> = {};
    const letterMap: Record<string, string> = {};
    let answer = "";
    shuffled.forEach((opt, idx) => {
      const letter = String.fromCharCode(65 + idx);
      order.push(letter);
      options[letter] = opt.label;
      letterMap[opt.origLetter] = letter;
      if (opt.is_correct) answer = letter;
    });

    const explain = (q.explanation || "").replace(/\(([A-Za-z])\)/g, (m, letter: string) => {
      const mapped = letterMap[letter.toUpperCase()];
      return mapped ? `(${mapped})` : m;
    });

    return { id: q.id, text: q.stem, image: q.image_url, order, options, answer, explain };
  });
}

export function fmtTime(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m < 10 ? "0" : ""}${m}:${sec < 10 ? "0" : ""}${sec}`;
}

export interface ReviewItem {
  q: SessionQuestion;
  given: string | null;
  isCorrect: boolean;
  flagged: boolean;
}

export interface ResultsData {
  bankLabel: string;
  total: number;
  correct: number;
  pct: number;
  points: number; // 10-point grade: (correct/total)*10, Vietnamese scale
  pass: boolean;
  threshold: number;
  timerOn: boolean;
  timeUsedSec: number;
  timeAllottedSec: number | null;
  autoSubmitted: boolean;
  review: ReviewItem[];
}

export function scoreSession(
  questions: SessionQuestion[],
  answers: Record<string, string>,
  flags: Record<string, boolean>,
  meta: {
    bankLabel: string;
    passThreshold: number;
    timerOn: boolean;
    timeUsedSec: number;
    timeAllottedSec: number | null;
    autoSubmitted: boolean;
  },
): ResultsData {
  let correct = 0;
  const review: ReviewItem[] = questions.map((q) => {
    const given = answers[q.id] ?? null;
    const isCorrect = given === q.answer;
    if (isCorrect) correct++;
    return { q, given, isCorrect, flagged: !!flags[q.id] };
  });
  const total = questions.length;
  const pct = total ? Math.round((correct / total) * 100) : 0;
  const points = total ? Math.round((correct / total) * 100) / 10 : 0;
  return {
    bankLabel: meta.bankLabel,
    total,
    correct,
    pct,
    points,
    pass: pct >= meta.passThreshold,
    threshold: meta.passThreshold,
    timerOn: meta.timerOn,
    timeUsedSec: meta.timeUsedSec,
    timeAllottedSec: meta.timeAllottedSec,
    autoSubmitted: meta.autoSubmitted,
    review,
  };
}
