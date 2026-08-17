// Supabase Edge Function (Deno): turns a .docx or .pdf upload into plain
// text, so the import screen's "confirm & fix" step (import-view.tsx) has
// something to show the owner before it's reshaped into the app's
// Q1./A./ANSWER: bank format and run through the existing parser.
//
// Deliberately narrow scope for this phase: docx and text-layer PDFs only.
// No OCR — a scanned/image-only PDF or a plain image will extract as empty
// or near-empty text and the caller should treat that as "not supported
// yet," not silently save garbage. Image/scanned-PDF support is planned to
// land alongside the Gemini integration (OCR is the same kind of external
// call), not as a separate effort.
//
// Requires no request body other than the uploaded file — relies on
// Supabase's platform-level JWT verification (enabled by default for Edge
// Functions) to reject unauthenticated callers before this code even runs.
import mammoth from "npm:mammoth@1.8.0";
import { extractText, getDocumentProxy } from "npm:unpdf@0.11.0";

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return jsonResponse({ error: "No file provided." }, 400);
    }

    const name = file.name.toLowerCase();
    const buffer = await file.arrayBuffer();

    if (name.endsWith(".docx")) {
      const result = await mammoth.extractRawText({ arrayBuffer: buffer });
      return jsonResponse({ text: result.value });
    }

    if (name.endsWith(".pdf")) {
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const { text } = await extractText(pdf, { mergePages: true });
      return jsonResponse({ text });
    }

    return jsonResponse({ error: "Only .docx and .pdf are supported right now." }, 400);
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : "Extraction failed." }, 500);
  }
});
