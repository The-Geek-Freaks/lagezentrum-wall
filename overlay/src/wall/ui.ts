import type { WallHeadline } from '../../shared/wall-frame';
import { ago, el, headline as fitHeadline, LEVEL_LABEL, truncate } from './format';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface Panel {
  root: HTMLElement;
  body: HTMLElement;
  setMeta(text: string): void;
}

/** A framed panel with a header strip; `accent` picks the colour of its marker pill. */
export function panel(title: string, className = '', accent = ''): Panel {
  const root = el('section', `lz-panel ${className}`.trim());
  if (accent) root.dataset.accent = accent;
  const head = el('header', 'lz-panel-head');
  head.append(el('b'), el('span', 'lz-panel-title', title));
  const meta = el('span', 'lz-panel-meta');
  head.append(meta);
  const body = el('div', 'lz-panel-body');
  root.append(head, body);
  return { root, body, setMeta: (text) => { meta.textContent = text; } };
}

/** One headline row. `maxChars` is what fits the row's lines at this width without a cut mid-word. */
// What the line under a headline has room for beside level, other sources and age.
const NEWSROOM_CHARS = 16;

/**
 * The newsroom without what the feed adds to it: "Reuters — Bahrain" is Reuters' feed for a country,
 * "Caribbean Broadcasting Corporation (CBC)" goes by its letters.
 */
export function newsroom(source: string): string {
  const name = source.split(' — ')[0] ?? source;
  const letters = /\(([A-Z]{2,6})\)$/.exec(name);
  if (letters?.[1]) return letters[1];
  // A long name loses words from its end rather than letters: "RFE/RL Central Asia" is RFE/RL.
  const words = name.split(' ');
  while (words.length > 1 && words.join(' ').length > NEWSROOM_CHARS) words.pop();
  return truncate(words.join(' '), NEWSROOM_CHARS);
}

/** `labelFrom`: the level from which the row says its level in words; the coloured bar shows it in any case. */
export function newsItem(headline: WallHeadline, now: number, maxChars: number, labelFrom = 2): HTMLElement {
  const item = el('article', 'lz-news-item');
  item.dataset.level = String(headline.level);
  const text = el('div', 'lz-news-text');
  const meta = el('div', 'lz-news-meta');
  if (headline.level >= labelFrom) meta.append(el('span', 'lz-news-level', LEVEL_LABEL[headline.level]));
  meta.append(el('span', 'lz-news-source', newsroom(headline.source)));
  // The same story from other newsrooms is folded in here instead of filling more rows.
  if (headline.more > 0) meta.append(el('span', 'lz-news-more', `+${headline.more} ${headline.more === 1 ? 'QUELLE' : 'QUELLEN'}`));
  meta.append(el('span', 'lz-news-age', ago(headline.publishedAt, now)));
  text.append(el('div', 'lz-news-title', fitHeadline(headline.title, maxChars)), meta);
  item.append(el('i'), text);
  return item;
}

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}

/** A small line chart without axes; rising series are green, falling ones red. */
export function sparkline(values: number[], width: number, height: number): SVGSVGElement {
  const chart = svg('svg', { class: 'lz-spark', width, height, viewBox: `0 0 ${width} ${height}` });
  if (values.length < 2) return chart;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * (width - 2) + 1;
    const y = height - 2 - ((value - min) / span) * (height - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const rising = (values[values.length - 1] ?? 0) >= (values[0] ?? 0);
  chart.dataset.trend = rising ? 'up' : 'down';
  chart.append(svg('polyline', { points: points.join(' '), fill: 'none', 'stroke-width': 1.4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  return chart;
}

/**
 * Runs `measure` whenever the wall's faces have arrived. A list measured before its face is there counts rows
 * of the stand-in face, which are lower: fresh from the network, the log of refused connections showed 14 rows
 * where 11 fit. `fonts.ready` alone is not enough: it settles when nothing is loading at that moment, and a
 * weight first used later is fetched later; `loadingdone` reports each such arrival.
 */
export function onFonts(measure: () => void): void {
  const fonts = document.fonts;
  if (!fonts) return;
  void fonts.ready.then(measure).catch(() => undefined);
  fonts.addEventListener?.('loadingdone', measure);
}

/**
 * Runs `render` only when `value` differs from the last call.
 * The frame arrives every minute and is usually unchanged; rebuilding the same
 * rows would restart their animations and cost the television a layout pass.
 */
/** Sets a figure and lets it light up briefly when it has changed (not when it is filled for the first time). */
export function setFigure(node: HTMLElement, text: string): void {
  const before = node.textContent ?? '';
  if (before === text) return;
  node.textContent = text;
  if (before === '' || before === '—') return;
  node.classList.remove('lz-changed');
  void node.offsetWidth;
  node.classList.add('lz-changed');
}

/** Lets every `.lz-unroll` below `scope` unroll from the left, as a course does when its page comes up. */
export function unroll(scope: Element): void {
  const parts = scope.querySelectorAll('.lz-unroll');
  for (const part of parts) part.classList.add('rolled');
  // Two frames later the cover is taken away with the transition from the style sheet.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const part of parts) part.classList.remove('rolled');
  }));
}

export function onChange<T>(render: (value: T) => void): (value: T) => void {
  let last = '';
  return (value) => {
    const signature = JSON.stringify(value);
    if (signature === last) return;
    last = signature;
    render(value);
  };
}
