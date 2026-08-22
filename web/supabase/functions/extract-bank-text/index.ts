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

// IMPORTANT — where the cost actually lives: pdf.js decodes every image on
// a page inside getOperatorList(), then hands the results over as "obj"
// messages that land in page.objs. That means by the time getOperatorList()
// resolves, the whole page's images are already decoded AND retained, and
// page.objs.get() below is just a cache lookup. Two earlier attempts at
// bounding this failed because they gated page.objs.get() — work that had
// already happened by then. The only levers that actually bite are:
// scanning fewer pages, calling page.cleanup() to release each page's
// decoded images (nothing else frees them, so they accumulated across the
// document until the isolate died), and screening on the dimensions pdf.js
// puts in the operator args before touching the pixels at all.
const MAX_EXTRACT_ATTEMPTS = 12;

// Pages are the only interruptible boundary (a single getOperatorList()
// can't be cut short once started), so both the page cap and the budget
// check apply there.
const MAX_IMAGE_PAGES = 15;
const IMAGE_BUDGET_MS = 15_000;

// Screened from the operator args (paintImageXObject carries [objId, w, h])
// BEFORE any pixel access, so an oversized image costs nothing beyond the
// decode pdf.js already did. A figure or diagram sits well under this; a
// 300dpi scanned page (~8.7MP) is far above it and isn't a figure at all.
const MAX_SOURCE_PIXELS = 4_000_000;

// Output ceiling for an extracted image. These are thumbnails for picking
// the right figure in the import UI, so full source resolution buys
// nothing — and downscaling (rather than skipping oversized images, which
// is what the previous attempt did) is what keeps a 300dpi scan usable
// instead of silently absent, while cutting the RGBA buffer, the PNG
// encode, and the base64 payload all at once.
const MAX_OUTPUT_PIXELS = 1_200_000;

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
function pixelsToPngDataUri(
  data: Uint8Array | Uint8ClampedArray,
  srcWidth: number,
  srcHeight: number,
): string {
  const channels = Math.round(data.length / (srcWidth * srcHeight));
  if (channels !== 1 && channels !== 3 && channels !== 4) {
    throw new Error(`Unsupported pixel format (${channels} bytes/pixel).`);
  }

  const scale = Math.max(1, Math.ceil(Math.sqrt((srcWidth * srcHeight) / MAX_OUTPUT_PIXELS)));
  const width = Math.max(1, Math.floor(srcWidth / scale));
  const height = Math.max(1, Math.floor(srcHeight / scale));

  // Nearest-neighbour resample, channel expansion (grayscale/RGB -> RGBA),
  // and PNG scanline framing (a filter-type byte, 0 = None, then width*4
  // RGBA bytes per row) all in a single pass writing straight into the
  // final buffer. The previous version materialised a full-size RGBA copy
  // first and then copied it again row by row — two extra full-resolution
  // allocations that a real scanned page could not fit in the isolate.
  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    const srcRow = Math.min(srcHeight - 1, y * scale) * srcWidth;
    for (let x = 0; x < width; x++) {
      const si = (srcRow + Math.min(srcWidth - 1, x * scale)) * channels;
      const di = rowStart + 1 + x * 4;
      if (channels === 1) {
        raw[di] = data[si];
        raw[di + 1] = data[si];
        raw[di + 2] = data[si];
        raw[di + 3] = 255;
      } else {
        raw[di] = data[si];
        raw[di + 1] = data[si + 1];
        raw[di + 2] = data[si + 2];
        raw[di + 3] = channels === 4 ? data[si + 3] : 255;
      }
    }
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

// Resolving an image object has two traps, and hitting either one hangs the
// whole request forever rather than failing:
//
//  1. pdf.js keeps images in two different stores. An image it decides to
//     cache document-wide — which is what happens as soon as one is reused
//     across pages, i.e. any repeated figure, logo or equation graphic —
//     gets a "g_"-prefixed id and is delivered to pdf.commonObjs, NOT to
//     page.objs. (pdf.js's own renderer branches on exactly this prefix.)
//     Asking the wrong store for it is the mistake this code made before.
//  2. PDFObjects.get(id, callback) does not reject or return for an id the
//     store doesn't have. It creates a pending entry and waits on its
//     promise indefinitely, so a wrong-store lookup never comes back.
//
// So: route on the prefix, and still treat a non-answer as "no image" after
// a bounded wait rather than trusting the store to always respond.
const OBJ_TIMEOUT_MS = 5_000;

function getPdfObj(
  // deno-lint-ignore no-explicit-any
  pdf: any,
  // deno-lint-ignore no-explicit-any
  page: any,
  objId: string,
): Promise<unknown> {
  const store = typeof objId === "string" && objId.startsWith("g_") ? pdf.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), OBJ_TIMEOUT_MS);
    try {
      store.get(objId, (data: unknown) => {
        clearTimeout(timer);
        resolve(data);
      });
    } catch {
      clearTimeout(timer);
      resolve(undefined);
    }
  });
}

async function extractPdfImages(
  // deno-lint-ignore no-explicit-any
  pdf: { numPages: number; getPage: (n: number) => Promise<unknown>; commonObjs: any },
) {
  const startedAt = Date.now();
  let totalFound = 0;
  let attempts = 0;
  let truncated = false;
  const images: string[] = [];
  const seen = new Set<string>();
  const pageLimit = Math.min(pdf.numPages, MAX_IMAGE_PAGES);
  if (pdf.numPages > pageLimit) truncated = true;

  for (let i = 1; i <= pageLimit; i++) {
    if (Date.now() - startedAt > IMAGE_BUDGET_MS) {
      truncated = true;
      break;
    }
    // deno-lint-ignore no-explicit-any
    const page = (await pdf.getPage(i)) as any;
    try {
      const opList = await page.getOperatorList();
      for (let j = 0; j < opList.fnArray.length; j++) {
        if (!IMAGE_OPS.has(opList.fnArray[j])) continue;
        totalFound++;
        // [objId, width, height] — see MAX_SOURCE_PIXELS.
        const [objId, srcWidth, srcHeight] = opList.argsArray[j];
        // One figure reused across pages (a logo, a shared diagram) shows up
        // once per placement. Resolving it again each time costs real time
        // and would only produce duplicate thumbnails to scroll past.
        if (seen.has(objId)) continue;
        seen.add(objId);
        if (attempts >= MAX_EXTRACT_ATTEMPTS) {
          truncated = true;
          continue;
        }
        // Also checked here, not just per page: a page holding many images
        // could otherwise run well past the budget before the next page
        // boundary is reached.
        if (Date.now() - startedAt > IMAGE_BUDGET_MS) {
          truncated = true;
          continue;
        }
        if (
          typeof srcWidth === "number" && typeof srcHeight === "number" &&
          srcWidth * srcHeight > MAX_SOURCE_PIXELS
        ) {
          truncated = true;
          continue;
        }
        attempts++;
        try {
          const imgData = (await getPdfObj(pdf, page, objId)) as
            | { data?: Uint8Array | Uint8ClampedArray; width?: number; height?: number }
            | undefined;
          if (imgData?.data && imgData.width && imgData.height) {
            images.push(pixelsToPngDataUri(imgData.data, imgData.width, imgData.height));
          }
        } catch {
          // Some referenced objects (masks, inline images resolved
          // differently, etc.) won't resolve to plain pixel data — skip
          // rather than fail the whole extraction over one image.
        }
      }
    } finally {
      // Releases this page's decoded images. Without it they stay reachable
      // from page.objs for the life of the document, which is what actually
      // exhausted the isolate's memory on real files.
      page.cleanup();
    }
  }

  console.log(
    `image pass: ${images.length} extracted / ${totalFound} found, ${attempts} decoded, ` +
      `${pageLimit}/${pdf.numPages} pages, ${Date.now() - startedAt}ms, truncated=${truncated}`,
  );
  return { totalFound, images, truncated };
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
      // Sequential, not Promise.all: running both at once doubled peak
      // memory, and the text result decides whether the image pass is worth
      // doing at all. A PDF with no text layer is a scan — every "image"
      // pdf.js reports is a whole page rather than a figure, and the caller
      // rejects the file as unsupported regardless (no OCR here), so
      // decoding them is pure waste. Doing it anyway is what pushed these
      // requests into the gateway timeout.
      const textStartedAt = Date.now();
      const { text } = await extractText(pdf, { mergePages: true });
      console.log(
        `text pass: ${text.length} chars from ${pdf.numPages} pages in ${Date.now() - textStartedAt}ms`,
      );
      if (!text.trim()) {
        return jsonResponse({ text, imagesFound: 0, pdfImages: [] });
      }

      // Images are a convenience; the extracted text is the whole point of
      // this endpoint. Anything that goes wrong in the image pass therefore
      // degrades to "no thumbnails" rather than failing the import, which is
      // what kept happening while this was load-bearing.
      let totalFound = 0;
      let images: string[] = [];
      let truncated = false;
      try {
        ({ totalFound, images, truncated } = await extractPdfImages(pdf));
      } catch (e) {
        console.error("image pass failed, returning text only:", e);
      }
      return jsonResponse({ text, imagesFound: totalFound, pdfImages: images, imagesTruncated: truncated });
    }

    return jsonResponse({ error: "Only .docx and .pdf are supported right now." }, 400);
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : "Extraction failed." }, 500);
  }
});
