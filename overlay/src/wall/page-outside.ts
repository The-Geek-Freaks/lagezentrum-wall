/**
 * What is outside right now. The instrument is a radar scope of the 100 km
 * around the town: the rain radar as a picture under it, the aircraft in the
 * air as marks with their course, a beam that goes round. Beside it the
 * aircraft by distance, the next two hours of rain over the town, and the sky.
 *
 * Aircraft and radar come from /api/wall/outside, which the page asks when it
 * comes up: nothing is fetched for a page nobody sees. Whether what falls is
 * rain or snow the radar cannot tell; the forecast of the hour can.
 */

import type { WallOutside, WallStatus, WallWeather } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { el, formatNumber } from './format';
import { fact, field, rise, svgText } from './parts';
import { CALM_GRID_MS, HOUR_MS, clockTime, moonPhase, type StatusPage } from './times';
import { svg } from './ui';

const C = 250;
const R = 226;
const RANGE_KM = 100;
// The page is up for half a minute; what it shows should not be older than this when it comes up.
const FRESH_MS = 45_000;
const LIST_ROWS = 8;
// From this many mm per hour on it counts as falling.
const WET = 0.1;

function km(distance: number): number {
  return (distance / RANGE_KM) * R;
}

/** "FL340" above the transition altitude, metres below it. */
// The room a label takes beside its mark: the call sign above, the flight level below.
const LABEL_W = 62;

function height(feet: number): string {
  return feet >= 5000 ? `FL${Math.round(feet / 100)}` : `${formatNumber(Math.round((feet * 0.3048) / 10) * 10, 0)} m`;
}

/** The scope without what moves on it: rings, cross, compass. */
function scope(): SVGSVGElement {
  const chart = svg('svg', { viewBox: '0 0 500 500' });
  chart.append(svg('circle', { cx: C, cy: C, r: R, fill: 'none', stroke: '#2f7a9c', 'stroke-width': 1.5 }));
  for (const distance of [25, 50, 75]) {
    const ring = svg('circle', { cx: C, cy: C, r: km(distance).toFixed(1), fill: 'none', stroke: '#1f5670', 'stroke-width': 1 });
    if (distance !== 50) ring.setAttribute('stroke-dasharray', '2 5');
    chart.append(ring, svgText(`${distance} km`, C + 4, C - km(distance) - 3, 'lz-dr-ring', 'start'));
  }
  chart.append(
    svg('line', { x1: C - R, y1: C, x2: C + R, y2: C, stroke: '#1f5670' }),
    svg('line', { x1: C, y1: C - R, x2: C, y2: C + R, stroke: '#1f5670' }),
  );
  for (let angle = 0; angle < 360; angle += 10) {
    const turn = (angle * Math.PI) / 180;
    const major = angle % 90 === 0;
    const inner = R - (major ? 12 : 6);
    chart.append(svg('line', {
      x1: (C + inner * Math.sin(turn)).toFixed(1), y1: (C - inner * Math.cos(turn)).toFixed(1),
      x2: (C + R * Math.sin(turn)).toFixed(1), y2: (C - R * Math.cos(turn)).toFixed(1),
      stroke: major ? '#7fa9bb' : '#3d6276',
    }));
  }
  for (const [name, angle] of [['N', 0], ['O', 90], ['S', 180], ['W', 270]] as const) {
    const turn = (angle * Math.PI) / 180;
    chart.append(svgText(name, C + (R + 13) * Math.sin(turn), C - (R + 13) * Math.cos(turn) + 5, 'lz-dr-compass'));
  }
  return chart;
}

/** The radar picture on a small canvas that the style sheet stretches over the scope: one drawing, however many cells. */
function paint(canvas: HTMLCanvasElement, radar: WallOutside['radar'], snow: boolean): void {
  const size = radar?.size ?? 0;
  canvas.width = Math.max(1, size);
  canvas.height = Math.max(1, size);
  const context = canvas.getContext('2d');
  if (!context || !radar || size === 0) return;
  const picture = context.createImageData(size, size);
  const [red, green, blue] = snow ? [223, 244, 255] : [77, 163, 255];
  for (let index = 0; index < size * size; index += 1) {
    const level = Number(radar.cells.charAt(index)) || 0;
    picture.data[index * 4] = red;
    picture.data[index * 4 + 1] = green;
    picture.data[index * 4 + 2] = blue;
    // A trace is faint, a cloudburst nearly solid.
    picture.data[index * 4 + 3] = level === 0 ? 0 : Math.min(235, 40 + level * 24);
  }
  context.putImageData(picture, 0, 0);
}

/** What the next two hours bring, in a few words. */
function outlook(nowcast: number[], snow: boolean): string {
  const what = snow ? 'SCHNEE' : 'REGEN';
  if (nowcast.length === 0) return '';
  const wetNow = (nowcast[0] ?? 0) >= WET;
  const change = nowcast.findIndex((value) => (value >= WET) !== wetNow);
  if (change < 0) return wetNow ? `${what} HÄLT AN` : 'BLEIBT TROCKEN';
  const minutes = change * 5;
  return wetNow ? `${what} ENDET IN ${minutes} MIN` : `${what} IN ${minutes} MIN`;
}

export function outsidePage(seconds: number): StatusPage {
  const element = el('div', 'lz-dr');
  let weather: WallWeather | null = null;
  let data: WallOutside | null = null;
  let fetchedAt = 0;
  let busy = false;
  let drawn = '';

  // The scope and its canvas are built once; what changes is drawn into them.
  const scopeField = field('LUFTRAUM UND NIEDERSCHLAG', '', 'lz-dr-scope');
  const box = el('div', 'lz-dr-box');
  const canvas = el('canvas', 'lz-dr-rain');
  const marks = svg('svg', { viewBox: '0 0 500 500', class: 'lz-dr-marks' });
  box.append(canvas, scope(), marks, el('i', 'lz-dr-beam'));
  const sources = el('div', 'lz-dr-sources');
  scopeField.body.append(box, sources);
  const side = el('div', 'lz-dr-side');
  const above = field('ÜBER UNS', 'amber');
  const rain = field('NIEDERSCHLAG');
  rain.note('NÄCHSTE 2 STUNDEN');
  const sky = field('HIMMEL', 'violet');
  side.append(rise(above.root, 3), rise(rain.root, 5), rise(sky.root, 7));
  element.append(rise(scopeField.root, 0), side);

  const render = (): void => {
    const now = Date.now();
    const hour = weather?.hourly.find((entry) => entry.at <= now && entry.at > now - HOUR_MS);
    const snow = hour?.snow === true;
    const signature = JSON.stringify([data?.planesAt, data?.radar?.at, data?.nowcast, snow, weather?.sunrise, weather?.sunset, Math.floor(now / 600_000)]);
    if (signature === drawn) return;
    drawn = signature;
    const planes = data?.planes ?? [];
    scopeField.note(`${RANGE_KM} km UM ${(weather?.place ?? 'DEN ORT').toUpperCase()}`);

    paint(canvas, data?.radar ?? null, snow);
    const parts: SVGElement[] = [];
    // What a label must keep clear of, as boxes [left, top, right, bottom]: the names of the rings, the circle of
    // the place itself, every aircraft's mark and the line of its course, and the labels that stand already.
    // A label that finds no free side is left out; its mark stays. Nearest first.
    type Box = [left: number, top: number, right: number, bottom: number];
    const meets = (a: Box, b: Box): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    const taken: Box[] = [25, 50, 75].map((distance): Box => [C + 2, C - km(distance) - 16, C + 44, C - km(distance) + 2]);
    taken.push([C - 14, C - 14, C + 14, C + 14]);
    const spots = planes.map((plane) => {
      const turn = (plane.bearing * Math.PI) / 180;
      const x = C + km(plane.km) * Math.sin(turn);
      const y = C - km(plane.km) * Math.cos(turn);
      const course = (plane.track * Math.PI) / 180;
      const [tipX, tipY] = [x + 26 * Math.sin(course), y - 26 * Math.cos(course)];
      const own: Box = [Math.min(x, tipX) - 6, Math.min(y, tipY) - 6, Math.max(x, tipX) + 6, Math.max(y, tipY) + 6];
      return { plane, x, y, tipX, tipY, own };
    });
    spots.forEach(({ plane, x, y, tipX, tipY }, index) => {
      const mark = rise(svg('g', {}), index + 6);
      mark.append(
        svg('line', { x1: x.toFixed(1), y1: y.toFixed(1), x2: tipX.toFixed(1), y2: tipY.toFixed(1), stroke: '#ffb648', 'stroke-width': 1, opacity: 0.6 }),
        svg('path', { d: 'M0 -8L5 6L0 3L-5 6Z', fill: '#ffb648', transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${plane.track})` }),
      );
      // First the side of the mark that faces the middle of the scope, so the label never leaves it; then the other.
      const inward = x > C + R * 0.45;
      for (const left of [inward, !inward]) {
        const lx = x + (left ? -10 : 10);
        const box: Box = left ? [lx - LABEL_W, y - 19, lx, y + 9] : [lx, y - 19, lx + LABEL_W, y + 9];
        if (box[0] < C - R || box[2] > C + R) continue;
        // Not across the line of its own course either.
        if (meets(box, [Math.min(x, tipX) - 2, Math.min(y, tipY) - 2, Math.max(x, tipX) + 2, Math.max(y, tipY) + 2])) continue;
        const others = spots.filter((spot) => spot.plane !== plane).map((spot) => spot.own);
        if ([...taken, ...others].some((other) => meets(box, other))) continue;
        taken.push(box);
        mark.append(svgText(plane.id, lx, y - 8, 'lz-dr-plane', left ? 'end' : 'start'), svgText(height(plane.altFt), lx, y + 5, 'lz-dr-alt', left ? 'end' : 'start'));
        break;
      }
      parts.push(mark);
    });
    parts.push(
      svg('circle', { cx: C, cy: C, r: 5, fill: '#62d9ff' }),
      svg('circle', { cx: C, cy: C, r: 11, fill: 'none', stroke: '#62d9ff', 'stroke-width': 1 }),
    );
    marks.replaceChildren(...parts);
    // Whose data this is, and how old.
    sources.replaceChildren(
      el('span', '', data?.radar ? `RADAR DWD · ${clockTime(data.radar.at)}` : 'RADAR DWD · KEIN BILD'),
      el('span', '', data && data.planesAt > 0 ? `FLUGDATEN ADSB.LOL · ${clockTime(data.planesAt)}` : 'FLUGDATEN · KEINE'),
    );

    above.note(planes.length === 0 ? 'NIEMAND' : planes.length === 1 ? '1 FLUGZEUG' : `${planes.length} FLUGZEUGE`);
    above.body.replaceChildren(...(planes.length > 0
      ? planes.slice(0, LIST_ROWS).map((plane) => {
        const row = el('div', 'lz-dr-row');
        row.append(el('b', '', plane.id), el('span', '', plane.type), el('span', '', height(plane.altFt)), el('em', '', `${plane.km} km`));
        return row;
      })
      : [el('div', 'lz-none', data ? 'KEIN FLUGZEUG IN 100 km' : 'KEINE ANGABE')]));

    // Two hours in steps of ten minutes: the mean of two pictures a bar.
    const nowcast = data?.nowcast ?? [];
    const steps: number[] = [];
    for (let index = 0; index + 1 < nowcast.length && steps.length < 12; index += 2) steps.push(((nowcast[index] ?? 0) + (nowcast[index + 1] ?? 0)) / 2);
    const wettest = Math.max(1, ...steps);
    const bars = el('div', 'lz-dr-bars');
    if (snow) bars.classList.add('snow');
    bars.append(...steps.map((value) => {
      const bar = el('i');
      bar.style.setProperty('--f', (value / wettest).toFixed(3));
      return bar;
    }));
    const axis = el('div', 'lz-dr-axis');
    axis.append(el('span', '', 'JETZT'), el('span', '', '+30'), el('span', '', '+60'), el('span', '', '+90'), el('span', '', '+120'));
    const verdict = el('div', 'lz-dr-verdict', outlook(nowcast, snow));
    if (snow) verdict.classList.add('snow');
    rain.body.replaceChildren(...(steps.length > 0
      ? [bars, axis, verdict, el('div', 'lz-dr-scale', `HÖCHSTER BALKEN ${formatNumber(wettest, 1)} mm JE STUNDE`)]
      : [el('div', 'lz-none', 'KEIN RADARBILD')]));

    const lines: HTMLElement[] = [];
    if (weather && weather.sunrise > 0 && weather.sunset > weather.sunrise) {
      const minutes = Math.round((weather.sunset - weather.sunrise) / 60_000);
      lines.push(fact('SONNE', `${clockTime(weather.sunrise)} – ${clockTime(weather.sunset)} · ${Math.floor(minutes / 60)} h ${minutes % 60} min`));
    }
    lines.push(fact('MOND', moonPhase(now).toLowerCase()));
    sky.body.replaceChildren(...lines);
    alignToBeat(element, CALM_GRID_MS);
  };

  const refresh = (): void => {
    if (busy || Date.now() - fetchedAt < FRESH_MS) return;
    busy = true;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 12_000);
    fetch('/api/wall/outside', { cache: 'no-store', signal: abort.signal, headers: { Accept: 'application/json' } })
      .then((resp) => (resp.ok ? resp.json() as Promise<WallOutside> : Promise.reject(new Error(String(resp.status)))))
      .then((value) => {
        data = value;
        fetchedAt = Date.now();
        render();
      })
      // The last picture stays; the next time the page comes up it asks again.
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        busy = false;
      });
  };
  // Once at the start, so the page has something when its first turn comes.
  refresh();

  return {
    element,
    seconds,
    title: 'DRAUSSEN',
    subtitle: () => 'LUFTRAUM · NIEDERSCHLAG · HIMMEL',
    // Without the weather the page would only be an empty scope.
    isEmpty: () => weather === null && data === null,
    shown: () => {
      refresh();
      alignToBeat(element, CALM_GRID_MS);
    },
    update: (status: WallStatus) => {
      weather = status.weather;
      render();
    },
  };
}
