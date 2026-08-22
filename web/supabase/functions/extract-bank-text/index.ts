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
// parseTextBank already handle IMAGE: lines correctly.
//
// PDF doesn't have docx's structured "media folder" to lean on, and pdf.js
// only exposes images as already-decoded raw pixel data (there's no
// shortcut to recover original JPEG bytes unmodified, regardless of the
// source encoding) — so this decodes each embedded image via pdf.js's
// per-page operator list, then re-encodes it as a PNG data URI. Unlike
// docx, there's no reliable document-order structure to place a PDF image
// on the right question automatically, so extracted images are returned as
// a flat list (`pdfImages`) for the owner to manually assign in the import
// UI, rather than attempting (and likely mis-locating) automatic placement.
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
import { deflateSync } from "node:zlib";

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

// A scanned/image-only PDF can report dozens of "images" (effectively one
// per page) — extracting/re-encoding that many would be slow and pointless
// (this function doesn't do OCR, so a scanned page's "image" is just the
// whole page, not a useful figure). Cap real extraction attempts; the
// caller still gets the true total count either way.
const MAX_EXTRACT_ATTEMPTS = 20;

// A raster figure/diagram is comfortably under this; a full-resolution
// scanned page (which pdf.js reports as just another embedded image) is
// typically far above it — e.g. a 300dpi A4 scan is ~8.7M pixels. Decoding
// + PNG-encoding a handful of those to raw RGBA in memory is what actually
// crashed the isolate against a real PDF (silently — WORKER_LIMIT, no
// exception), even though a tiny synthetic test image passed fine. Skipping
// oversized images caps worst-case memory per image regardless of how many
// are in the document.
const MAX_IMAGE_PIXELS = 1_500_000;

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

// Minimal, dependency-free PNG encoder (signature + IHDR + one zlib-
// compressed IDAT + IEND). Written by hand after pngjs proved unreliable in
// this Deno/npm-specifier environment (confirmed by testing: its .data
// buffer silently dropped every pixel past the first one, even after
// explicitly pre-allocating it) — the PNG format itself is simple and
// well-specified enough that a direct implementation is both more certain
// to work and easier to verify than fighting a library's undocumented
// behavior here.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const chunk = new Uint8Array(4 + typeBytes.length + data.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(typeBytes, 4);
  chunk.set(data, 4 + typeBytes.length);
  view.setUint32(4 + typeBytes.length + data.length, crc32(chunk.subarray(4, 4 + typeBytes.length + data.length)));
  return chunk;
}

// pdf.js decodes every embedded image (any original encoding, JPEG
// included) into raw pixel data before it can render it — there's no
// shortcut to recover the original compressed bytes unmodified. So this
// takes whatever raw pixel data pdf.js resolves and re-encodes it as a PNG
// itself, rather than special-casing JPEG-sourced images as a "simpler"
// path — decoded pixels are decoded pixels regardless of where they came
// from, so the same code handles every encoding pdf.js can decode.
function pixelsToPngDataUri(data: Uint8Array | Uint8ClampedArray, width: number, height: number): string {
  const channels = data.length / (width * height);
  const rgba = new Uint8Array(width * height * 4);
  if (channels === 4) {
    rgba.set(data);
  } else if (channels === 3) {
    for (let p = 0; p < width * height; p++) {
      rgba[p * 4] = data[p * 3];
      rgba[p * 4 + 1] = data[p * 3 + 1];
      rgba[p * 4 + 2] = data[p * 3 + 2];
      rgba[p * 4 + 3] = 255;
    }
  } else if (channels === 1) {
    for (let p = 0; p < width * height; p++) {
      rgba[p * 4] = data[p];
      rgba[p * 4 + 1] = data[p];
      rgba[p * 4 + 2] = data[p];
      rgba[p * 4 + 3] = 255;
    }
  } else {
    throw new Error(`Unsupported pixel format (${channels} bytes/pixel).`);
  }

  // Raw scanlines: a filter-type byte (0 = None) followed by width*4 RGBA
  // bytes, per row — PNG's uncompressed pixel layout before IDAT deflate.
  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width);
  ihdrView.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA

  // Assembled via .set() at computed offsets, not `new Uint8Array([...a, ...b])`
  // — spreading typed arrays into a JS array of boxed numbers briefly
  // multiplies memory use several times over for anything bigger than a
  // trivial test image, which is exactly what crashed the Edge Function's
  // isolate (WORKER_LIMIT, silent — no exception logged) against a real PDF
  // after passing fine against the tiny synthetic test image used to verify
  // this originally.
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = pngChunk("IHDR", ihdr);
  const idatChunk = pngChunk("IDAT", deflateSync(Buffer.from(raw)));
  const iendChunk = pngChunk("IEND", new Uint8Array(0));
  const png = new Uint8Array(signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let offset = 0;
  for (const part of [signature, ihdrChunk, idatChunk, iendChunk]) {
    png.set(part, offset);
    offset += part.length;
  }

  return `data:image/png;base64,${uint8ToBase64(png)}`;
}

// deno-lint-ignore no-explicit-any
function getPageObj(page: any, objId: string): Promise<unknown> {
  return new Promise((resolve) => page.objs.get(objId, resolve));
}

async function extractPdfImages(pdf: { numPages: number; getPage: (n: number) => Promise<unknown> }) {
  let totalFound = 0;
  const images: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    // deno-lint-ignore no-explicit-any
    const page = (await pdf.getPage(i)) as any;
    const opList = await page.getOperatorList();
    for (let j = 0; j < opList.fnArray.length; j++) {
      if (!IMAGE_OPS.has(opList.fnArray[j])) continue;
      totalFound++;
      if (images.length >= MAX_EXTRACT_ATTEMPTS) continue;
      try {
        const objId = opList.argsArray[j][0];
        const imgData = (await getPageObj(page, objId)) as
          | { data?: Uint8Array | Uint8ClampedArray; width?: number; height?: number }
          | undefined;
        if (imgData?.data && imgData.width && imgData.height) {
          if (imgData.width * imgData.height > MAX_IMAGE_PIXELS) continue;
          images.push(pixelsToPngDataUri(imgData.data, imgData.width, imgData.height));
        }
      } catch {
        // Some referenced objects (masks, inline images resolved
        // differently, etc.) won't resolve to plain pixel data — skip
        // rather than fail the whole extraction over one image.
      }
    }
  }
  return { totalFound, images };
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
      const [{ text }, { totalFound, images }] = await Promise.all([
        extractText(pdf, { mergePages: true }),
        extractPdfImages(pdf),
      ]);
      return jsonResponse({ text, imagesFound: totalFound, pdfImages: images });
    }

    return jsonResponse({ error: "Only .docx and .pdf are supported right now." }, 400);
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : "Extraction failed." }, 500);
  }
});
