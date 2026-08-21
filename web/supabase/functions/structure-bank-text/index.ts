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
const USER_DAY_LIMIT = 10; // fairness cap, independent of the shared quota
const QUEUE_RETRY_SEC = 20; // how long the client waits before retrying a minute-limit hit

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

Return every question found in the text, in the order they appear.`;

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

    if ((dayResult.count ?? 0) >= DAY_LIMIT) {
      return jsonResponse({
        capacityError:
          "AI structuring has hit its shared daily capacity (this app stays on Gemini's free tier) — resets at midnight UTC.",
      });
    }
    if ((userDayResult.count ?? 0) >= USER_DAY_LIMIT) {
      return jsonResponse({
        capacityError: `You've used AI structuring ${USER_DAY_LIMIT} times today — that per-user limit resets at midnight UTC.`,
      });
    }
    if ((minuteResult.count ?? 0) >= MINUTE_LIMIT) {
      // Soft limit, not a hard stop — the free tier's per-minute window
      // passes quickly, so queuing (client waits and retries) gives a much
      // better result than telling someone to come back tomorrow.
      return jsonResponse({ retryAfterSec: QUEUE_RETRY_SEC });
    }

    // Reserve the slot before calling Gemini — if the call then fails
    // below, the reservation still stands. That errs on the side of
    // staying under quota rather than risking a race that overshoots it.
    await admin.from("ai_usage_events").insert({ user_id: user.id });

    const geminiRes = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${PROMPT}\n\n---\n\n${text}` }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: RESPONSE_SCHEMA,
          },
        }),
      },
    );

    if (!geminiRes.ok) {
      const detail = await geminiRes.text();
      return jsonResponse({ error: `Gemini request failed: ${detail}` }, 502);
    }

    const geminiJson = await geminiRes.json();
    const raw = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) {
      return jsonResponse({ error: "Gemini returned no content." }, 502);
    }

    type GeminiQuestion = {
      question: string;
      options: { letter: string; text: string }[];
      correctLetter: string;
      explain?: string;
    };
    const structured: { subject?: string; questions: GeminiQuestion[] } = JSON.parse(raw);

    // Reshape into the app's DraftQuestion convention (options as a
    // letter-keyed object + an explicit order array) so the client can
    // treat this exactly like a regex-parsed result.
    const questions = structured.questions
      .filter((q) => q.options.length >= 2 && q.options.some((o) => o.letter === q.correctLetter))
      .map((q) => ({
        text: q.question,
        image: "",
        options: Object.fromEntries(q.options.map((o) => [o.letter, o.text])),
        order: q.options.map((o) => o.letter),
        answer: q.correctLetter,
        explain: q.explain || "",
      }));

    return jsonResponse({ subject: structured.subject || "Untitled", questions });
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : "Structuring failed." }, 500);
  }
});
