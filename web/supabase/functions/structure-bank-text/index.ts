// Supabase Edge Function (Deno): fallback structuring for bank text the
// free regex normalizer (normalizeExtractedText, src/lib/parse-bank.ts)
// couldn't fully clean up. Where the regex pass only recognizes patterns
// we've explicitly coded for, this hands the raw text to Gemini with a
// JSON schema and lets it understand arbitrary phrasing/numbering/language
// instead of pattern-matching — the general solution the regex approach
// structurally can't be.
//
// Uses Gemini (not Claude) here on purpose: an Anthropic API key requires
// its own separate billing setup distinct from a Claude Pro subscription,
// which isn't set up yet — Gemini is what's already paid for and working.
// Revisit if/when Anthropic API billing gets set up (see PRD §7: Claude is
// allowed for parsing/structuring tasks like this one).
//
// Called from import-view.tsx only when parseTextBank still reports errors
// after the regex pass — well-formed files never hit this, so most imports
// stay free/instant.
//
// Rate limiting: this app intentionally stays on the Gemini FREE tier only
// (no billing enabled) — one GEMINI_API_KEY shared across every user, so
// quota exposure scales with total app usage, not any one user's. Three
// independent caps, checked against ai_usage_events before any Gemini call
// is spent:
//   - MINUTE_LIMIT: free tier is ~10 requests/minute: this app resolves the
//     hairline burst risk of near-simultaneous users by queuing (retryable
//     429-style response) rather than hard-rejecting.
//   - DAY_LIMIT: free tier is ~1,500 requests/day; capped at 80% for
//     safety margin, since Google's own docs say published limits aren't a
//     capacity guarantee. Hard stop for the rest of the UTC day.
//   - USER_DAY_LIMIT: independent per-user fairness cap, so one user (or a
//     retry loop bug) can't burn the whole shared daily budget alone.
//
// Answer provenance note: this only STRUCTURES text that already contains
// the answer (extracts what's there into fields) — it doesn't invent or
// reason out an answer the way PRD §4.4's answer-generation flow does. The
// caller still records answer_source as 'human', since the correct answer
// originates from the source document, not from Gemini's own knowledge.
//
// Requires the GEMINI_API_KEY secret (`supabase secrets set
// GEMINI_API_KEY=...`). SUPABASE_URL/SUPABASE_ANON_KEY/
// SUPABASE_SERVICE_ROLE_KEY are auto-injected by the platform, no setup
// needed. Relies on Supabase's platform-level JWT verification (enabled by
// default) to reject unauthenticated callers before this code even runs.
import { createClient } from "npm:@supabase/supabase-js@2";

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

const MINUTE_LIMIT = 8; // free tier ~10 RPM — leave headroom for other calls
const DAY_LIMIT = 1200; // 80% of the free tier's ~1,500 RPD
// Counted in Gemini CALLS, not imports: one import of a real bank is split
// into several calls (see splitIntoChunks), so the old value of 10 — written
// when an import meant exactly one call — would have allowed barely two
// imports a day.
const USER_DAY_LIMIT = 40;
const QUEUE_RETRY_SEC = 20; // how long the client waits before retrying a minute-limit hit

// Asking for one structured pass over a whole document does not work: the
// model has to re-emit every question, option and explanation it was given,
// so the response is about as long as the input and generation time scales
// with it. A real 12-page bank (~28k chars) ran past the Edge Function's
// ~150s wall clock and the worker was killed with no response and nothing
// logged. Splitting the text and running the pieces concurrently turns that
// total into roughly the cost of the slowest piece.
const TARGET_CHUNK_CHARS = 7_000;
const MAX_CHUNKS = 8;
const CHUNK_CONCURRENCY = 3; // stays under the free tier's per-minute ceiling
const GEMINI_TIMEOUT_MS = 60_000;

// A chunk boundary has to fall between questions — cutting one in half would
// corrupt it. Lines that open a question are the only safe split points, so
// chunks grow to at least the target size and then wait for the next one.
const QUESTION_START = /^\s*(?:c[âa]u|question|q)?\s*\d{1,3}\s*[.)：:]/i;

function splitIntoChunks(text: string): string[] {
  if (text.length <= TARGET_CHUNK_CHARS) return [text];
  // Grow the target if the document is long enough that the default would
  // exceed MAX_CHUNKS, so chunk count stays bounded instead of the pieces
  // staying small.
  const target = Math.max(TARGET_CHUNK_CHARS, Math.ceil(text.length / MAX_CHUNKS));

  const chunks: string[] = [];
  let current: string[] = [];
  let currentLen = 0;
  for (const line of text.split("\n")) {
    if (currentLen >= target && QUESTION_START.test(line) && current.length) {
      chunks.push(current.join("\n"));
      current = [];
      currentLen = 0;
    }
    current.push(line);
    currentLen += line.length + 1;
  }
  if (current.length) chunks.push(current.join("\n"));

  // Text with no recognizable numbering yields no split points at all, which
  // would put us right back to one oversized call — fall back to a blind cut
  // for any piece that stayed too big. Such a cut can damage the question it
  // lands in; that question simply fails validation below and is dropped,
  // which is preferable to the whole import timing out.
  return chunks.flatMap((chunk) =>
    chunk.length > target * 2
      ? Array.from(
        { length: Math.ceil(chunk.length / target) },
        (_, i) => chunk.slice(i * target, (i + 1) * target),
      )
      : [chunk]
  );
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

// Options as a letter/text array, not an object with dynamic keys — JSON
// Schema (and Gemini's structured-output support for it) doesn't have a
// clean way to express "an object with arbitrary property names," so an
// array of {letter, text} pairs is the reliable shape to ask for.
const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    subject: { type: "string" },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          options: {
            type: "array",
            items: {
              type: "object",
              properties: {
                letter: { type: "string" },
                text: { type: "string" },
              },
              required: ["letter", "text"],
            },
          },
          correctLetter: { type: "string" },
          explain: { type: "string" },
          image: { type: "string" },
        },
        required: ["question", "options", "correctLetter"],
      },
    },
  },
  required: ["questions"],
};

const PROMPT = `You are structuring a multiple-choice question bank out of raw, messy
extracted document text (from a .docx or .pdf). The text may be in Vietnamese or
English, may have inconsistent numbering/labeling, and may already contain the
correct answer written out in some form (an explicit marker, a note, "correct: X",
etc.) — extract it, do not invent or guess an answer that isn't indicated in the text.

Preserve the original wording, math notation, and language of each question/option
exactly as written — you are structuring the text, not rewriting or translating it.
Exception: strip any leading question-number label ("1.", "Q3.", "Câu 5:", etc.) from
the "question" field — the app numbers questions itself, so a number baked into the
text would show up doubled.

If a question's explanation/rationale is present in the text, include it in "explain";
otherwise leave "explain" as an empty string. Do not fabricate explanations.

Some questions are followed by a line like "IMAGE: [[IMG_0]]". That token stands in
for a picture belonging to that question. Copy the token exactly as written into that
question's "image" field, and leave it out of the question text. Use an empty "image"
for questions with no such line. Never invent a token that wasn't in the text.

Return every question found in the text, in the order they appear.`;

type GeminiQuestion = {
  question: string;
  options: { letter: string; text: string }[];
  correctLetter: string;
  explain?: string;
  image?: string;
};

// One chunk -> one Gemini call. Always bounded by an explicit timeout: an
// unbounded fetch here is what let the worker sit until the platform killed
// it, producing a bare non-2xx with nothing to diagnose from.
async function structureChunk(
  chunk: string,
  apiKey: string,
): Promise<{ subject?: string; questions: GeminiQuestion[] }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const geminiRes = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${PROMPT}\n\n---\n\n${chunk}` }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: RESPONSE_SCHEMA,
            // Set explicitly: the default output ceiling is low enough that a
            // chunk's worth of questions can be cut off mid-JSON, which then
            // fails to parse for reasons that look nothing like truncation.
            maxOutputTokens: 8192,
          },
        }),
      },
    );

    if (!geminiRes.ok) {
      throw new Error(`Gemini request failed (${geminiRes.status}): ${await geminiRes.text()}`);
    }
    const geminiJson = await geminiRes.json();
    const raw = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) {
      const reason = geminiJson.candidates?.[0]?.finishReason;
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
    if (!apiKey) {
      return jsonResponse({ error: "GEMINI_API_KEY is not configured." }, 500);
    }

    const { text } = await req.json();
    if (!text || typeof text !== "string") {
      return jsonResponse({ error: "No text provided." }, 400);
    }

    // Identify the caller for the per-user fairness cap — via the
    // request's own JWT (forwarded Authorization header), not the
    // service-role client below, which is for privileged rate-limit
    // bookkeeping only.
    const authClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } },
    );
    const {
      data: { user },
    } = await authClient.auth.getUser();
    if (!user) {
      return jsonResponse({ error: "Not signed in." }, 401);
    }

    // Rate-limit bookkeeping needs to see every user's usage, not just the
    // caller's own rows — ai_usage_events grants nothing to
    // anon/authenticated, so this has to run as service_role (bypasses RLS).
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const nowDate = new Date();
    const oneMinuteAgo = new Date(nowDate.getTime() - 60_000).toISOString();
    const startOfUtcDay = new Date(
      Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()),
    ).toISOString();

    const [minuteResult, dayResult, userDayResult] = await Promise.all([
      admin
        .from("ai_usage_events")
        .select("id", { count: "exact", head: true })
        .gte("created_at", oneMinuteAgo),
      admin
        .from("ai_usage_events")
        .select("id", { count: "exact", head: true })
        .gte("created_at", startOfUtcDay),
      admin
        .from("ai_usage_events")
        .select("id", { count: "exact", head: true })
        .gte("created_at", startOfUtcDay)
        .eq("user_id", user.id),
    ]);

    // Every limit is now measured against the number of Gemini calls this
    // request will actually make, not a flat one-per-request, so the caps
    // still mean what they say once an import fans out into several calls.
    const chunks = splitIntoChunks(text);
    const callsNeeded = chunks.length;
    console.log(`structuring ${text.length} chars as ${callsNeeded} chunk(s)`);

    if ((dayResult.count ?? 0) + callsNeeded > DAY_LIMIT) {
      return jsonResponse({
        capacityError:
          "AI structuring has hit its shared daily capacity (this app stays on Gemini's free tier) — resets at midnight UTC.",
      });
    }
    if ((userDayResult.count ?? 0) + callsNeeded > USER_DAY_LIMIT) {
      return jsonResponse({
        capacityError: `You've used up your AI structuring allowance for today (${USER_DAY_LIMIT} requests, and this document needs ${callsNeeded}) — it resets at midnight UTC.`,
      });
    }
    if ((minuteResult.count ?? 0) + callsNeeded > MINUTE_LIMIT) {
      // Soft limit, not a hard stop — the free tier's per-minute window
      // passes quickly, so queuing (client waits and retries) gives a much
      // better result than telling someone to come back tomorrow.
      return jsonResponse({ retryAfterSec: QUEUE_RETRY_SEC });
    }

    // Reserve the slots before calling Gemini — if the calls then fail
    // below, the reservations still stand. That errs on the side of
    // staying under quota rather than risking a race that overshoots it.
    await admin
      .from("ai_usage_events")
      .insert(Array.from({ length: callsNeeded }, () => ({ user_id: user.id })));

    const startedAt = Date.now();
    const settled = await mapWithConcurrency(chunks, CHUNK_CONCURRENCY, async (chunk, i) => {
      try {
        const result = await structureChunk(chunk, apiKey);
        return { ok: true as const, result };
      } catch (e) {
        // One chunk failing shouldn't cost the user the rest of the
        // document — the successful chunks are still worth returning, and
        // the response says how many were lost so it isn't silent.
        console.error(`chunk ${i + 1}/${chunks.length} failed:`, e);
        return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
      }
    });
    console.log(
      `gemini: ${settled.filter((s) => s.ok).length}/${chunks.length} chunks ok in ${Date.now() - startedAt}ms`,
    );

    const succeeded = settled.flatMap((s) => (s.ok ? [s.result] : []));
    if (succeeded.length === 0) {
      const firstError = settled.find((s) => !s.ok);
      return jsonResponse(
        { error: firstError && !firstError.ok ? firstError.error : "Gemini returned no content." },
        502,
      );
    }

    // Reshape into the app's DraftQuestion convention (options as a
    // letter-keyed object + an explicit order array) so the client can
    // treat this exactly like a regex-parsed result. Chunks are merged in
    // document order, which mapWithConcurrency preserves.
    const questions = succeeded
      .flatMap((s) => s.questions ?? [])
      .filter((q) => q.options.length >= 2 && q.options.some((o) => o.letter === q.correctLetter))
      .map((q) => ({
        text: q.question,
        // Carries the placeholder token back to the client, which swaps the
        // real image data back in (see restoreImageData).
        image: q.image || "",
        options: Object.fromEntries(q.options.map((o) => [o.letter, o.text])),
        order: q.options.map((o) => o.letter),
        answer: q.correctLetter,
        explain: q.explain || "",
      }));

    return jsonResponse({
      subject: succeeded.find((s) => s.subject)?.subject || "Untitled",
      questions,
      chunksFailed: chunks.length - succeeded.length,
    });
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : "Structuring failed." }, 500);
  }
});
