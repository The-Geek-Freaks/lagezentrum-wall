/**
 * Where the power goes. The instrument is the flow: the grid on the left
 * (drawing in cyan, feeding in in green, with its three clamps), the house in
 * the middle, the storage units on the right with their charge, the sun on
 * their panels and what they give to the house. A band is as wide as the
 * power it carries; a path at rest is a dashed line.
 *
 * The grid figure is the electricity meter's own, every ten seconds (the one
 * Home Assistant computes from the wrongly clamped Shelly stands in when the
 * meter is silent, and gives the three clamps); what the storage units give
 * to the house is Home Assistant's sum over all five. The course below and
 * the day's work come from the meter's count.
 */

import type { WallEnergy, WallFlow, WallStatus } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { clip, el, formatNumber } from './format';
import { drawn, fact, field, rise, svgText } from './parts';
import { CALM_GRID_MS, HOUR_MS, berlinDay, berlinHour, clockTime, dateOf, dayTime, type StatusPage } from './times';
import { onChange, svg } from './ui';

// The house, in the units of the flow's drawing (802 by 322).
const HX = 384;
const HY = 162;
const HR = 82;
// A figure older than this is not the present any more.
const STALE_MS = 6 * 60_000;
// Up to this age a figure that has stopped coming in still stands, set back.
const HELD_MS = 20 * 60_000;
// The full output the first storage unit may give; below it, the trimming holds it back.
const FULL_LIMIT_W = 800;

function watt(value: number): string {
  return formatNumber(Math.abs(Math.round(value)), 0);
}

// Below this many watts a path counts as at rest.
const AT_REST_W = 5;

/** A band between two points: as wide as its power; at rest a thin dashed line. */
function band(x0: number, y0: number, x1: number, y1: number, power: number, color: string, order: number): SVGElement[] {
  const mid = (x0 + x1) / 2;
  const d = `M${x0} ${y0}C${mid} ${y0} ${mid} ${y1} ${x1} ${y1}`;
  if (Math.abs(power) < AT_REST_W) return [svg('path', { d, fill: 'none', stroke: '#3d6276', 'stroke-width': 1.5, 'stroke-dasharray': '3 6' })];
  const width = Math.min(34, 4 + (Math.abs(power) / 1000) * 15);
  return [
    svg('path', { d, fill: 'none', stroke: color, 'stroke-width': width.toFixed(1), opacity: 0.22 }),
    drawn(svg('path', { d, fill: 'none', stroke: color, 'stroke-width': Math.max(2, width / 5).toFixed(1) }), 420, order),
  ];
}

const LIGHT_HOPS = 12;
const LIGHT_MS = 2400;

/**
 * Two points of light that run along a band that carries power, in hops of a fifth of a second. They are
 * moved by transform alone, so the television composites them; as moving dashes on the band itself they
 * made it draw the whole flow again five times a second (62 % of a core against 16 % for a page at rest).
 */
function lights(host: HTMLElement, x0: number, y0: number, x1: number, y1: number, reverse: boolean): void {
  if (document.documentElement.dataset.fx === 'off') return;
  const mid = (x0 + x1) / 2;
  const along = (t: number): [number, number] => {
    const u = 1 - t;
    return [u ** 3 * x0 + 3 * u * u * t * mid + 3 * u * t * t * mid + t ** 3 * x1, u ** 3 * y0 + 3 * u * u * t * y0 + 3 * u * t * t * y1 + t ** 3 * y1];
  };
  const frames: Keyframe[] = [];
  for (let hop = 0; hop <= LIGHT_HOPS; hop += 1) {
    const [x, y] = along(reverse ? 1 - hop / LIGHT_HOPS : hop / LIGHT_HOPS);
    frames.push({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`, offset: hop / LIGHT_HOPS, easing: 'step-end' });
  }
  for (const lead of [0, LIGHT_MS / 2]) {
    const dot = el('i', 'lz-fl-light');
    host.append(dot);
    dot.animate(frames, { duration: LIGHT_MS, iterations: Infinity, delay: -lead });
  }
}

function socRing(soc: number): SVGSVGElement {
  const around = 2 * Math.PI * 24;
  const chart = svg('svg', { viewBox: '0 0 60 60' });
  chart.append(
    svg('circle', { cx: 30, cy: 30, r: 24, fill: 'none', stroke: '#143445', 'stroke-width': 6 }),
    // Nearly empty is worth a look; otherwise a store is violet like everything stored.
    svg('circle', { cx: 30, cy: 30, r: 24, fill: 'none', stroke: soc <= 12 ? '#ffb648' : '#b79bff', 'stroke-width': 6, 'stroke-dasharray': `${((around * Math.min(100, Math.max(0, soc))) / 100).toFixed(1)} 200`, transform: 'rotate(-90 30 30)' }),
    svgText(String(Math.round(soc)), 30, 35, 'lz-fl-soc'),
  );
  return chart;
}

/** In place of the ring, for a unit that only its metering plug speaks for: a socket. */
function plugMark(): SVGSVGElement {
  const chart = svg('svg', { viewBox: '0 0 60 60' });
  chart.append(
    svg('circle', { cx: 30, cy: 30, r: 24, fill: 'none', stroke: '#3d6276', 'stroke-width': 3, 'stroke-dasharray': '3 5' }),
    svg('circle', { cx: 22, cy: 30, r: 3.5, fill: '#6f95a8' }),
    svg('circle', { cx: 38, cy: 30, r: 3.5, fill: '#6f95a8' }),
  );
  return chart;
}

/** What a storage unit is doing, in two words. */
function feederNote(feeder: WallFlow['feeders'][number]): string {
  if (feeder.mode === 'gone') return 'nicht erreichbar';
  if (feeder.mode === 'standby') return 'Standby';
  if (feeder.chargeW >= 5) return `lädt ${watt(feeder.chargeW)} W`;
  if (feeder.dischargeW >= 5) return `entlädt ${watt(feeder.dischargeW)} W`;
  if (feeder.mode === 'plug') return 'nur Steckdose gemessen';
  return feeder.mode === 'full_bypass' ? 'Durchleitung' : 'ruht';
}

// ── The course of the day ───────────────────────────────────────────────────

const PLOT_W = 400;
const PLOT_H = 204;
const PLOT_LEFT = 30;
const PLOT_RIGHT = PLOT_W - 8;
const PLOT_TOP = 8;
const PLOT_BOTTOM = PLOT_H - 22;

function kilowatts(watts: number): string {
  return `${formatNumber(watts / 1000, 1)} kW`;
}

interface Course { chart: SVGSVGElement | null; base: number | null; mean: number | null }

function course(energy: WallEnergy | null): Course {
  const series = energy?.series ?? [];
  const known = series.filter((value) => value >= 0);
  // The floor: the mean of the four lowest quarter hours, so one odd reading does not set it.
  const lowest = [...known].sort((a, b) => a - b).slice(0, 4);
  const base = lowest.length === 4 ? lowest.reduce((sum, value) => sum + value, 0) / 4 : null;
  const mean = known.length > 0 ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
  if (!energy || known.length < 2) return { chart: null, base, mean };

  const top = Math.max(1000, Math.ceil(Math.max(...known) / 1000) * 1000);
  const x = (index: number): number => PLOT_LEFT + (index * (PLOT_RIGHT - PLOT_LEFT)) / (series.length - 1);
  const y = (value: number): number => PLOT_TOP + (PLOT_BOTTOM - PLOT_TOP) * (1 - Math.min(value, top) / top);
  const chart = svg('svg', { viewBox: `0 0 ${PLOT_W} ${PLOT_H}`, class: 'lz-fl-chart' });
  const defs = svg('defs', {});
  const fill = svg('linearGradient', { id: 'lz-fl-fill', x1: 0, x2: 0, y1: 0, y2: 1 });
  fill.append(svg('stop', { offset: 0, 'stop-color': '#62d9ff', 'stop-opacity': 0.45 }), svg('stop', { offset: 1, 'stop-color': '#62d9ff', 'stop-opacity': 0.02 }));
  defs.append(fill);
  chart.append(defs);
  const step = top / 1000 <= 6 ? 1000 : 2000;
  for (let level = 0; level <= top; level += step) {
    chart.append(
      svg('line', { x1: PLOT_LEFT, x2: PLOT_RIGHT, y1: y(level).toFixed(1), y2: y(level).toFixed(1), stroke: '#143445' }),
      svgText(String(level / 1000), PLOT_LEFT - 6, y(level) + 4, 'lz-fl-axis', 'end'),
    );
  }
  if (base !== null) {
    chart.append(
      svg('line', { x1: PLOT_LEFT, x2: PLOT_RIGHT, y1: y(base).toFixed(1), y2: y(base).toFixed(1), stroke: '#2f7a9c', 'stroke-dasharray': '4 4' }),
      svgText(`GRUNDLAST ${kilowatts(base)}`, PLOT_RIGHT - 2, y(base) + 13, 'lz-fl-base', 'end'),
    );
  }
  // One stretch of line per run of known values; a gap stays a gap.
  let run: Array<[number, number]> = [];
  const flush = (): void => {
    const first = run[0];
    const last = run[run.length - 1];
    if (first && last && run.length >= 2) {
      const points = run.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
      chart.append(
        svg('polygon', { points: `${first[0].toFixed(1)},${PLOT_BOTTOM} ${points} ${last[0].toFixed(1)},${PLOT_BOTTOM}`, fill: 'url(#lz-fl-fill)' }),
        drawn(svg('polyline', { points, fill: 'none', stroke: '#62d9ff', 'stroke-width': 2 }), 1300, 6),
      );
    }
    run = [];
  };
  series.forEach((value, index) => {
    if (value < 0) flush();
    else run.push([x(index), y(value)]);
  });
  flush();

  // Marks at midnight, 6, 12 and 18 o'clock.
  const stepMs = energy.stepMinutes * 60_000;
  const start = energy.seriesEnd - series.length * stepMs;
  series.forEach((_, index) => {
    const time = start + index * stepMs;
    if (time % HOUR_MS !== 0) return;
    const local = Number(berlinHour.format(new Date(time)).replace(/\D/g, ''));
    if (local % 6 !== 0 || index < 1 || index > series.length - 4) return;
    chart.append(svgText(local === 0 ? `${berlinDay.format(new Date(time)).replace('.', '').toUpperCase()} 00` : String(local).padStart(2, '0'), x(index), PLOT_H - 6, 'lz-fl-axis'));
  });

  const highest = series.indexOf(Math.max(...known));
  const peak = series[highest] ?? 0;
  const left = x(highest) > PLOT_W * 0.6;
  chart.append(
    svg('circle', { cx: x(highest).toFixed(1), cy: y(peak).toFixed(1), r: 3.5, fill: '#fff' }),
    svgText(`SPITZE ${kilowatts(peak)} · ${dateOf(start + highest * stepMs) === dateOf(Date.now()) ? clockTime(start + highest * stepMs) : dayTime(start + highest * stepMs)}`, x(highest) + (left ? -8 : 8), y(peak) + 2 < PLOT_TOP + 10 ? PLOT_TOP + 10 : y(peak) + 2, 'lz-fl-peak', left ? 'end' : 'start'),
  );
  return { chart, base, mean };
}

// ── The page ────────────────────────────────────────────────────────────────

interface State { energy: WallEnergy | null; flow: WallFlow | null; slot: number }

// Where the cards of the five storage units stand, from the top, and how tall one is.
const CARD_TOP = [0, 65, 131, 196, 262];
const CARD_H = 60;
// How far apart their bands arrive at the house.
const ARRIVE_GAP = 17;

export function energyPage(seconds: number): StatusPage {
  const element = el('div', 'lz-en');
  let filled = false;
  let attention = false;
  // The bands that carry power, as their lights need them; and whether the page is up, for only then do they run.
  let carrying: Array<[x0: number, y0: number, x1: number, y1: number, reverse: boolean]> = [];
  let flowBox: HTMLElement | null = null;
  let up = false;
  const stopLights = (): void => {
    for (const dot of flowBox?.querySelectorAll('.lz-fl-light') ?? []) {
      for (const running of dot.getAnimations()) running.cancel();
      dot.remove();
    }
  };
  const startLights = (): void => {
    stopLights();
    if (!up || !flowBox) return;
    for (const [x0, y0, x1, y1, reverse] of carrying) lights(flowBox, x0, y0, x1, y1, reverse);
    alignToBeat(element, CALM_GRID_MS);
  };

  const render = onChange<State>(({ energy, flow }) => {
    const now = Date.now();
    filled = energy !== null || flow !== null;
    attention = false;
    const fresh = flow !== null && flow.gridAt > 0 && now - flow.gridAt < STALE_MS;
    // Older than its pace but not yet old: the figure stays, set back, with the time it was read.
    const recent = flow !== null && flow.gridAt > 0 && now - flow.gridAt < HELD_MS;
    const grid = flow && recent ? flow.gridW : null;
    const feedIn = grid !== null && grid < 0;
    const feeders = flow?.feeders ?? [];
    const cards = feeders.slice(0, CARD_TOP.length);
    // The sun is known where a unit reports itself; a unit behind a plug says nothing about its panels.
    const seeing = feeders.filter((feeder) => feeder.soc >= 0 && feeder.mode !== 'gone' && feeder.mode !== 'standby');
    const sun = seeing.reduce((sum, feeder) => sum + feeder.sunW, 0);
    // What the units give: Home Assistant's own sum; without it, the sum of what the cards show.
    const given = flow && (flow.givenW ?? -1) >= 0 ? (flow.givenW ?? 0) : feeders.reduce((sum, feeder) => sum + feeder.outW, 0);

    // ── The flow.
    const box = rise(el('div', 'lz-fl'), 0);
    const chart = svg('svg', { viewBox: '0 0 802 322' });
    chart.append(...band(206, 118, HX - HR, HY - 8, grid ?? 0, feedIn ? '#45e594' : '#62d9ff', 2));
    // Drawn from the grid, the light runs to the house; fed in, away from it.
    carrying = [];
    flowBox = box;
    if (grid !== null && Math.abs(grid) >= AT_REST_W) carrying.push([206, 118, HX - HR, HY - 8, feedIn]);
    cards.forEach((feeder, index) => {
      const top = (CARD_TOP[index] ?? 0) + CARD_H / 2;
      const at = HY + (index - (cards.length - 1) / 2) * ARRIVE_GAP;
      chart.append(...band(586, top, HX + HR - 2, at, feeder.outW, '#ffb648', 3 + index));
      if (feeder.outW >= AT_REST_W) carrying.push([586, top, HX + HR - 2, at, false]);
    });
    chart.append(
      svg('circle', { cx: HX, cy: HY, r: HR + 14, fill: 'none', stroke: '#1f5670', 'stroke-dasharray': '2 6' }),
      svg('circle', { cx: HX, cy: HY, r: HR, fill: '#06131b', stroke: '#62d9ff', 'stroke-width': 2 }),
    );
    box.append(chart);

    const gridBox = rise(el('div', 'lz-fl-grid'), 1);
    if (feedIn) gridBox.classList.add('in');
    const gridLab = el('div', 'lz-lab');
    if (feedIn) gridLab.dataset.tone = 'green';
    gridLab.append(el('span', '', 'NETZ'), el('em', '', grid === null ? 'KEIN MESSWERT' : feedIn ? 'EINSPEISUNG' : 'BEZUG'));
    const gridNumber = el('b', '', grid === null ? '—' : watt(grid));
    gridNumber.append(el('i', '', 'W'));
    const phases = el('div', 'lz-fl-ph');
    if (grid !== null) {
      phases.append(...(flow?.phases ?? []).map((power, index) => {
        const row = el('div');
        const bar = el('i');
        bar.style.setProperty('--f', Math.min(1, Math.abs(power) / 1500).toFixed(3));
        if (power < 0) bar.style.setProperty('--c', 'var(--green)');
        row.append(el('span', '', 'ABC'.charAt(index)), bar, el('b', '', `${power < 0 ? '−' : ''}${watt(power)}`));
        return row;
      }));
    }
    if (recent && !fresh) gridBox.classList.add('stale');
    gridBox.append(gridLab, gridNumber, phases, el('span', '', flow && recent && !fresh ? `STAND ${clockTime(flow.gridAt)}` : flow && !fresh ? 'MESSWERT ZU ALT' : flow?.gridSource === 'meter' ? 'AUS DEM ZÄHLER · ALLE 10 S' : 'KORRIGIERT GERECHNET · JE MINUTE'));

    // What the house uses: what comes from the grid plus what the storage units give.
    const house = el('div', 'lz-fl-house');
    house.append(el('span', '', 'HAUS'), el('b', '', grid === null ? '—' : watt(Math.max(0, grid + given))), el('em', '', 'WATT VERBRAUCH'));

    const sunBox = rise(el('div', 'lz-fl-sun'), 2);
    const sunLab = el('div', 'lz-lab');
    sunLab.dataset.tone = 'amber';
    sunLab.append(el('span', '', 'SONNE'), el('em', '', seeing.length === 1 ? '1 GERÄT MELDET' : `${seeing.length} GERÄTE MELDEN`));
    const sunNumber = el('b', '', seeing.length > 0 ? watt(sun) : '—');
    sunNumber.append(el('i', '', 'W'));
    sunBox.append(sunLab, sunNumber);
    box.append(gridBox, house, sunBox);

    cards.forEach((feeder, index) => {
      const card = rise(el('div', 'lz-fl-card'), index + 3);
      card.style.top = `${CARD_TOP[index] ?? 0}px`;
      const quiet = feeder.mode === 'gone' || feeder.mode === 'standby';
      if (quiet) card.classList.add('dim');
      const text = el('div');
      const state = el('span');
      if (feeder.soc >= 0 && !quiet) state.append(el('i', 'lz-fl-sunmark'), `${watt(feeder.sunW)} W · `);
      state.append(feederNote(feeder));
      const out = el('em', '', 'ABGABE ');
      const figure = el('u', '', quiet ? '—' : `${watt(feeder.outW)} W`);
      if (feeder.outW >= AT_REST_W) figure.classList.add('on');
      out.append(figure);
      text.append(el('b', '', feeder.name), state, out);
      card.append(feeder.soc >= 0 ? socRing(feeder.soc) : plugMark(), text);
      box.append(card);
    });

    // ── Below: the day's course from the meter, the work, the control.
    const low = el('div', 'lz-fl-low');
    const drawnCourse = course(energy);
    const courseField = field('NETZBEZUG');
    courseField.note('24 STUNDEN · kW');
    courseField.body.append(drawnCourse.chart ?? el('div', 'lz-none', 'VERLAUF WIRD GESAMMELT'));

    const work = field('ARBEIT', 'amber', 'fill');
    if (energy && energy.todayKwh >= 0) work.body.append(fact('BEZUG HEUTE', `${formatNumber(energy.todayKwh, 1)} kWh`));
    if (energy && energy.meterKwh >= 0) work.body.append(fact('ZÄHLERSTAND BEZUG', `${formatNumber(energy.meterKwh, 1)} kWh`));
    if (flow && flow.feedInKwh >= 0) work.body.append(fact('ZÄHLERSTAND EINSPEISUNG', `${formatNumber(flow.feedInKwh, 1)} kWh`));
    if (drawnCourse.mean !== null) work.body.append(fact('MITTEL 24 STUNDEN', kilowatts(drawnCourse.mean)));
    if (work.body.childElementCount === 0) work.body.append(el('div', 'lz-none', 'KEINE ANGABE'));

    const control = field('REGELUNG', 'green', 'fill');
    if (flow) {
      const throttled = flow.limitW >= 0 && flow.limitW < FULL_LIMIT_W;
      control.tone(throttled ? 'amber' : 'green');
      if (flow.limitW >= 0) control.body.append(fact('ABGABEGRENZE SPEICHER', `${formatNumber(flow.limitW, 0)} W · ${throttled ? 'gedrosselt' : 'frei'}`, throttled ? 'warn' : 'ok'));
      control.body.append(fact('NACHFÜHRUNG', flow.trimming ? 'an' : 'aus', flow.trimming ? 'ok' : 'warn'));
      // Which solar and metering devices Home Assistant has not reached for a while, by name; a report from before that list knows only the storage units.
      const gone = flow.offline ?? [];
      if (gone.length > 0) attention = true;
      // The sum of what the cards show, so the eye can add it up; the house figure takes Home Assistant's own sum.
      control.body.append(fact('ABGABE INS HAUS', `${watt(feeders.reduce((sum, feeder) => sum + feeder.outW, 0))} W`));
      // What the one unit that says so still holds, and how warm it is.
      const stock = feeders.find((feeder) => feeder.kwh !== undefined && feeder.mode !== 'standby');
      if (stock?.kwh !== undefined) {
        control.body.append(fact(`VORRAT ${stock.name}`, `${formatNumber(stock.kwh, 1)} kWh${stock.tempC !== undefined ? ` · ${Math.round(stock.tempC)} °C` : ''}`));
      }
      control.body.append(fact('SOLARGERÄTE', gone.length > 0 ? `${clip(gone.join(', '), 34)} stumm` : 'alle erreichbar', gone.length > 0 ? 'warn' : 'ok'));
    }
    if (control.body.childElementCount === 0) control.body.append(el('div', 'lz-none', 'KEINE ANGABE'));
    low.append(rise(courseField.root, 8), rise(work.root, 9), rise(control.root, 10));

    element.replaceChildren(box, low);
    startLights();
    alignToBeat(element, CALM_GRID_MS);
  });

  return {
    element,
    seconds,
    dwell: () => (attention ? seconds * 1.4 : seconds),
    title: 'ENERGIE',
    subtitle: () => 'NETZ · HAUS · SPEICHER · SOLAR',
    isEmpty: () => !filled,
    shown: () => {
      up = true;
      startLights();
    },
    hidden: () => {
      up = false;
      stopLights();
    },
    // The grid figure is a minute old at most; every five minutes the page checks that it still is.
    update: (status: WallStatus) => render({ energy: status.energy, flow: status.flow ?? null, slot: Math.floor(Date.now() / 300_000) }),
  };
}
