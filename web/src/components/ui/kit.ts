// The handful of shapes the whole design is built from, as class strings.
//
// Nearly every surface in design-con-bo.html is the same idea repeated: a
// 2px ink outline, a solid offset shadow, and a generous corner. Writing that
// out on each element invites drift — a 1px border here, a blurred shadow
// there — and the look falls apart quickly, because it is the consistency of
// the outline that carries it. So the shapes live here and screens compose
// them.
//
// Plain strings rather than components on purpose: the codebase styles with
// Tailwind classes inline, and a string can be extended at the call site
// (`${card} p-5`) without inventing a prop for every variation.

/** Solid offset shadows. Never blurred — that is what makes a panel read as
 *  a paper cut-out rather than a floating card. */
export const shadowSm = "shadow-[3px_3px_0_var(--ink)]";
export const shadowMd = "shadow-[5px_5px_0_var(--ink)]";
export const shadowLg = "shadow-[8px_8px_0_var(--ink)]";

/** A raised panel: the default container for anything on the page. */
export const card = `rounded-[18px] border-2 border-ink bg-surface ${shadowMd}`;

/** A quieter panel — used for rows inside a card, where a second full shadow
 *  would stack into visual noise. */
export const tile = "rounded-[14px] border-2 border-ink bg-surface";

/** Anything interactive is a pill. Buttons carry a shadow that collapses on
 *  press, which is where the design's tactility comes from: the button
 *  physically moves onto the page rather than just changing colour. */
const pressable =
  "inline-flex items-center justify-center gap-2 rounded-full border-2 border-ink " +
  "font-semibold transition-all active:translate-x-[2px] active:translate-y-[2px] " +
  "active:shadow-none disabled:pointer-events-none disabled:opacity-45";

/** The one action a screen most wants you to take. */
export const btnPrimary = `${pressable} ${shadowSm} bg-pink text-ink px-5 py-2.5 hover:bg-pink-mid`;

/** Everything else. */
export const btnGhost = `${pressable} ${shadowSm} bg-surface text-ink px-4 py-2 hover:bg-surface-sunken`;

/** Destructive actions — same shape, and the pink deepens rather than
 *  switching to a warning red the palette doesn't contain. */
export const btnDanger = `${pressable} ${shadowSm} bg-pink-soft text-pink-deep px-4 py-2 hover:bg-pink`;

/** Small pill used for counts and statuses, not for clicking. */
export const chip =
  "inline-flex items-center gap-1.5 rounded-full border-2 border-ink px-3 py-1 text-xs font-semibold";

/** Text inputs, matching the button outline so a form reads as one family. */
export const field =
  "w-full rounded-full border-2 border-ink bg-surface px-4 py-2 text-sm " +
  "placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-pink";

/** A <select> in the same pill shape. The extra class is in globals.css
 *  because it needs an inline-SVG arrow: a native select draws its own at
 *  the right edge, which on a pill lands in the middle of the curve. */
export const selectField = `${field} select-field`;

/** The display face, for headings and the app name. Deliberately narrow in
 *  scope — it is a heavy rounded face, right for a few words and tiring for
 *  a paragraph, so anything that is read rather than glanced at stays in the
 *  body face (Arial) and needs no class. */
export const display = "font-[family-name:var(--font-display)] font-extrabold";
