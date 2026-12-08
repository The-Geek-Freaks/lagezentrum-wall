/**
 * Which page of a deck comes next. Kept free of the page itself so the rule
 * can be tested: tests/wall-rotation.test.mts.
 *
 * Pages take turns in their order, and those without content are passed over.
 * A page that carries something pressing (a storm warning, bins due today)
 * does not wait for its turn: once it has been away for a few minutes it is
 * shown next, and the order then carries on where it stood.
 */

export interface Candidate {
  /** Nothing to show: never chosen. */
  empty: boolean;
  /** Shows something that should not be out of sight for long. */
  urgent: boolean;
  /** When the page last came up, in ms; 0 for never. */
  shownAt: number;
}

// A pressing page is back on screen after this at the latest, whatever the order says.
export const URGENT_EVERY_MS = 4 * 60_000;
// In the regular order a page that was up a moment ago is passed over once, so a pressing page is not shown twice in a row.
export const RECENT_MS = 150_000;

export interface Choice {
  /** The page to show; the current one when no other has content. */
  index: number;
  /** Where the regular order stands afterwards. A pressing page shown out of turn does not move it. */
  cursor: number;
}

export function following(pages: readonly Candidate[], current: number, cursor: number, now: number): Choice {
  const pressing = pages.findIndex((page, index) => index !== current && !page.empty && page.urgent && now - page.shownAt > URGENT_EVERY_MS);
  if (pressing >= 0) return { index: pressing, cursor };
  // The first pass leaves out what was up a moment ago; the second takes whatever has content.
  for (const rested of [true, false]) {
    for (let step = 1; step <= pages.length; step += 1) {
      const index = (cursor + step) % pages.length;
      const page = pages[index];
      if (!page || index === current || page.empty) continue;
      if (rested && now - page.shownAt < RECENT_MS) continue;
      return { index, cursor: index };
    }
  }
  return { index: current, cursor };
}
