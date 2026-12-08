/**
 * Burn-in protection for screens that show the same frame day and night.
 *
 * A  The whole picture moves by three pixels of the panel every 150 seconds, round a ring of eight
 *    places, as a jump. Behind the stage is the stage's own ground, so no edge shows.
 * B  Every half hour, with the next change of page or target, a soft band of light crosses the
 *    picture once in three seconds and is taken away again.
 * C  The map of the first screen changes its section every five minutes (view-map.ts asks `mapSection`).
 * D  At the full hour every screen shows the time signal for twenty seconds: a mid-bright ground,
 *    dark type, the hour, and one line of its own.
 * E  `&grau=5` shows nothing but an even grey of that many per cent, to look for what has burnt in.
 *
 * `&schutz=0` switches A to D off. To look at one part without waiting: `&schutz=zeit` shows the time
 * signal right after loading, `&schutz=vorhang` runs the band with every change of page.
 *
 * None of it runs between its moments: A is one changed transform, B and D build their elements
 * when due and remove them afterwards.
 */

import type { WallView } from '../../shared/wall-frame';
import { el } from './format';
import { dateOf, longDate, weekOfYear } from './times';

const SHIFT_PX = 3;
const SHIFT_EVERY_MS = 150_000;
// The ring of eight places around the middle, one step each time.
const RING: ReadonlyArray<readonly [number, number]> = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
// The panel the shift is measured on: three of its pixels, whatever the browser calls a pixel.
const PANEL_WIDTH = 1920;

const CURTAIN_EVERY_MS = 30 * 60_000;
const CURTAIN_MS = 3_000;
// The band starts once the page that came in has settled.
const CURTAIN_DELAY_MS = 800;

const HOUR_MS = 3_600_000;
const SIGNAL_S = 20;
const SIGNAL_BLINDS = 12;
const SIGNAL_LEAVE_MS = 1_300;

export const SECTION_EVERY_MS = 5 * 60_000;

/** One cell of the line at the foot of the time signal. */
export interface SignalCell {
  label: string;
  text: string;
  /** A short cell beside a long one. */
  narrow?: boolean;
}

type Mode = 'on' | 'off' | 'zeit' | 'vorhang';

let mode: Mode = 'on';
let stage: HTMLElement | null = null;
let code = '';
let world = false;
let line: () => SignalCell[] = () => [];
let curtainSlot = 0;
let signal: { root: HTMLElement; cells: HTMLElement[]; until: number } | null = null;

function requestedMode(): Mode {
  const wanted = new URLSearchParams(window.location.search).get('schutz');
  return wanted === '0' ? 'off' : wanted === 'zeit' || wanted === 'vorhang' ? wanted : 'on';
}

/** Whether the protection runs at all (`&schutz=0` switches it off). */
export function guardOn(): boolean {
  return mode !== 'off';
}

/** How far the picture stands from its place right now, in CSS pixels of the window. */
export function guardShift(now: number): [dx: number, dy: number] {
  if (mode === 'off') return [0, 0];
  const [x, y] = RING[Math.floor(now / SHIFT_EVERY_MS) % RING.length] ?? [0, 0];
  const unit = (SHIFT_PX * window.innerWidth) / PANEL_WIDTH;
  return [x * unit, y * unit];
}

/** Which of `count` sections the map shows in this five-minute stretch; always the first with the protection off. */
export function mapSection(count: number, now: number): number {
  return mode === 'off' || count < 1 ? 0 : Math.floor(now / SECTION_EVERY_MS) % count;
}

/** What this screen says in the line at the foot of its time signal. */
export function setSignalLine(build: () => SignalCell[]): void {
  line = build;
}

// ── B: the band of light ────────────────────────────────────────────────────

function runCurtain(): void {
  if (!stage) return;
  const band = el('div', 'lz-curtain');
  stage.append(band);
  // The band is 12 per cent of the stage wide: from just outside on the left to just outside on the right.
  const run = band.animate([{ transform: 'translateX(-100%)' }, { transform: 'translateX(834%)' }], { duration: CURTAIN_MS, delay: CURTAIN_DELAY_MS, easing: 'linear', fill: 'both' });
  const done = (): void => band.remove();
  run.onfinish = done;
  run.oncancel = done;
}

/** A page or a target changed: the moment for what waits for one. */
export function guardTurn(): void {
  if (mode === 'off' || signal) return;
  const slot = Math.floor(Date.now() / CURTAIN_EVERY_MS);
  if (mode !== 'vorhang' && slot === curtainSlot) return;
  curtainSlot = slot;
  runCurtain();
}

// ── D: the time signal ──────────────────────────────────────────────────────

const WORLD_CLOCKS: ReadonlyArray<readonly [name: string, zone: string]> = [
  ['NEW YORK', 'America/New_York'], ['LONDON', 'Europe/London'], ['BERLIN', 'Europe/Berlin'], ['MOSKAU', 'Europe/Moscow'], ['PEKING', 'Asia/Shanghai'], ['SYDNEY', 'Australia/Sydney'],
];
const HERE = 'Europe/Berlin';

function clockIn(zone: string, at: Date): string {
  return new Intl.DateTimeFormat('de-DE', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
}

/** "DIENSTAG · 8. DEZEMBER 2026 · KW 50", by the calendar of the place. */
function dateLine(now: number): string {
  return `${longDate(now).replace(',', ' ·')} ${dateOf(now).slice(0, 4)} · KW ${weekOfYear(now)}`;
}

function showSignal(now: number, until: number): void {
  if (!stage || signal) return;
  const at = new Date(now);
  const root = el('div', 'lz-zz');
  for (let index = 0; index < SIGNAL_BLINDS; index += 1) {
    const blind = el('i', 'lz-zz-blind');
    blind.style.left = `${(index * 100) / SIGNAL_BLINDS}%`;
    blind.style.width = `${100 / SIGNAL_BLINDS + 0.1}%`;
    blind.style.setProperty('--i', String(index));
    root.append(blind);
  }
  const inner = el('div', 'lz-zz-in');
  const head = el('div', 'lz-zz-head', 'ZEITZEICHEN');
  head.append(el('span', '', dateLine(now)));
  const time = el('div', 'lz-zz-time', clockIn(HERE, at));
  // The hour stands 42 per cent of the stage high.
  time.style.fontSize = `${Math.round(stage.clientHeight * 0.42)}px`;
  time.append(el('small', '', 'UHR'));
  const run = el('div', 'lz-zz-run');
  const cells = Array.from({ length: SIGNAL_S }, () => el('i'));
  run.append(...cells);
  const runLabel = el('div', 'lz-zz-run-l');
  runLabel.append(el('span', '', 'VOLLE STUNDE'), el('span', '', `${SIGNAL_S} S`));
  const foot = el('div', 'lz-zz-foot');
  const entries: Array<SignalCell & { here?: boolean }> = world
    ? WORLD_CLOCKS.map(([name, zone]) => ({ label: name, text: clockIn(zone, at), here: zone === HERE }))
    : line().filter((cell) => cell.text).slice(0, 3);
  if (world) foot.classList.add('world');
  for (const entry of entries) {
    const cell = el('div');
    if (entry.narrow) cell.classList.add('narrow');
    if (entry.here) cell.classList.add('here');
    cell.append(el('label', '', entry.label), el('b', '', entry.text));
    foot.append(cell);
  }
  inner.append(
    el('div', 'lz-zz-tab', `LZ ${code}`), head,
    el('i', 'lz-zz-corner a'), el('i', 'lz-zz-corner b'), el('i', 'lz-zz-corner c'), el('i', 'lz-zz-corner d'),
    time, run, runLabel, foot,
  );
  root.append(el('div', 'lz-zz-grid'), inner);
  stage.append(root);
  signal = { root, cells, until };
  stepSignal(now);
}

/** One field more for every second that has passed; after the last, the signal leaves the way it came. */
function stepSignal(now: number): void {
  if (!signal) return;
  const left = signal.until - now;
  const passed = SIGNAL_S - Math.ceil(left / 1000);
  signal.cells.forEach((cell, index) => cell.classList.toggle('on', index <= passed));
  if (left > 0) return;
  const { root } = signal;
  signal = null;
  root.classList.add('leave');
  setTimeout(() => root.remove(), SIGNAL_LEAVE_MS);
}

/** Called with every tick of the clock. */
function tick(): void {
  const now = Date.now();
  if (signal) {
    stepSignal(now);
    return;
  }
  const into = now % HOUR_MS;
  // Not over an outage that holds the screen: that is the more important picture.
  if (into < SIGNAL_S * 1000 && !stage?.querySelector('.lz-alarm.on')) showSignal(now, now - into + SIGNAL_S * 1000);
}

/**
 * Starts the protection on a screen. `refit` places the stage anew (it asks `guardShift`); `everySecond`
 * is the clock's tick, so the signal steps with the seconds on the title bar.
 */
export function startGuard(host: HTMLElement, view: WallView, screenCode: string, refit: () => void, everySecond: (listener: () => void) => void): void {
  mode = requestedMode();
  stage = host;
  code = screenCode;
  world = view === 'map';
  curtainSlot = Math.floor(Date.now() / CURTAIN_EVERY_MS);
  if (mode === 'off') return;
  const shift = (): void => {
    refit();
    setTimeout(shift, SHIFT_EVERY_MS - (Date.now() % SHIFT_EVERY_MS) + 50);
  };
  setTimeout(shift, SHIFT_EVERY_MS - (Date.now() % SHIFT_EVERY_MS) + 50);
  everySecond(tick);
  // The first frame and status should be in before the sample is drawn, so that its line has something to say.
  if (mode === 'zeit') setTimeout(() => showSignal(Date.now(), Date.now() + SIGNAL_S * 1000), 6_000);
}
