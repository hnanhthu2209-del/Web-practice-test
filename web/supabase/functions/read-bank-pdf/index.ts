// Supabase Edge Function (Deno): reads a question paper by SHOWING Gemini the
// PDF itself, rather than the flattened text extraction produces.
//
// Why this exists at all. Text extraction destroys any notation that is
// two-dimensional on the page, because a PDF stores glyphs at coordinates and
// extraction reads them in one pass: "f = 1/(2π)√(k/m)" arrives as
// "f = 1 2π m k", a stacked ¹³₆C as "13 6 C", and "T = 2π√(l/g)" as
// "T = 2π l g". Six pattern-matching rules were written to reconstruct such
// wreckage and every new paper brought a shape none of them matched — the
// structure is genuinely gone from the text, so no rule over the text can
// bring it back. Gemini reading the page sees the fraction bar and the
// radical still drawn, which is the only place that information still exists.
//
// The PDF goes to Gemini as-is: its API accepts application/pdf directly and
// does its own page rendering. Nothing rasterises it here — the Edge runtime
// has no canvas (pdf.js reports "Cannot load @napi-rs/canvas") — and nothing
// rasterises it in the browser either, which keeps a megabyte of pdf.js out
// of the client bundle.
//
// Same free-tier discipline as structure-bank-text: one shared GEMINI_API_KEY,
// three independent caps checked against ai_usage_events before any call is
// spent, and page ranges run concurrently so a long paper doesn't walk into
// the platform's request timeout.
import { createClient } from "npm:@supabase/supabase-js@2";
import { getDocumentProxy } from "npm:unpdf@0.11.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const MINUTE_LIMIT = 8;
const DAY_LIMIT = 1200;
const USER_DAY_LIMIT = 40;
const QUEUE_RETRY_SEC = 20;

// A paper's worth of questions is far too much for one response — the text
// path already proved that by running past the ~150s request ceiling on a
// 12-page bank. Pages are split into ranges and read concurrently, so the
// wall clock is roughly the slowest range rather than the sum of all of them.
const PAGES_PER_CALL = 4;
const MAX_CALLS = 8;
const CALL_CONCURRENCY = 3;
const GEMINI_TIMEOUT_MS = 120_000; // vision is slower than text; allow for it

// The maths instructions are the entire point of this path, so they are
// specific: the app renders $…$ with KaTeX (plus mhchem for \ce), and the
// whole reason for showing Gemini the page is to recover exactly the
// structures that text extraction flattens.
const PROMPT = `You are reading a multiple-choice exam paper and turning it into structured data.
The paper may be in Vietnamese or English. Read it exactly as printed.

Return ONLY a JSON object of exactly this shape, with no commentary and no extra keys:
{"subject": "<subject code or name>",
 "questions": [
   {"question": "<question text, no leading number>",
    "options": [{"letter": "A", "text": "<option text>"}, ...],
    "correctLetter": "<A|B|C|D|...>",
    "explain": "<explanation if the paper gives one, else empty>"}
 ]}

MATHS — this matters most. Write every formula as LaTeX between single dollar signs,
because that is what this app renders:
- fractions as $\\frac{a}{b}$, never as "a b" or "a/b" run together
- roots as $\\sqrt{x}$ with the correct scope, e.g. $T = 2\\pi\\sqrt{\\frac{l}{g}}$
- nuclides as $\\ce{^{235}_{92}U}$ (mhchem), e.g. carbon-13 is $\\ce{^{13}_{6}C}$
- powers and indices as $x^{2}$, $Z_{L}$, $a_{n}$
- Greek letters as $\\pi$, $\\varphi$, $\\omega$, and units as plain text after the maths
Read the printed layout: a number ABOVE a line and another BELOW it is a fraction, and
a symbol under a radical sign is inside the root. Do not flatten them into a sequence.

ANSWERS: many papers print the correct answers as a key at the end. Use it. If a
question's answer is not indicated anywhere in the paper, omit that question entirely
rather than guessing — never invent an answer.

Strip any question number from the question text ("Câu 5:", "Q12.") — the app numbers
questions itself. Keep the original wording and language otherwise; you are reading the
paper, not rewriting it.

If a question depends on a figure or diagram you cannot express as text, still return
the question, and append " [figure]" to its text so the owner knows to attach one.`;

type GeminiQuestion = {
  question: string;
  options: { letter: string; text: string }[];
  correctLetter: string;
  explain?: string;
};

// Without a schema the model follows the prompt loosely — it may return
// options as plain "A. text" strings instead of objects, leave the question
// number on the stem, or name the answer field differently. Normalising here
// is cheaper than failing the import over a shape difference.
// deno-lint-ignore no-explicit-any
function normalizeQuestion(raw: any): GeminiQuestion | null {
  if (!raw || typeof raw.question !== "string") return null;

  const options: { letter: string; text: string }[] = [];
  for (const [i, option] of (Array.isArray(raw.options) ? raw.options : []).entries()) {
    if (typeof option === "string") {
      const m = option.match(/^\s*([A-Za-z])[.)]\s*(.*)$/s);
      options.push(
        m
          ? { letter: m[1].toUpperCase(), text: m[2].trim() }
          : { letter: String.fromCharCode(65 + i), text: option.trim() },
      );
    } else if (option && typeof option.text === "string") {
      const letter = typeof option.letter === "string" && option.letter.trim()
        ? option.letter.trim()[0].toUpperCase()
        : String.fromCharCode(65 + i);
      options.push({ letter, text: option.text.trim() });
    }
  }

  const answerRaw = raw.correctLetter ?? raw.answer ?? raw.correct ?? "";
  const correctLetter = String(answerRaw).trim().replace(/[^A-Za-z]/g, "").slice(0, 1).toUpperCase();
  if (!correctLetter) return null;

  return {
    // The app numbers questions itself; a number left on the stem shows twice.
    question: raw.question.replace(/^\s*(?:c[âa]u|question|q)?\s*\d{1,3}\s*[.:)]\s*/i, "").trim(),
    options,
    correctLetter,
    explain: typeof raw.explain === "string" ? raw.explain : "",
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000; // chunked: spreading a whole PDF at once overflows the call stack
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (;;) {
        const i = next++;
        if (i >= items.length) return;
        results[i] = await fn(items[i], i);
      }
    }),
  );
  return results;
}

// 503 "high demand" comes back regularly from the free tier and clears in
// seconds, so one is not a failure worth showing anyone. A 429 is retried
// once too — it may be the per-minute window rather than the daily quota —
// but if it persists it is reported as capacity rather than as an error,
// since no amount of retrying fixes a quota that resets tomorrow.
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

async function readPages(
  pdfBase64: string,
  from: number,
  to: number,
  apiKey: string,
  // deno-lint-ignore no-explicit-any
): Promise<{ subject?: string; questions: any[] }> {
  let lastError = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await readPagesOnce(pdfBase64, from, to, apiKey);
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      const status = Number(lastError.match(/failed \((\d{3})\)/)?.[1] ?? 0);
      if (attempt === MAX_ATTEMPTS || !RETRYABLE.has(status)) throw e;
      console.log(`pages ${from}-${to}: ${status}, retrying (${attempt}/${MAX_ATTEMPTS})`);
      await new Promise((r) => setTimeout(r, attempt * 4000));
    }
  }
  throw new Error(lastError);
}

async function readPagesOnce(
  pdfBase64: string,
  from: number,
  to: number,
  apiKey: string,
  // deno-lint-ignore no-explicit-any
): Promise<{ subject?: string; questions: any[] }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { inline_data: { mime_type: "application/pdf", data: pdfBase64 } },
                {
                  text:
                    `${PROMPT}\n\nRead ONLY the questions that begin on pages ${from} to ${to} ` +
                    `of this document. Ignore every other page, except that you should still ` +
                    `use an answer key wherever it appears in the paper.`,
                },
              ],
            },
          ],
          // No responseSchema: pairing one with a PDF makes this endpoint
          // answer 503 "high demand" no matter how small the file — verified
          // by sending a 716-byte PDF with and without it, text-only requests
          // succeeding throughout. responseMimeType alone is accepted, so the
          // shape is specified in the prompt and validated on the way out.
          generationConfig: {
            responseMimeType: "application/json",
            maxOutputTokens: 8192,
            // This model reasons before answering (responses carry a
            // thoughtSignature). Left uncapped it spends minutes — and much of
            // the output budget — thinking about a page of multiple-choice
            // questions, which is transcription, not a problem to reason
            // about. A small budget keeps it quick without making it careless.
            thinkingConfig: { thinkingBudget: 128 },
          },
        }),
      },
    );
    if (!res.ok) {
      throw new Error(`Gemini request failed (${res.status}): ${await res.text()}`);
    }
    const json = await res.json();
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) {
      const reason = json.candidates?.[0]?.finishReason;
      throw new Error(`Gemini returned no content${reason ? ` (finishReason: ${reason})` : ""}.`);
    }
    return JSON.parse(raw);
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) return jsonResponse({ error: "GEMINI_API_KEY is not configured." }, 500);

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) return jsonResponse({ error: "No file provided." }, 400);
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      return jsonResponse({ error: "Reading with AI supports .pdf files only." }, 400);
    }

    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);

    // Page count decides how the work is split. unpdf only reads the
    // structure here; nothing is rendered or extracted.
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const numPages = pdf.numPages;

    const ranges: [number, number][] = [];
    const pagesPerCall = Math.max(PAGES_PER_CALL, Math.ceil(numPages / MAX_CALLS));
    for (let start = 1; start <= numPages; start += pagesPerCall) {
      ranges.push([start, Math.min(start + pagesPerCall - 1, numPages)]);
    }

    const authClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } },
    );
    const { data: { user } } = await authClient.auth.getUser();
    if (!user) return jsonResponse({ error: "Not signed in." }, 401);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60_000).toISOString();
    const startOfUtcDay = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    ).toISOString();

    const [minuteResult, dayResult, userDayResult] = await Promise.all([
      admin.from("ai_usage_events").select("id", { count: "exact", head: true })
        .gte("created_at", oneMinuteAgo),
      admin.from("ai_usage_events").select("id", { count: "exact", head: true })
        .gte("created_at", startOfUtcDay),
      admin.from("ai_usage_events").select("id", { count: "exact", head: true })
        .gte("created_at", startOfUtcDay).eq("user_id", user.id),
    ]);

    const callsNeeded = ranges.length;
    console.log(`reading ${numPages} pages as ${callsNeeded} call(s) of ${pagesPerCall}`);

    if ((dayResult.count ?? 0) + callsNeeded > DAY_LIMIT) {
      return jsonResponse({
        capacityError:
          "AI reading has hit its shared daily capacity (this app stays on Gemini's free tier) — resets at midnight UTC.",
      });
    }
    if ((userDayResult.count ?? 0) + callsNeeded > USER_DAY_LIMIT) {
      return jsonResponse({
        capacityError: `You've used up your AI allowance for today (${USER_DAY_LIMIT} requests, and this paper needs ${callsNeeded}) — it resets at midnight UTC.`,
      });
    }
    if ((minuteResult.count ?? 0) + callsNeeded > MINUTE_LIMIT) {
      return jsonResponse({ retryAfterSec: QUEUE_RETRY_SEC });
    }

    await admin
      .from("ai_usage_events")
      .insert(Array.from({ length: callsNeeded }, () => ({ user_id: user.id })));

    const pdfBase64 = uint8ToBase64(bytes);
    const startedAt = Date.now();
    const settled = await mapWithConcurrency(ranges, CALL_CONCURRENCY, async ([from, to], i) => {
      try {
        return { ok: true as const, result: await readPages(pdfBase64, from, to, apiKey) };
      } catch (e) {
        console.error(`pages ${from}-${to} (call ${i + 1}/${ranges.length}) failed:`, e);
        return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
      }
    });
    console.log(
      `gemini: ${settled.filter((s) => s.ok).length}/${ranges.length} ranges ok in ${Date.now() - startedAt}ms`,
    );

    const succeeded = settled.flatMap((s) => (s.ok ? [s.result] : []));
    if (succeeded.length === 0) {
      const first = settled.find((s) => !s.ok);
      const message = first && !first.ok ? first.error : "Gemini returned no content.";
      // Google's own free-tier quota, which is separate from this app's caps
      // and can be exhausted even when ours have room.
      if (/\(429\)/.test(message)) {
        return jsonResponse({
          capacityError:
            "Gemini's own free-tier quota is used up for now — that's Google's daily limit, not this app's. It resets on their schedule (usually within a day); the plain-text import still works in the meantime.",
        });
      }
      return jsonResponse({ error: message }, 502);
    }

    // Page ranges are a prompt instruction, not a hard guarantee, so a
    // question sitting across a boundary can come back from two calls.
    //
    // The key is the whole question — stem, answer and every option — and not
    // an opening slice of the stem, which is what this used to use. Papers
    // repeat their lead-ins: "What would the following Python code print
    // out?" is 47 characters before anything distinguishing starts, and two
    // such questions in Practice-test-collection/ are identical for 60. A
    // prefix key silently deletes the second one.
    //
    // The two failure directions are not equal. Too loose a key leaves a
    // visible duplicate that the owner deletes in the review step; too tight
    // a one removes a question nobody knows was there. Collapsing whitespace
    // still absorbs the formatting jitter between two readings of one page,
    // which is the only difference a genuine repeat should have.
    const dedupeKey = (q: GeminiQuestion) =>
      [q.question, q.correctLetter, ...q.options.map((o) => `${o.letter}${o.text}`)]
        .join("\u0000")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();

    const seen = new Set<string>();
    const questions = succeeded
      .flatMap((s) => (Array.isArray(s.questions) ? s.questions : []))
      .map(normalizeQuestion)
      .filter((q): q is GeminiQuestion => q !== null)
      .filter((q) => q.options.length >= 2 && q.options.some((o) => o.letter === q.correctLetter))
      .filter((q) => {
        const key = dedupeKey(q);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((q) => ({
        text: q.question,
        image: "",
        options: Object.fromEntries(q.options.map((o) => [o.letter, o.text])),
        order: q.options.map((o) => o.letter),
        answer: q.correctLetter,
        explain: q.explain || "",
      }));

    return jsonResponse({
      subject: succeeded.find((s) => s.subject)?.subject || "Untitled",
      questions,
      pagesRead: numPages,
      callsFailed: ranges.length - succeeded.length,
    });
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : "Reading failed." }, 500);
  }
});
