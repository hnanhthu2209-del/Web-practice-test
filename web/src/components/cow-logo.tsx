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
// The file keeps its natural 1.243:1 proportions rather than being squared
// off, so `size` sets the width and the height follows; squaring it padded
// the cow with transparent bands and made it render smaller than asked for.
//
// Decorative by default. The header puts the app's name in text right beside
// it, so announcing "cow" as well would just be noise for a screen reader;
// pass a title only where the mark stands alone.
import Image from "next/image";

/** Width-to-height of the artwork, so callers only ever pass a width. */
const ASPECT = 512 / 412;

export function CowLogo({ size = 42, title }: { size?: number; title?: string }) {
  return (
    <Image
      src="/cow-logo.png"
      alt={title ?? ""}
      width={size}
      height={Math.round(size / ASPECT)}
      // In the header of every page, so it should not arrive a beat late.
      priority
      className="block flex-none"
    />
  );
}
