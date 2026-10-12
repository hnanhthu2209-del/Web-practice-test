// The app's cow mark, shown in the header beside the app name.
//
// This was an inline SVG traced from design-con-bo.html. It is now the
// artwork in public/cow-logo.png, cut out of the source picture: the white
// background was flood-filled away from the border and only the largest
// connected object kept, which drops the loose lettering that was sitting
// around the cow while preserving the whites *inside* it — the face patch
// between the eyes and the eye whites would both have been punched through
// by a plain "delete every white pixel".
//
// The mark is the bare artwork now: no disc, no ring, no shadow. Its only
// treatment is a thin ink line around its own silhouette.
//
// CSS has no "stroke this image's alpha", so that line is built from four
// 1px drop-shadows, one per direction: each shadows the running composite,
// so together they lay a ring of ink just outside the cow's edge and the
// diagonals fill in from the overlap. Four is enough at this size; more
// directions only matter once the line is thick enough to show corners.
//
// Decorative by default. The header puts the app's name in text right beside
// it, so announcing "cow" as well would just be noise for a screen reader;
// pass a title only where the mark stands alone.
import Image from "next/image";

/** Width-to-height of the artwork, so callers only ever pass a width. */
const ASPECT = 512 / 412;

export function CowLogo({ size = 42, title }: { size?: number; title?: string }) {
  // 0.5px at the header's size, scaling with the mark so it stays in
  // proportion if used bigger.
  //
  // Half a pixel is a real instruction, not a rounding error, but what it
  // buys depends on the screen: on a 2x display it is one crisp device
  // pixel, while on a 1x one the browser has no whole pixel to fill and
  // anti-aliases it to a soft grey edge — thinner-looking, slightly less
  // crisp. That is the trade at this weight. Rendering the steps showed
  // 1px as a definite contour, 0.5px as the thinnest that still reads as a
  // line, and 0.25px as essentially nothing.
  const stroke = size / 76;
  const outline = [
    `drop-shadow(${stroke}px 0 0 var(--ink))`,
    `drop-shadow(-${stroke}px 0 0 var(--ink))`,
    `drop-shadow(0 ${stroke}px 0 var(--ink))`,
    `drop-shadow(0 -${stroke}px 0 var(--ink))`,
  ].join(" ");

  return (
    <Image
      src="/cow-logo.png"
      alt={title ?? ""}
      width={size}
      height={Math.round(size / ASPECT)}
      // In the header of every page, so it should not arrive a beat late.
      priority
      className="block flex-none"
      style={{ filter: outline }}
    />
  );
}
