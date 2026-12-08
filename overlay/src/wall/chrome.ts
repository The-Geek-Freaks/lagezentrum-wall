import type { WallCondition, WallHeadline } from '../../shared/wall-frame';
import { clockParts, el } from './format';
import { onChange } from './ui';

export const CONDITION_TEXT: Record<WallCondition['level'], string> = {
  1: 'RUHIG',
  2: 'ERHÖHT',
  3: 'ANGESPANNT',
  4: 'KRITISCH',
};

const STALE_AFTER_MS = 5 * 60_000;
const TICKER_SPEED = 42; // CSS pixels per second; twice that on the panel
// The ticker moves in 25 steps a second instead of with every screen refresh.
// A television redraws its whole picture for each step, and at 60 a second that
// alone kept half a processor core busy.
const TICKER_FPS = 25;

export interface ChromeOptions {
  code: string;
  title: string;
  subtitle: string;
  ticker: boolean;
  /** Word on the ticker's tag. */
  tickerLabel: string;
}

export interface Chrome {
  /** The area between title bar and ticker, where the view mounts. */
  body: HTMLElement;
  /** The big word on the title bar; pages that take turns set their own. */
  setTitle(text: string): void;
  setSubtitle(text: string): void;
  /** Which page of how many is up: marks beside the subtitle. */
  setPage(index: number, count: number): void;
  /** Starts the line that runs along the bar while a page is up. */
  runPage(seconds: number): void;
  /** Stop or continue that line while an incident holds the screen. */
  holdPage(paused: boolean): void;
  /** Open incidents in the homelab: outages when the worst is critical, otherwise notes. 0 takes it away. */
  setAlert(count: number, severity: 'warn' | 'crit'): void;
  setCondition(condition: WallCondition): void;
  setTicker(items: WallHeadline[]): void;
  /** Call when a frame arrived; drives the "data is old" note and ends the waiting screen. */
  frameArrived(ready: boolean): void;
  /** Runs `listener` with every tick of the clock, so that what steps once a second steps with it and the picture is redrawn once. */
  everySecond(listener: () => void): void;
}

export function buildChrome(stage: HTMLElement, options: ChromeOptions): Chrome {
  const bar = el('header', 'lz-bar');
  const id = el('div', 'lz-bar-id');
  id.append(el('span', '', 'LZ'), el('b', '', options.code));
  const subtitle = el('div', 'lz-bar-sub', options.subtitle);

  const condition = el('div', 'lz-cond');
  const segments = el('span', 'lz-cond-segs');
  for (let index = 0; index < 4; index += 1) segments.append(el('i'));
  const conditionText = el('span', 'lz-cond-text', '—');
  const conditionScore = el('span', 'lz-cond-score');
  condition.append(el('span', 'lz-cond-label', 'LAGESTUFE'), segments, conditionText, conditionScore);

  const stale = el('div', 'lz-stale');
  const pips = el('div', 'lz-bar-pips');
  const progress = el('div', 'lz-bar-progress');
  let progressRun: Animation | null = null;
  const alert = el('div', 'lz-bar-alert');
  const alertText = el('span');
  alert.append(el('i'), alertText);

  const clock = el('div', 'lz-clock');
  // Hours and minutes stand; only the seconds are written anew with every tick.
  const time = el('span', 'lz-time');
  const minutes = document.createTextNode('');
  const seconds = el('i', 'lz-secs');
  time.append(minutes, seconds);
  const date = el('span', 'lz-date');
  const zone = el('span', 'lz-zone');
  const lines = el('span', 'lz-clock-lines');
  lines.append(date, zone);
  clock.append(time, lines);

  const title = el('div', 'lz-bar-title', options.title);
  bar.append(id, title, subtitle, pips, alert, condition, stale, clock, progress);

  const body = el('main', 'lz-body');
  body.dataset.ticker = options.ticker ? 'on' : 'off';

  const wait = el('div', 'lz-wait');
  const waitBox = el('div', 'lz-wait-box');
  waitBox.append(
    el('div', 'lz-wait-ring'),
    el('div', 'lz-wait-title', 'DATENVERBINDUNG WIRD AUFGEBAUT'),
    el('div', 'lz-wait-sub', 'LAGEZENTRUM · LOKALE INSTANZ'),
  );
  wait.append(waitBox);

  // The coloured rail down the left edge continues the title block, as on a bridge console.
  const rail = el('div', 'lz-rail');
  rail.dataset.ticker = options.ticker ? 'on' : 'off';
  rail.dataset.view = options.code;
  for (let index = 0; index < 5; index += 1) rail.append(el('i'));

  // Instrument frame: ticks under the title bar and marks in the corners; drawn once, it costs nothing.
  const hud = el('div', 'lz-hud');
  hud.dataset.ticker = options.ticker ? 'on' : 'off';
  hud.dataset.view = options.code;
  hud.append(el('i'), el('i'), el('i'), el('i'));
  stage.append(bar, body, hud, rail, wait);

  let track: HTMLElement | null = null;
  let scroll: Animation | null = null;
  if (options.ticker) {
    const ticker = el('footer', 'lz-ticker');
    const windowBox = el('div', 'lz-ticker-window');
    track = el('div', 'lz-ticker-track');
    windowBox.append(track);
    ticker.append(el('div', 'lz-ticker-tag', options.tickerLabel), windowBox);
    stage.append(ticker);
  }

  let lastFrameAt = 0;
  const listeners: Array<() => void> = [];
  const write = (node: Text | HTMLElement, text: string): void => {
    if (node.textContent !== text) node.textContent = text;
  };
  const tick = (): void => {
    const now = new Date();
    const parts = clockParts(now);
    write(minutes, parts.time.slice(0, 5));
    write(seconds, parts.time.slice(5));
    write(date, parts.date);
    write(zone, `${parts.utc} · ${parts.stardate}`);
    for (const listener of listeners) listener();
    const age = lastFrameAt > 0 ? now.getTime() - lastFrameAt : 0;
    const isStale = age > STALE_AFTER_MS;
    stale.classList.toggle('on', isStale);
    if (isStale) stale.textContent = `DATEN VOR ${Math.round(age / 60_000)} MIN`;
  };
  tick();
  setInterval(tick, 1000);

  const renderTicker = onChange<WallHeadline[]>((items) => {
    if (!track) return;
    scroll?.cancel();
    track.textContent = '';
    if (items.length === 0) return;
    // Two copies in a row: when the first has scrolled out, the second sits
    // exactly where the first began, and the loop restarts unseen.
    for (let copy = 0; copy < 2; copy += 1) {
      for (const item of items) {
        const entry = el('span', 'lz-tick');
        entry.dataset.level = String(item.level);
        entry.append(el('i'), el('span', 'lz-tick-title', item.title), el('em', '', item.source));
        track.append(entry);
      }
    }
    const distance = track.scrollWidth / 2;
    if (distance <= 0) return;
    const steps = Math.max(1, Math.round((distance / TICKER_SPEED) * TICKER_FPS));
    scroll = track.animate(
      [{ transform: 'translateX(0)' }, { transform: `translateX(-${distance}px)` }],
      { duration: (steps / TICKER_FPS) * 1000, iterations: Infinity, easing: `steps(${steps})` },
    );
  });

  return {
    body,
    setTitle: (text) => { title.textContent = text; },
    setSubtitle: (text) => { subtitle.textContent = text; },
    setPage: (index, count) => {
      pips.replaceChildren(...Array.from({ length: count }, (_, position) => {
        const pip = el('i');
        if (position === index) pip.classList.add('on');
        return pip;
      }));
    },
    runPage: (seconds) => {
      progressRun?.cancel();
      // One step a second, like the clock beside it: a redrawn picture is what costs on these sets.
      progressRun = progress.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
        duration: seconds * 1000,
        easing: `steps(${Math.max(1, Math.round(seconds))})`,
        fill: 'forwards',
      });
    },
    holdPage: (paused) => {
      if (paused) progressRun?.pause();
    },
    setAlert: (count, severity) => {
      alert.classList.toggle('on', count > 0);
      bar.classList.toggle('alerting', count > 0);
      // The whole frame takes the colour of what is wrong.
      stage.dataset.alert = count > 0 ? severity : 'none';
      alert.dataset.severity = severity;
      const [one, many] = severity === 'crit' ? ['STÖRUNG', 'STÖRUNGEN'] : ['HINWEIS', 'HINWEISE'];
      alertText.textContent = count === 1 ? `1 ${one}` : `${count} ${many}`;
    },
    setCondition: (value) => {
      condition.dataset.level = String(value.level);
      conditionText.textContent = value.score < 0 ? '—' : CONDITION_TEXT[value.level];
      conditionScore.textContent = value.score < 0 ? '' : String(value.score);
    },
    setTicker: renderTicker,
    frameArrived: (ready) => {
      lastFrameAt = Date.now();
      if (ready) wait.classList.add('done');
    },
    everySecond: (listener) => { listeners.push(listener); },
  };
}
