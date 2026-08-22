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
// Embedded images: docx images are extracted and embedded as data URIs
// directly in the returned text, at the position they appeared in the
// document — as an `IMAGE: data:...` line, the exact convention the
// existing parser (BANK_FORMAT.md) already understands for .txt banks. No
// downstream code needed to change for this: normalizeExtractedText and
// parseTextBank already handle IMAGE: lines correctly. PDF doesn't have
// docx's structured "media folder" to lean on — this only detects and
// counts embedded images there (via pdf.js's per-page operator list), then
// tells the caller how many were found so the UI can warn the owner to add
// them by hand, rather than attempting (and likely mis-locating) automatic
// placement.
//
// Known limitation — fractions/equations: a native Word equation object or
// a stacked-layout PDF formula (numerator above a line above a denominator)
// has no linear reading order. Plain-text extraction here just concatenates
// whatever text pieces it finds, losing the fraction bar/√-scope/grouping
// entirely (e.g. "f = 1/(2π)·√(k/m)" extracts as a flat "1 2π m k" with no
// division indicated) — by the time that reaches structure-bank-text,
// Gemini has no way to recover the lost structure either. Fixing this
// properly needs vision (show Gemini the actual equation image/region
// instead of pre-extracted flattened text), which is the same underlying
// capability the deferred OCR/highlight-detection work needs — not planned
// as a separate effort. Until then, math-heavy imports need the owner to
// manually retype affected formulas in Confirm & Fix.
//
// Requires no request body other than the uploaded file — relies on
// Supabase's platform-level JWT verification (enabled by default for Edge
// Functions) to reject unauthenticated callers before this code even runs.
import mammoth from "npm:mammoth@1.8.0";
import { extractText, getDocumentProxy } from "npm:unpdf@0.11.0";
import { OPS } from "npm:pdfjs-dist@4.9.155/legacy/build/pdf.mjs";
import { Buffer } from "node:buffer";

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

// Mammoth's convertToHtml keeps each <img> at the position it appeared in
// the document, unlike extractRawText (which was used before this and
// drops images entirely) — that positional info is exactly what lets an
// image land on the right question once this text is parsed.
function htmlToCanonicalText(html: string): string {
  let text = html;
  text = text.replace(/<img[^>]*\bsrc="([^"]*)"[^>]*>/gi, "\n\nIMAGE: $1\n\n");
  text = text.replace(/<\/p>/gi, "\n\n");
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<[^>]+>/g, ""); // strip remaining tags (bold/italic spans, etc.)
  text = text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
  return text;
}

async function extractDocx(buffer: ArrayBuffer) {
  let imageCount = 0;
  // Mammoth's `arrayBuffer` input option does not work in this Deno/npm-
  // specifier environment (fails with "Could not find file in options",
  // confirmed by direct testing) — `buffer` with a real Node Buffer is what
  // actually works here.
  const result = await mammoth.convertToHtml(
    { buffer: Buffer.from(buffer) },
    {
      convertImage: mammoth.images.imgElement((image: { contentType: string; read: (enc: string) => Promise<string> }) =>
        image.read("base64").then((base64: string) => {
          imageCount++;
          return { src: `data:${image.contentType};base64,${base64}` };
        }),
      ),
    },
  );
  return { text: htmlToCanonicalText(result.value), imageCount };
}

// Image XObjects painted via these ops are what "this page draws an
// embedded image" looks like at the PDF content-stream level — there's no
// higher-level "list the images" API the way docx's media folder gives us.
const IMAGE_OPS = new Set([OPS.paintImageXObject, OPS.paintJpegXObject, OPS.paintImageXObjectRepeat]);

async function countPdfImages(pdf: { numPages: number; getPage: (n: number) => Promise<unknown> }) {
  let count = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    // deno-lint-ignore no-explicit-any
    const page = (await pdf.getPage(i)) as any;
    const opList = await page.getOperatorList();
    for (const fn of opList.fnArray) {
      if (IMAGE_OPS.has(fn)) count++;
    }
  }
  return count;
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
      const { text, imageCount } = await extractDocx(buffer);
      return jsonResponse({ text, imagesEmbedded: imageCount });
    }

    if (name.endsWith(".pdf")) {
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const [{ text }, imagesFound] = await Promise.all([
        extractText(pdf, { mergePages: true }),
        countPdfImages(pdf),
      ]);
      return jsonResponse({ text, imagesFound });
    }

    return jsonResponse({ error: "Only .docx and .pdf are supported right now." }, 400);
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : "Extraction failed." }, 500);
  }
});
