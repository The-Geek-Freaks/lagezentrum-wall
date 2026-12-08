/**
 * The rail down the left edge of a screen: one area per page (or per layer of
 * the map). The area that is up is filled, and its shade runs off with the
 * page's stay, one step with every tick of the clock. A dot says that
 * something is open there; a figure under the word counts what it stands for.
 */

import type { Chrome } from './chrome';
import { el } from './format';

export interface RailEntry {
  /** The word on the area. */
  label: string;
  tone: 'amber' | 'cyan' | 'violet' | 'orange' | 'green' | 'red';
}

export interface Rail {
  root: HTMLElement;
  /** Fill the area at `index` and let its shade run off over `seconds`; -1 fills none. */
  activate(index: number, seconds: number): void;
  /** Stop the shade while an incident holds the screen. */
  hold(paused: boolean): void;
  /** A dot on an area: something is open on its page. */
  mark(index: number, level: 'crit' | 'warn' | ''): void;
  /** An area whose page has nothing to show right now steps back. */
  dim(index: number, empty: boolean): void;
  /** A figure above the word, for an area that counts something. */
  figure(index: number, text: string): void;
}

export function createRail(chrome: Chrome, entries: readonly RailEntry[]): Rail {
  const root = el('nav', 'lz-nav');
  const areas = entries.map((entry) => {
    const area = el('div');
    area.style.setProperty('--c', `var(--${entry.tone})`);
    const count = el('b');
    const shade = el('i');
    area.append(el('u'), count, el('span', '', entry.label), shade);
    root.append(area);
    return { area, shade, count };
  });
  let up = -1;
  let shownAt = 0;
  let stayMs = 0;
  let held = false;
  chrome.everySecond(() => {
    const shade = areas[up]?.shade;
    if (!shade || held || stayMs <= 0) return;
    shade.style.transform = `scaleY(${Math.max(0, 1 - (Date.now() - shownAt) / stayMs).toFixed(3)})`;
  });
  return {
    root,
    activate: (index, seconds) => {
      up = index;
      shownAt = Date.now();
      stayMs = seconds * 1000;
      areas.forEach(({ area, shade }, at) => {
        area.classList.toggle('on', at === index);
        shade.style.transform = 'scaleY(1)';
      });
    },
    hold: (paused) => { held = paused; },
    mark: (index, level) => {
      const area = areas[index]?.area;
      if (!area) return;
      if (level) area.dataset.open = level;
      else delete area.dataset.open;
    },
    dim: (index, empty) => { areas[index]?.area.classList.toggle('empty', empty); },
    figure: (index, text) => {
      const count = areas[index]?.count;
      if (count && count.textContent !== text) count.textContent = text;
    },
  };
}
