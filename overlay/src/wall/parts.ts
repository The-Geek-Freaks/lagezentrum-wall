/**
 * Building blocks of the wall's fields (see panels.css): a field with its
 * heading, a row, a figure with its label, and the small drawings that several
 * pages use. Everything is built from nodes, never from text that data could
 * break out of.
 */

import type { WallHeadline } from '../../shared/wall-frame';
import { ago, el } from './format';
import { clockTime, spanOf } from './times';
import { newsroom, svg } from './ui';

export type Tone = '' | 'amber' | 'red' | 'violet' | 'green' | 'orange';

/** Marks a node to rise in with its page; `order` decides its turn. */
export function rise<T extends Element>(node: T, order: number): T {
  node.classList.add('lz-r');
  (node as unknown as HTMLElement).style.setProperty('--i', String(order));
  return node;
}

export interface Field {
  root: HTMLElement;
  /** Where the field's content goes, below the heading. */
  body: HTMLElement;
  /** The short note at the right end of the heading. */
  note(text: string): void;
  tone(tone: Tone): void;
  /** The red border of a field in which something wants doing now. */
  hot(on: boolean): void;
}

/** A field with cut corners and a one-line heading. Without `title` it has no heading. */
export function field(title: string, tone: Tone = '', className = ''): Field {
  const root = el('section', `lz-pan ${className}`.trim());
  const inner = el('div', 'lz-in');
  const body = el('div', 'lz-pan-body');
  const note = el('em');
  const label = el('div', 'lz-lab');
  if (tone) label.dataset.tone = tone;
  label.append(el('span', '', title), note);
  if (title) inner.append(label);
  inner.append(body);
  root.append(inner);
  return {
    root,
    body,
    note: (text) => { note.textContent = text; },
    tone: (value) => { if (value) label.dataset.tone = value; else delete label.dataset.tone; },
    hot: (on) => root.classList.toggle('hot', on),
  };
}

/** A small heading with the figure under it. */
/**
 * How old figures are, for the heading of their field: "STAND 14:39" while they are current, "VOR 3 H" once
 * they are older than `staleMs` (twice the pace of their source). `stale` says which, so the field can be set back.
 */
export function ageNote(at: number, staleMs: number, now: number): { text: string; stale: boolean } {
  if (at <= 0) return { text: '', stale: false };
  const stale = now - at > staleMs;
  return { text: stale ? `VOR ${spanOf((now - at) / 1000).toUpperCase()}` : `STAND ${clockTime(at)}`, stale };
}

export function fact(label: string, value: string, state = ''): HTMLElement {
  const row = el('div', 'lz-fig');
  if (state) row.dataset.state = state;
  row.append(el('span', '', label), el('b', '', value));
  return row;
}

/** A label with its value at the other end of the line. */
export function pair(label: string, value: string): HTMLElement {
  const row = el('div', 'lz-kv');
  row.append(el('b', '', label), el('em', '', value));
  return row;
}

/** A thin bar filled to `fraction` (0 to 1). */
export function fuse(fraction: number, order = 0, color = ''): HTMLElement {
  const bar = el('div', 'lz-fuse');
  bar.style.setProperty('--f', Math.min(1, Math.max(0, fraction)).toFixed(3));
  bar.style.setProperty('--i', String(order));
  if (color) bar.style.setProperty('--c', color);
  bar.append(el('i'));
  return bar;
}

// ── Polar drawing ───────────────────────────────────────────────────────────

export interface Polar {
  /** The point at `fraction` of the sweep, on radius `r`. */
  point(fraction: number, r?: number): [x: number, y: number];
  /** The path of the arc between two fractions of the sweep. */
  arc(from: number, to: number, r?: number): string;
  /** Its length, for an arc that draws itself. */
  length(from: number, to: number, r?: number): number;
}

/** A sweep of a circle from angle `a0` to `a1` (degrees, clockwise from three o'clock). */
export function polar(cx: number, cy: number, radius: number, a0: number, a1: number): Polar {
  const angle = (fraction: number): number => ((a0 + (a1 - a0) * fraction) * Math.PI) / 180;
  const point = (fraction: number, r = radius): [number, number] => [cx + r * Math.cos(angle(fraction)), cy + r * Math.sin(angle(fraction))];
  return {
    point,
    arc: (from, to, r = radius) => {
      const [x0, y0] = point(from, r);
      const [x1, y1] = point(to, r);
      const large = Math.abs((to - from) * (a1 - a0)) > 180 ? 1 : 0;
      return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    },
    length: (from, to, r = radius) => Math.abs(angle(to) - angle(from)) * r,
  };
}

/** A stroke that draws itself when its page comes up. */
export function drawn<T extends SVGElement>(node: T, length: number, order = 0): T {
  node.classList.add('lz-draw');
  node.style.setProperty('--len', length.toFixed(1));
  node.style.setProperty('--i', String(order));
  return node;
}

/** A line from radius `r0` to `r1` at one place of a sweep. */
export function spoke(sweep: Polar, fraction: number, r0: number, r1: number, attributes: Record<string, string | number>): SVGLineElement {
  const [x1, y1] = sweep.point(fraction, r0);
  const [x2, y2] = sweep.point(fraction, r1);
  return svg('line', { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1), ...attributes });
}

export function svgText(text: string, x: number, y: number, className: string, anchor = 'middle'): SVGTextElement {
  const node = svg('text', { x: x.toFixed(1), y: y.toFixed(1), 'text-anchor': anchor, class: className });
  node.textContent = text;
  return node;
}

/**
 * A half-round gauge with its figure in the middle and a label under it:
 * 60 by 44 in its own units.
 */
export function miniArc(value: number, label: string, color: string, order = 0): SVGSVGElement {
  const chart = svg('svg', { viewBox: '0 0 60 44', class: 'lz-miniarc' });
  const length = Math.PI * 22;
  const track = 'M8 34A22 22 0 0 1 52 34';
  const fill = svg('path', { d: track, fill: 'none', stroke: color, 'stroke-width': 5, 'stroke-dasharray': `${(length * Math.min(1, Math.max(0, value / 100))).toFixed(1)} 100` });
  fill.style.setProperty('--i', String(order));
  chart.append(
    svg('path', { d: track, fill: 'none', stroke: '#143445', 'stroke-width': 5 }),
    fill,
    svgText(String(Math.round(value)), 30, 33, 'lz-miniarc-n'),
    svgText(label, 30, 43, 'lz-miniarc-l'),
  );
  return chart;
}

// ── Weather signs ───────────────────────────────────────────────────────────

export type Sky = 'clear' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';
export const SKY_WORD: Record<Sky, string> = { clear: 'klar', cloud: 'bewölkt', fog: 'Nebel', rain: 'Regen', snow: 'Schnee', storm: 'Gewitter' };

/** What a WMO weather code looks like from below. */
export function sky(code: number): Sky {
  if (code <= 1) return 'clear';
  if (code <= 3) return 'cloud';
  if (code <= 48) return 'fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'rain';
}

/** A weather sign, drawn in lines: 64 by 64 in its own units. */
export function skySign(kind: Sky): SVGSVGElement {
  const sign = svg('svg', { viewBox: '0 0 64 64', class: 'lz-sky' });
  const stroke = { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;
  if (kind === 'clear') {
    sign.append(svg('circle', { cx: 32, cy: 32, r: 11, ...stroke, stroke: '#ffb648', 'stroke-width': 2.6 }));
    const rays = svg('g', { stroke: '#ffb648', 'stroke-width': 2.4, 'stroke-linecap': 'round' });
    for (let ray = 0; ray < 8; ray += 1) {
      const angle = (ray * Math.PI) / 4;
      rays.append(svg('line', { x1: (32 + 17 * Math.cos(angle)).toFixed(1), y1: (32 + 17 * Math.sin(angle)).toFixed(1), x2: (32 + 23 * Math.cos(angle)).toFixed(1), y2: (32 + 23 * Math.sin(angle)).toFixed(1) }));
    }
    sign.append(rays);
    return sign;
  }
  sign.append(svg('path', { d: 'M14 40a10 10 0 0 1 2-19.8A14 14 0 0 1 43 17a11.5 11.5 0 0 1 5 23z', ...stroke, stroke: '#a9cbd9', 'stroke-width': 2.6 }));
  const below: Array<[x: number, y: number]> = [[20, 50], [32, 55], [44, 50]];
  if (kind === 'snow') {
    for (const [x, y] of below) {
      sign.append(svg('path', { d: `M${x - 4} ${y}h8M${x} ${y - 4}v8M${x - 3} ${y - 3}l6 6M${x + 3} ${y - 3}l-6 6`, ...stroke, stroke: '#dff4ff', 'stroke-width': 2.2 }));
    }
  } else if (kind === 'rain') {
    for (const [x, y] of below) sign.append(svg('path', { d: `M${x} ${y - 3}l-3 8`, ...stroke, stroke: '#62d9ff', 'stroke-width': 2.6 }));
  } else if (kind === 'storm') {
    sign.append(svg('path', { d: 'M34 44l-7 9h8l-5 9', ...stroke, stroke: '#ffb648', 'stroke-width': 2.6 }));
  } else if (kind === 'fog') {
    sign.append(svg('path', { d: 'M14 49h36M20 56h24', ...stroke, stroke: '#a9cbd9', 'stroke-width': 2.4 }));
  }
  return sign;
}

// ── Headlines ───────────────────────────────────────────────────────────────

export interface HeadlineOptions {
  /** The first of a list, in large type. */
  lead?: boolean;
  /** The number that also stands on the map; 0 for none. */
  number?: number;
  /** Colour the bar by the story's level (the crisis columns) or leave it quiet (a newspaper's own order). */
  rated?: boolean;
}

/**
 * One headline: a bar in the colour of its weight, the whole title, and a line with the newsroom and its age.
 * The age is a `time` element with the moment in `data-at`; `refreshAges` keeps it true between two fetches.
 */
export function headlineRow(story: WallHeadline, now: number, options: HeadlineOptions = {}): HTMLElement {
  const row = el('div', 'lz-hl');
  if (options.lead) row.classList.add('lead');
  if (options.rated) row.dataset.sev = story.level >= 4 ? 'k' : story.level === 3 ? 'h' : story.level === 2 ? 'm' : '';
  const meta = el('span');
  if (options.rated && story.level >= 4) meta.append(el('i', '', 'KRITISCH'));
  meta.append(`${newsroom(story.source).toUpperCase()} · ${story.more > 0 ? `+${story.more} ${story.more === 1 ? 'QUELLE' : 'QUELLEN'} · ` : ''}`);
  const age = el('time', '', ago(story.publishedAt, now));
  age.dataset.at = String(story.publishedAt);
  meta.append(age);
  if (options.number) {
    const mark = el('i', 'lz-hl-n');
    mark.append(el('u', '', String(options.number)));
    row.classList.add('num');
    row.append(mark);
  }
  row.append(el('b', '', story.title), meta);
  return row;
}

/** Ages written on the wall grow old between two fetches: write them anew. */
export function refreshAges(scope: Element, now: number): void {
  for (const node of scope.querySelectorAll<HTMLElement>('time[data-at]')) {
    const text = ago(Number(node.dataset.at), now);
    if (node.textContent !== text) node.textContent = text;
  }
}

/**
 * Nothing is cut off: of a list that is too long for its box, entries are left out whole. In their order: one that
 * does not fit any more is left out, a shorter one after it may still fit. Returns how many are shown (`hidden`
 * marks the others). The box needs a height and `overflow: hidden`.
 */
export function fitChildren(box: HTMLElement): number {
  const all = [...box.children] as HTMLElement[];
  for (const child of all) child.hidden = true;
  let shown = 0;
  for (const child of all) {
    child.hidden = false;
    if (shown > 0 && box.scrollHeight > box.clientHeight + 1) child.hidden = true;
    else shown += 1;
  }
  return shown;
}

/** A name with its count and a bar under both. */
export function barRow(name: string, count: string, fraction: number, order = 0): HTMLElement {
  const row = rise(el('div', 'lz-bar2'), order);
  const bar = el('i');
  bar.style.setProperty('--f', Math.min(1, Math.max(0.02, fraction)).toFixed(3));
  row.append(el('b', '', name), el('em', '', count), bar);
  return row;
}
