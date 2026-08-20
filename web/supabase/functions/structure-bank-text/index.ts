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
// Answer provenance note: this only STRUCTURES text that already contains
// the answer (extracts what's there into fields) — it doesn't invent or
// reason out an answer the way PRD §4.4's answer-generation flow does. The
// caller still records answer_source as 'human', since the correct answer
// originates from the source document, not from Gemini's own knowledge.
//
// Requires the GEMINI_API_KEY secret (`supabase secrets set
// GEMINI_API_KEY=...`) and relies on Supabase's platform-level JWT
// verification (enabled by default) to reject unauthenticated callers.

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
