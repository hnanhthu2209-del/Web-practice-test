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
// The mark sits on an outlined disc carrying the design's solid offset
// shadow. Because the element is a full circle, `box-shadow` follows that
// radius and the shadow is a circle too — the same treatment every card and
// button in the app gets, just round.
//
// The disc is doing real work and not only decoration. An earlier version
// hung the shadow off the cow's own silhouette with a `drop-shadow` filter,
// and a disc behind the bare artwork reads as a black blob rather than a
// shadow, because the cow's ears are black and merge straight into it. The
// pale disc is what separates the two.
//
// Decorative by default. The header puts the app's name in text right beside
// it, so announcing "cow" as well would just be noise for a screen reader;
// pass a title only where the mark stands alone.
import Image from "next/image";
import { shadowSm } from "@/components/ui/kit";

/** Width-to-height of the artwork, so callers only ever pass a diameter. */
const ASPECT = 512 / 412;

/** How much of the disc's width the cow spans.
 *
 *  Not a round number because the cow is wide and eared: at 1.0 the circle
 *  clips both ear tips, and much below this it floats in the middle with a
 *  ring of dead space. Checked by rendering, not guessed. */
const COW_FILL = 0.86;

export function CowLogo({ size = 42, title }: { size?: number; title?: string }) {
  const cowWidth = Math.round(size * COW_FILL);

  return (
    <span
      className={`grid flex-none place-items-center overflow-hidden rounded-full border-2 border-ink bg-surface-sunken ${shadowSm}`}
      style={{ width: size, height: size }}
    >
      <Image
        src="/cow-logo.png"
        alt={title ?? ""}
        width={cowWidth}
        height={Math.round(cowWidth / ASPECT)}
        // In the header of every page, so it should not arrive a beat late.
        priority
      />
    </span>
  );
}
