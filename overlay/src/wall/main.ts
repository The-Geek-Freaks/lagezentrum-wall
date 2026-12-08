/**
 * Lagezentrum: wall display entry of this World Monitor fork.
 *
 * /?wall=map       tactical world map, where the attacks come from, what the firewall caught
 * /?wall=ops       the news: headlines, country risk, markets, and the crisis regions
 * /?wall=home      house and homelab, with the small system status strip
 *
 * Made for televisions without mouse or keyboard: fixed dark look, no scrolling,
 * no controls, and never an error on screen. While there is no data the page
 * says it is connecting; after that the last good picture stays up.
 */

import '@fontsource/antonio/latin-400.css';
import '@fontsource/antonio/latin-600.css';
import '@fontsource/antonio/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-400.css';
import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import './wall.css';
import './panels.css';

import { WALL_VIEWS, type WallFrame, type WallView } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { buildChrome, type ChromeOptions } from './chrome';
import { poll } from './data';
import { guardShift, startGuard } from './guard';

// The stage in CSS pixels, scaled to the screen. The third screen hangs closer to the desk and shows more, smaller.
const STAGE: Record<WallView, readonly [width: number, height: number]> = { map: [960, 540], ops: [960, 540], home: [1152, 648] };
const REFRESH_MS = 60_000;
const NOT_READY_RETRY_MS = 10_000;

const VIEWS: Record<WallView, ChromeOptions> = {
  map: { code: '01', title: 'GLOBALE LAGE', subtitle: 'KRISENHERDE · ERDBEBEN · NATUREREIGNISSE', ticker: true, tickerLabel: 'WELTLAGE' },
  ops: { code: '02', title: 'LAGEZENTRUM', subtitle: 'NACHRICHTEN · REGION · LÄNDER', ticker: true, tickerLabel: 'WIRTSCHAFT · TECHNIK' },
  home: { code: '03', title: 'HAUS', subtitle: '', ticker: false, tickerLabel: '' },
};

function requestedView(): WallView {
  const wanted = new URLSearchParams(window.location.search).get('wall') ?? '';
  // Until 8 December 2026 the third screen was called "regions"; a television may still hold that address.
  return WALL_VIEWS.find((view) => view === (wanted === 'regions' ? 'home' : wanted)) ?? 'map';
}

function fitStage(stage: HTMLElement, view: WallView): number {
  const [width, height] = STAGE[view];
  const scale = Math.min(window.innerWidth / width, window.innerHeight / height) || 1;
  const left = (window.innerWidth - width * scale) / 2;
  const top = (window.innerHeight - height * scale) / 2;
  // Burn-in protection: the picture stands a few pixels beside its place, another place every 150 seconds.
  const [dx, dy] = guardShift(Date.now());
  stage.style.transform = `translate(${(left + dx).toFixed(2)}px, ${(top + dy).toFixed(2)}px) scale(${scale})`;
  return scale;
}

async function mountView(view: WallView, body: HTMLElement, chrome: ReturnType<typeof buildChrome>): Promise<(frame: WallFrame) => void> {
  // Each view is its own chunk: the two list views never load the map code.
  if (view === 'map') return (await import('./view-map')).mountMap(body, chrome);
  if (view === 'ops') return (await import('./view-ops')).mountOps(body, chrome);
  return (await import('./view-home')).mountHome(body, chrome);
}

async function boot(): Promise<void> {
  const stage = document.getElementById('stage');
  if (!stage) return;
  const view = requestedView();
  document.title = `Lagezentrum · ${VIEWS[view].title}`;
  const params = new URLSearchParams(window.location.search);

  // grau=5 shows an even grey of five per cent and nothing else: what has burnt into a panel shows on it.
  const grey = params.get('grau');
  if (grey !== null) {
    const level = Math.min(100, Math.max(0, Number(grey) || 0));
    document.documentElement.style.background = document.body.style.background = `hsl(0 0% ${level}%)`;
    stage.remove();
    return;
  }

  stage.dataset.view = view;
  stage.style.width = `${STAGE[view][0]}px`;
  stage.style.height = `${STAGE[view][1]}px`;
  fitStage(stage, view);
  window.addEventListener('resize', () => { fitStage(stage, view); });

  // Two switches for weak or hot-running sets: ticker=0 drops the news ticker,
  // fx=0 freezes every decorative animation (sweep, pulses, rotating reticle).
  if (params.get('fx') === '0') document.documentElement.dataset.fx = 'off';
  // layers=0 takes the frame's own layers away again, to measure what they are worth (see the end of panels.css).
  document.documentElement.dataset.layers = params.get('layers') === '0' ? '0' : '1';
  const options = { ...VIEWS[view], ticker: VIEWS[view].ticker && params.get('ticker') !== '0' };

  const chrome = buildChrome(stage, options);
  startGuard(stage, view, VIEWS[view].code, () => { fitStage(stage, view); }, chrome.everySecond);
  const update = await mountView(view, chrome.body, chrome);

  poll<WallFrame>(`/api/wall/frame?view=${view}`, REFRESH_MS, (frame) => {
    chrome.frameArrived(frame.ready);
    chrome.setCondition(frame.condition);
    chrome.setTicker(frame.ticker);
    update(frame);
    alignToBeat();
    return frame.ready ? REFRESH_MS : NOT_READY_RETRY_MS;
  });
}

void boot();
