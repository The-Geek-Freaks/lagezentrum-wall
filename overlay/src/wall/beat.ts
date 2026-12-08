/**
 * One beat for every decorative animation of the wall display.
 *
 * A television redraws its whole picture whenever anything on the page changes,
 * and on these sets that costs more processor time than the page itself. So all
 * endless animations advance in steps (see `steps()` in wall.css and the ticker
 * in chrome.ts), every step is a multiple of 40 ms long, and this module moves
 * their start times onto the same 40 ms grid. The steps then fall together and
 * the picture is redrawn 25 times a second at most, instead of 60.
 *
 * Measured on the TCL 55Q6C with the map view: renderer 76 % and app 82 % of a
 * core with free-running animations, 9 % and 29 % with the ticker alone on the beat.
 */

const BEAT_MS = 40;

function snap(animation: Animation, grid: number): void {
  if (typeof animation.startTime !== 'number') return;
  const snapped = Math.round(animation.startTime / grid) * grid;
  // Rounding moves an animation by half a grid step at most, so nothing visibly jumps.
  if (snapped !== animation.startTime) animation.startTime = snapped;
}

/**
 * Put every endless animation below `scope` on the beat. Safe to call again
 * and again. `grid` is for a part of the page whose animations all step more
 * slowly: on the iFFALCON every redrawn picture costs about a fiftieth of a
 * processor core for a second, whatever its size, so its pages step five times
 * a second and need their steps to fall together on that coarser grid.
 */
export function alignToBeat(scope: Document | Element = document, grid = BEAT_MS): void {
  for (const animation of scope.getAnimations({ subtree: true })) {
    if (animation.effect?.getComputedTiming().iterations !== Infinity) continue;
    if (animation.pending) void animation.ready.then((ready) => snap(ready, grid)).catch(() => undefined);
    else snap(animation, grid);
  }
}
