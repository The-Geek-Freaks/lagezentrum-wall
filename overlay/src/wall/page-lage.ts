/**
 * The main page of the second screen: what the German newsrooms lead with, the
 * countries the world's headlines name most, the markets this household
 * follows, the state the house stands in, and IT security.
 *
 * The instrument is the ring of countries: one arc per country, as long as the
 * serious headlines of the last two days name it, the name and the count at
 * the arc's beginning.
 */

import type { WallHeadline, WallOpsData, WallQuote, WallRisk } from '../../shared/wall-frame';
import type { Page } from './deck';
import { countryName, el, formatChange, formatPrice } from './format';
import { drawn, field, fitChildren, headlineRow, rise, svgText } from './parts';
import { onChange, onFonts, sparkline, svg } from './ui';

const RINGS = 7;
const RING_STEP = 11.5;
const CX = 116;
const CY = 108;
// Three quarters of a circle, from twelve o'clock round to nine.
const SWEEP = 0.75;

/** The colour of an arc by how loud its country is against the loudest. */
function ringColor(share: number): string {
  return share >= 0.9 ? '#ff4b5c' : share >= 0.5 ? '#ff8438' : share >= 0.2 ? '#ffb648' : '#7fa9bb';
}

function rings(risk: WallRisk[]): { chart: SVGSVGElement; total: number; byNews: boolean } {
  const chart = svg('svg', { viewBox: '0 0 232 216' });
  const named = risk.filter((entry) => entry.news > 0).sort((a, b) => b.news - a.news).slice(0, RINGS);
  // Without the dashboard's paid sources the index gives most countries the same figure; then what differs is the news.
  const byNews = named.length >= 3;
  const list = byNews ? named : risk.slice(0, RINGS);
  const value = (entry: WallRisk): number => (byNews ? entry.news : entry.score);
  const most = Math.max(1, ...list.map(value));
  list.forEach((entry, index) => {
    const r = 100 - index * RING_STEP;
    const around = 2 * Math.PI * r;
    const share = value(entry) / (byNews ? most : 100);
    const color = ringColor(byNews ? value(entry) / most : entry.score >= 70 ? 1 : entry.score >= 55 ? 0.6 : 0.3);
    chart.append(
      svg('circle', { cx: CX, cy: CY, r, fill: 'none', stroke: '#143445', 'stroke-width': 7, 'stroke-dasharray': `${(around * SWEEP).toFixed(1)} ${around.toFixed(1)}`, transform: `rotate(-90 ${CX} ${CY})`, opacity: 0.7 }),
      drawn(svg('circle', { cx: CX, cy: CY, r, fill: 'none', stroke: color, 'stroke-width': 7, transform: `rotate(-90 ${CX} ${CY})` }), around * SWEEP * Math.max(0.02, share), index + 2),
    );
    const label = svgText(`${countryName(entry.iso2).toUpperCase()} `, CX - 6, CY - r + 3.5, 'lz-rad-name', 'end');
    const count = svg('tspan', { fill: color });
    count.textContent = String(value(entry));
    label.append(count);
    chart.append(label);
  });
  return { chart, total: byNews ? list.reduce((sum, entry) => sum + entry.news, 0) : list[0]?.score ?? 0, byNews };
}

function quoteRow(quote: WallQuote): HTMLElement {
  const row = el('div', 'lz-qrow');
  const change = el('u', '', formatChange(quote.change));
  if (quote.change < 0) change.classList.add('dn');
  row.append(el('b', '', quote.label), sparkline(quote.spark, 60, 16), el('em', '', formatPrice(quote.price)), change);
  return row;
}

export type LagePage = Page & { update(data: WallOpsData): void };

export function lagePage(seconds: number): LagePage {
  const element = el('div', 'lz-lage');
  const news = field('NACHRICHTEN', '', 'lz-lage-news');
  news.note('TAGESSCHAU · SPIEGEL');
  const newsList = el('div', 'lz-hls');
  news.body.append(newsList);

  const lands = field('LÄNDER IM BLICK', 'red');
  const radial = el('div', 'lz-rad');
  lands.body.append(radial);
  const markets = field('MÄRKTE', 'green', 'lz-lage-markets');
  const marketList = el('div', 'lz-quotes');
  markets.body.append(marketList);
  const middle = el('div', 'lz-lage-mid');
  middle.append(rise(lands.root, 2), rise(markets.root, 4));

  const regional = field('REGION', 'amber');
  regional.note('REGIONAL');
  const regionalList = el('div', 'lz-hls');
  regional.body.append(regionalList);
  const security = field('IT-SICHERHEIT', 'violet');
  security.note('HEISE');
  const securityList = el('div', 'lz-hls');
  security.body.append(securityList);
  const right = el('div', 'lz-lage-right');
  right.append(rise(regional.root, 3), rise(security.root, 5));
  element.append(rise(news.root, 0), middle, right);

  const lists = [newsList, regionalList, securityList];
  const fit = (): void => {
    for (const list of lists) fitChildren(list);
  };
  // Measured before the fonts are there, the rows come out taller than they are.
  onFonts(fit);

  const fill = (list: HTMLElement, stories: WallHeadline[], lead: boolean): void => {
    const now = Date.now();
    list.replaceChildren(...(stories.length > 0
      ? stories.map((story, index) => headlineRow(story, now, { lead: lead && index === 0 }))
      : [el('div', 'lz-none', 'MELDUNGEN WERDEN GELADEN')]));
    fitChildren(list);
  };
  const updateNews = onChange<WallHeadline[]>((stories) => fill(newsList, stories, true));
  const updateRegional = onChange<WallHeadline[]>((stories) => fill(regionalList, stories, false));
  const updateSecurity = onChange<WallHeadline[]>((stories) => fill(securityList, stories, false));
  const updateRisk = onChange<WallRisk[]>((risk) => {
    const { chart, total, byNews } = rings(risk);
    lands.note(byNews ? '48 H' : 'INDEX 0–100');
    const centre = el('div', 'lz-rad-c');
    centre.append(el('b', '', String(total)), el('span', '', byNews ? 'NENNUNGEN' : 'HÖCHSTER'));
    radial.replaceChildren(chart, centre);
  });
  const updateMarkets = onChange<WallQuote[]>((quotes) => marketList.replaceChildren(...quotes.map(quoteRow)));

  return {
    element,
    seconds,
    title: 'LAGE',
    subtitle: () => 'NACHRICHTEN · LÄNDER · REGION · IT',
    isEmpty: () => false,
    shown: fit,
    update: (data) => {
      updateNews(data.headlines);
      updateRegional(data.regional);
      updateSecurity(data.security);
      updateRisk(data.risk);
      updateMarkets(data.quotes);
    },
  };
}
