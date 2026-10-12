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
// The mark carries the design's solid offset shadow, but as a `drop-shadow`
// filter rather than the `box-shadow` the rest of the app uses. That is the
// whole point here: box-shadow would trace the image's rectangle and hang a
// black step off empty transparent corners, while drop-shadow follows the
// alpha channel, so the shadow is cow-shaped — under the muzzle, behind the
// ears, along the horns.
//
// Decorative by default. The header puts the app's name in text right beside
// it, so announcing "cow" as well would just be noise for a screen reader;
// pass a title only where the mark stands alone.
import Image from "next/image";

/** Width-to-height of the artwork, so callers only ever pass a width. */
const ASPECT = 512 / 412;

export function CowLogo({ size = 42, title }: { size?: number; title?: string }) {
  // Scaled from the width rather than fixed, so the mark still looks like
  // itself if it is ever used bigger than the header. At the header's 38px
  // this is 2px: 1px disappears and 3px is as thick as the cow's own
  // outlines, which turns the face muddy. Checked by rendering at size.
  const offset = Math.max(1, Math.round(size / 19));

  return (
    <Image
      src="/cow-logo.png"
      alt={title ?? ""}
      width={size}
      height={Math.round(size / ASPECT)}
      // In the header of every page, so it should not arrive a beat late.
      priority
      className="block flex-none"
      style={{ filter: `drop-shadow(${offset}px ${offset}px 0 var(--ink))` }}
    />
  );
}
