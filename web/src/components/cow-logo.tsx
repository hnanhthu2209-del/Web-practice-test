// The app's cow mark, lifted from design-con-bo.html's header.
//
// Kept as inline SVG rather than a file in public/: it is tiny, it needs to
// pick up the ink colour, and inlining means it paints with the first render
// instead of arriving a request later — which matters for a mark that sits
// in the header of every page.
//
// Decorative by default. The header puts the app's name in text right beside
// it, so announcing "cow" as well would just be noise for a screen reader;
// pass a title only where the mark stands alone.
export function CowLogo({ size = 42, title }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={(size / 42) * 36}
      viewBox="0 0 42 36"
      fill="none"
      role={title ? "img" : "presentation"}
      aria-hidden={title ? undefined : true}
      className="block flex-none"
    >
      {title && <title>{title}</title>}
      {/* ears */}
      <ellipse cx="6.5" cy="13" rx="5" ry="6.5" transform="rotate(-18 6.5 13)" fill="var(--ink)" />
      <ellipse cx="35.5" cy="13" rx="5" ry="6.5" transform="rotate(18 35.5 13)" fill="var(--ink)" />
      {/* face */}
      <path
        d="M7 13.5C7 7.7 13 4 21 4s14 3.7 14 9.5v3.3C35 25 28.7 31 21 31S7 25 7 16.8z"
        fill="#fff"
        stroke="var(--ink)"
        strokeWidth="2.2"
      />
      <circle cx="15.4" cy="15.6" r="1.9" fill="var(--ink)" />
      <circle cx="26.6" cy="15.6" r="1.9" fill="var(--ink)" />
      {/* muzzle */}
      <ellipse cx="21" cy="24.2" rx="8" ry="5.4" fill="#F7C9C4" stroke="var(--ink)" strokeWidth="2.2" />
      <ellipse cx="17.9" cy="23.6" rx="1.2" ry="1.6" fill="var(--ink)" />
      <ellipse cx="24.1" cy="23.6" rx="1.2" ry="1.6" fill="var(--ink)" />
    </svg>
  );
}
