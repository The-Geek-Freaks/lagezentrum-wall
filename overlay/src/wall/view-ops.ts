/**
 * The second screen: the news and what the house's own border turns away.
 *
 * Four areas on the rail. LAGE is the main page; REGIONEN are the crisis
 * regions, two pages that take turns under one area; ANGRIFFE shows where the
 * refused attempts come from, ABWEHR what the firewall did with them. Below
 * the pages, always: the strip with the town's weather warning and the
 * homelab's word, and the ticker.
 */

import './ops.css';

import type { WallAction, WallFrame, WallLocal, WallRegionColumn, WallStatus } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { CONDITION_TEXT, type Chrome } from './chrome';
import { poll } from './data';
import { createDeck, createIncidentPanel, demoIncidents, type Page } from './deck';
import { clip, el } from './format';
import { setSignalLine } from './guard';
import { attackPage } from './page-attacks';
import { crisisPage } from './page-crises';
import { defensePage } from './page-defense';
import { lagePage } from './page-lage';
import { refreshAges } from './parts';
import { createRail } from './rail';
import { onChange } from './ui';

const STATUS_REFRESH_MS = 60_000;
const MAIN_SECONDS = 60;
// Up to this many crisis stories in up to this many regions stand on one page; more take the two pages of regions.
const ONE_PAGE_STORIES = 7;
const ONE_PAGE_REGIONS = 4;
const ATTACK_SECONDS = 30;
const DEFENSE_SECONDS = 30;
// The parts of a page arrive within this time; after it a page that is redrawn with new figures stays still.
const ARRIVAL_MS = 2_600;

// ── Local strip: the weather warning for the town, the homelab's own word ────

function localItem(severity: string, label: string, text: string): HTMLElement {
  const item = el('div', 'lz-local-item');
  item.dataset.severity = severity;
  item.append(el('i'), el('span', 'lz-local-label', label), el('span', 'lz-local-text', text));
  return item;
}

interface Local { local: WallLocal | null; weather: WallAction | null; you: WallAction[]; atlas: number }

/**
 * The warning is said in the same words as on the third screen (its list builds the sentence: the gravest first,
 * until when, and what follows), so two screens never tell it differently.
 */
function renderLocal(strip: HTMLElement, { local, weather, you, atlas }: Local): void {
  const tag = el('span', 'lz-strip-tag', 'LOKAL');
  if (!local) {
    // The homelab has not reported: say so plainly instead of showing an old state.
    strip.replaceChildren(tag, localItem('unknown', 'WETTERWARNUNG', 'unbekannt'), localItem('unknown', 'HOMELAB', 'unbekannt'));
    return;
  }
  const place = `DWD ${(local.place || 'ORT').toUpperCase()}`;
  const warning = weather
    ? localItem(weather.level === 'info' ? 'minor' : 'severe', place, `${weather.title.charAt(0)}${weather.title.slice(1).toLowerCase()}: ${weather.detail}`)
    : localItem('none', place, 'keine Warnung');
  // The same count as the list on the third screen, and no more: what the entries are is personal and stays there.
  const homelab = you.length > 0
    ? localItem(you.some((action) => action.level === 'crit') ? 'severe' : 'moderate', 'HOMELAB', `Du bist dran: ${you.length} · steht auf LZ 03`)
    : localItem('none', 'HOMELAB', atlas > 0 ? `Du bist dran: 0 · Atlas kümmert sich um ${atlas}` : 'Du bist dran: 0');
  strip.replaceChildren(tag, warning, homelab);
}

export function mountOps(root: HTMLElement, chrome: Chrome): (frame: WallFrame) => void {
  root.classList.add('lz-ops');

  const lage = lagePage(MAIN_SECONDS);
  // Each page of regions under its own part of the map: west, east, north, south.
  const first = crisisPage(['middleeast', 'europe', 'asia'], 'NAHOST · EUROPA · ASIEN-PAZIFIK', [-22, 158, 66, -14]);
  const second = crisisPage(['africa', 'us', 'latam'], 'AFRIKA · NORDAMERIKA · LATEINAMERIKA', [-136, 62, 64, -40]);
  // On a quiet day all regions stand on one page, under the whole world; the two pages come back when there is more.
  const world = crisisPage(['middleeast', 'europe', 'asia', 'africa', 'us', 'latam'], 'WELT', [-170, 180, 72, -56]);
  const attacks = attackPage(ATTACK_SECONDS);
  const defense = defensePage(DEFENSE_SECONDS);
  // One round shows every page once and the two pages of regions in turn; the rail has one area for both.
  const order: Page[] = [lage, world, first, attacks, defense, lage, world, second, attacks, defense];
  const areas: Page[][] = [[lage], [world, first, second], [attacks], [defense]];
  const rail = createRail(chrome, [
    { label: 'LAGE', tone: 'cyan' }, { label: 'REGIONEN', tone: 'orange' }, { label: 'ANGRIFFE', tone: 'red' }, { label: 'ABWEHR', tone: 'violet' },
  ]);
  const dimEmpty = (): void => areas.forEach((pages, index) => rail.dim(index, pages.every((page) => page.isEmpty())));

  const stage = el('div', 'lz-deck-host');
  const strip = el('div', 'lz-strip lz-local');
  let arrival: ReturnType<typeof setTimeout> | null = null;
  const deck = createDeck(stage, order, {
    page: (info, fresh) => {
      chrome.setTitle(info.title);
      chrome.setSubtitle(info.subtitle);
      chrome.setPage(info.index, info.count);
      const page = order[info.at];
      if (!fresh || !page) return;
      rail.activate(areas.findIndex((pages) => pages.includes(page)), info.seconds);
      // The parts of the page rise in once; redrawn later with new figures, they stay where they are.
      for (const other of order) other.element.classList.remove('arrive');
      page.element.classList.add('arrive');
      if (arrival !== null) clearTimeout(arrival);
      arrival = setTimeout(() => page.element.classList.remove('arrive'), ARRIVAL_MS);
    },
    held: (paused) => rail.hold(paused),
  });
  const showIncidents = createIncidentPanel(stage, {
    onCover: (covered) => deck.hold(covered),
    onOpen: (count, severity) => chrome.setAlert(count, severity),
    acuteNote: 'AKUT · ROTATION ANGEHALTEN',
  });
  const demo = demoIncidents();
  root.append(rail.root, stage, strip);

  // The local strip comes with the system status, on its own request.
  const updateLocal = onChange<Local>((value) => renderLocal(strip, value));
  let statusAt = 0;
  updateLocal({ local: null, weather: null, you: [], atlas: 0 });
  showIncidents(demo ?? []);
  poll<WallStatus>('/api/wall/status', STATUS_REFRESH_MS, (status) => {
    statusAt = Date.now();
    updateLocal({
      local: status.local,
      weather: status.actions.find((action) => action.id === 'weather') ?? null,
      you: status.actions.filter((action) => action.kind === 'you'),
      atlas: status.actions.filter((action) => action.kind === 'atlas' && action.id !== 'calm').length,
    });
    attacks.update(status);
    defense.update(status);
    deck.refresh();
    dimEmpty();
    showIncidents(demo ?? status.incidents);
    alignToBeat();
  });
  setInterval(() => {
    // Three rounds without an answer: withdraw what nobody confirms any more.
    if (statusAt > 0 && Date.now() - statusAt > 3 * STATUS_REFRESH_MS + 5_000) updateLocal({ local: null, weather: null, you: [], atlas: 0 });
    // "vor 59 min" grows old between two fetches.
    refreshAges(root, Date.now());
  }, STATUS_REFRESH_MS);

  // krisen=eine or krisen=zwei holds one way of showing the regions, to look at it on a day that calls for the other.
  const forced = new URLSearchParams(window.location.search).get('krisen');
  const updateColumns = onChange<WallRegionColumn[]>((value) => {
    const byKey = new Map(value.map((column) => [column.key, column]));
    const stories = value.reduce((sum, column) => sum + column.items.length, 0);
    const regions = value.filter((column) => column.items.length > 0).length;
    const one = forced ? forced === 'eine' : stories <= ONE_PAGE_STORIES && regions <= ONE_PAGE_REGIONS;
    world.update(byKey, one);
    first.update(byKey, !one);
    second.update(byKey, !one);
    // Pages fill and empty with the news: keep the page marks in step.
    deck.refresh();
    dimEmpty();
  });

  // The line of this screen in the time signal: how the world stands, and what the newsrooms lead with.
  let lastFrame: WallFrame | null = null;
  setSignalLine(() => {
    if (!lastFrame) return [];
    const { condition } = lastFrame;
    const lead = lastFrame.ops?.headlines[0];
    return [
      { label: 'LAGESTUFE', text: condition.score < 0 ? 'unbekannt' : `${CONDITION_TEXT[condition.level]} · ${condition.score}`, narrow: true },
      { label: 'LEITMELDUNG', text: lead ? clip(lead.title, 110) : 'keine Meldung' },
    ];
  });

  return (frame) => {
    lastFrame = frame;
    if (frame.regions) updateColumns(frame.regions.columns);
    if (frame.ops) lage.update(frame.ops);
  };
}
