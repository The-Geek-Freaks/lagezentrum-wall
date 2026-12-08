/**
 * The third screen: the house and the homelab, on the wall closest to the desk.
 *
 * A frame holds it together. On the left one area per page: the one that is
 * up is filled and its shade runs off with its stay, and a dot says that
 * something is open on a page. On the right, always: what the owner has to
 * do, what is worth knowing, what lies with Atlas; and the agents. In between
 * the pages take turns.
 */

import './home.css';

import type { WallAction, WallActionKind, WallArea, WallFrame, WallStatus, WallStatusItem } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import type { Chrome } from './chrome';
import { poll } from './data';
import { createDeck, createIncidentPanel, demoIncidents } from './deck';
import { clip, el, signed } from './format';
import { setSignalLine, type SignalCell } from './guard';
import { agentsPage } from './page-agents';
import { energyPage } from './page-energy';
import { housePage } from './page-house';
import { netPage } from './page-net';
import { outsidePage } from './page-outside';
import { serversPage } from './page-servers';
import { tagPage } from './page-tag';
import { SKY_WORD, field, sky } from './parts';
import { createRail } from './rail';
import { CALM_GRID_MS, clockTime, dateOf, dayTime, type StatusPage } from './times';
import { onChange, onFonts } from './ui';

const STATUS_REFRESH_MS = 30_000;
// The reporter sends every two minutes; after this long without it the stamp says so.
const REPORT_LATE_MS = 6 * 60_000;
// The parts of a page arrive within this time; after it a page that is redrawn with new figures stays still.
const ARRIVAL_MS = 2_600;
const FRESH_MS = 10 * 60_000;

interface Slot {
  /** What the list on the right calls this page. */
  area: WallArea;
  /** The word on its area in the left rail. */
  nav: string;
  /** The colour of that area. */
  tone: 'amber' | 'cyan' | 'violet' | 'orange' | 'green';
  page: StatusPage;
}

function placeholder(ids: ReadonlyArray<readonly [id: string, name: string]>): WallStatusItem[] {
  return ids.map(([id, name]) => ({ id, name, state: 'unknown', detail: 'unbekannt' }));
}

/** What the frame shows before the first answer. */
const INITIAL_STATUS: WallStatus = {
  generatedAt: 0,
  reportedAt: 0,
  agents: placeholder([['atlas', 'ATLAS'], ['codex', 'CODEX'], ['claude-desktop', 'CLAUDE'], ['scout', 'SCOUT'], ['helper', 'IRIS']]),
  servers: placeholder([['10', 'ALPHA'], ['11', 'BRAVO'], ['12', 'CHARLIE'], ['13', 'DELTA']]),
  metrics: [],
  incidents: [],
  known: [],
  local: null,
  energy: null,
  flow: null,
  agenda: null,
  defense: null,
  weather: null,
  dns: null,
  lab: null,
  net: null,
  cluster: null,
  personal: null,
  personalHidden: false,
  limits: null,
  forge: null,
  house: null,
  haUpdates: null,
  sources: [],
  actions: [],
  containersAgeS: -1,
};

/** The same names with every state withdrawn: the names stay, the claims go. */
function asUnknown(status: WallStatus): WallStatus {
  const forget = (item: WallStatusItem): WallStatusItem => ({ ...item, state: 'unknown', detail: 'unbekannt' });
  return { ...INITIAL_STATUS, agents: status.agents.map(forget), servers: status.servers.map(forget) };
}

/** One entry: what it is, in one line; what exactly; and who says so or since when. */
function actionItem(action: WallAction): HTMLElement {
  const item = el('div', 'lz-item');
  item.dataset.level = action.level;
  // New is what began within the last ten minutes; only that flashes.
  item.dataset.fresh = action.since > 0 && Date.now() - action.since < FRESH_MS ? '1' : '0';
  const text = el('span', '', action.detail);
  if (action.source) text.append(el('em', '', action.source));
  item.append(el('b', '', action.title), text);
  return item;
}

/** The heading of the second and third kind, inside the same field. */
function groupLabel(title: string, tone: string): HTMLElement {
  const label = el('div', 'lz-lab lz-grp');
  if (tone) label.dataset.tone = tone;
  label.append(el('span', '', title));
  return label;
}

const GROUPS: ReadonlyArray<readonly [kind: WallActionKind, title: string, tone: string]> = [['note', 'BEACHTEN', 'amber'], ['atlas', 'ATLAS KÜMMERT SICH', '']];

export function mountHome(root: HTMLElement, chrome: Chrome): (frame: WallFrame) => void {
  root.classList.add('lz-desk');

  // First what concerns the day, then the agents, the power, the network, the house, the machines, and what is outside.
  const slots: Slot[] = [
    { area: 'day', nav: 'TAG', tone: 'amber', page: tagPage(40) },
    { area: 'agents', nav: 'KI', tone: 'violet', page: agentsPage(30) },
    { area: 'energy', nav: 'ENERGIE', tone: 'amber', page: energyPage(30) },
    { area: 'net', nav: 'NETZ', tone: 'cyan', page: netPage(30) },
    { area: 'house', nav: 'HAUS', tone: 'orange', page: housePage(25) },
    { area: 'servers', nav: 'SERVER', tone: 'cyan', page: serversPage(25) },
    { area: 'outside', nav: 'DRAUSSEN', tone: 'violet', page: outsidePage(30) },
  ];

  // ── Left: one area per page.
  const rail = createRail(chrome, slots.map((slot) => ({ label: slot.nav, tone: slot.tone })));
  let up = -1;

  // ── Middle: the pages, and the incident panel that covers them.
  const stage = el('div', 'lz-deck-host');
  let arrival: ReturnType<typeof setTimeout> | null = null;
  const deck = createDeck(stage, slots.map((slot) => slot.page), {
    page: (info, fresh) => {
      chrome.setTitle(info.title);
      chrome.setSubtitle(info.subtitle);
      chrome.setPage(info.index, info.count);
      if (!fresh) return;
      up = info.at;
      rail.activate(up, info.seconds);
      // The parts of the page rise in once; redrawn later with new figures, they stay where they are.
      for (const slot of slots) slot.page.element.classList.remove('arrive');
      slots[up]?.page.element.classList.add('arrive');
      if (arrival !== null) clearTimeout(arrival);
      arrival = setTimeout(() => slots[up]?.page.element.classList.remove('arrive'), ARRIVAL_MS);
    },
    held: (paused) => rail.hold(paused),
  });
  const showIncidents = createIncidentPanel(stage, {
    onCover: (covered) => deck.hold(covered),
    onOpen: (count, severity) => chrome.setAlert(count, severity),
    acuteNote: 'AKUT · ROTATION ANGEHALTEN',
  });

  // ── Right: whose move it is, in three kinds, and the agents.
  const side = el('aside', 'lz-side');
  const need = field('DU BIST DRAN', 'green', 'lz-need');
  const items = el('div', 'lz-items');
  const more = el('div', 'lz-items-more');
  need.body.append(items);
  const herd = field('HERDE', '', 'lz-herd');
  const herdGrid = el('div', 'lz-herd-grid');
  const stamp = el('div', 'lz-stamp');
  herd.body.append(herdGrid, stamp);
  side.append(need.root, herd.root);
  root.append(rail.root, stage, side);

  /**
   * Nothing is cut off: entries that do not fit give way to a line that says how many more there are. The order
   * is the order of the kinds, so what is the owner's stays longest; a heading goes with the last of its entries.
   */
  const fitItems = (): void => {
    const all = [...items.querySelectorAll<HTMLElement>('.lz-item')];
    const labels = [...items.querySelectorAll<HTMLElement>('.lz-grp')];
    const fill = (): number => {
      let dropped = 0;
      for (const node of [...all, ...labels]) node.hidden = true;
      // In their order: an entry that does not fit any more is left out, a shorter one after it may still fit.
      all.forEach((item, index) => {
        const label = labels.find((candidate) => candidate.dataset.kind === item.dataset.kind);
        const fresh = label !== undefined && label.hidden;
        if (label) label.hidden = false;
        item.hidden = false;
        if (index > 0 && items.scrollHeight > items.clientHeight + 1) {
          item.hidden = true;
          if (label && fresh) label.hidden = true;
          dropped += 1;
        }
      });
      return dropped;
    };
    more.remove();
    if (fill() === 0) return;
    // Something was left out: the line that says so needs its own room, so fill once more with it in place.
    more.textContent = '+ 1 WEITERER EINTRAG';
    items.append(more);
    const dropped = fill();
    more.textContent = dropped === 1 ? '+ 1 WEITERER EINTRAG' : `+ ${dropped} WEITERE EINTRÄGE`;
    if (dropped === 0) more.remove();
  };
  // Measured before the fonts are there, the entries come out taller than they are.
  onFonts(fitItems);

  const renderNeed = onChange<{ actions: WallAction[]; known: boolean }>(({ actions, known }) => {
    const of = (kind: WallActionKind): HTMLElement[] => actions.filter((action) => action.kind === kind).map((action) => {
      const item = actionItem(action);
      item.dataset.kind = kind;
      return item;
    });
    // The count and the red frame are about what is the owner's, and about nothing else.
    const mine = of('you');
    need.root.dataset.state = !known ? 'unknown' : mine.length > 0 ? 'open' : 'free';
    need.hot(mine.length > 0);
    need.tone(mine.length > 0 ? 'red' : known ? 'green' : '');
    need.note(known ? String(mine.length) : '');
    const nodes: HTMLElement[] = [];
    if (mine.length > 0) {
      nodes.push(...mine);
    } else {
      // Without a report nobody knows whether anything is open.
      const free = el('div', 'lz-free', known ? 'NICHTS OFFEN' : 'UNBEKANNT');
      if (!known) free.dataset.state = 'unknown';
      nodes.push(free);
      if (!known) nodes.push(el('div', 'lz-free-note', 'Das Homelab hat noch nicht gemeldet.'));
    }
    for (const [kind, title, tone] of GROUPS) {
      const entries = of(kind);
      if (entries.length === 0) continue;
      const label = groupLabel(title, tone);
      label.dataset.kind = kind;
      nodes.push(label, ...entries);
    }
    items.replaceChildren(...nodes);
    fitItems();
    // A dot on every area whose page shows more: red where something is the owner's, yellow where something wants minding.
    slots.forEach((slot, index) => {
      const here = actions.filter((action) => action.area === slot.area);
      rail.mark(index, here.some((action) => action.kind === 'you') ? 'crit' : here.some((action) => action.level === 'warn' || action.level === 'crit') ? 'warn' : '');
    });
    alignToBeat(side, CALM_GRID_MS);
  });

  const renderHerd = onChange<{ agents: WallStatusItem[]; reportedAt: number; late: boolean }>(({ agents, reportedAt, late }) => {
    herdGrid.replaceChildren(...agents.map((agent) => {
      const row = el('div');
      row.dataset.state = agent.state;
      row.append(el('b', '', agent.name), el('span', '', clip(agent.detail, 12)));
      return row;
    }));
    const working = agents.filter((agent) => agent.state === 'busy').length;
    herd.note(`${agents.length} AGENTEN${working === 1 ? ' · 1 ARBEITET' : working > 1 ? ` · ${working} ARBEITEN` : ''}`);
    stamp.dataset.state = late ? 'warn' : 'ok';
    stamp.textContent = reportedAt <= 0 ? 'NOCH KEINE MELDUNG' : late ? `LETZTE MELDUNG ${clockTime(reportedAt)} · MELDER STILL` : `STAND ${clockTime(reportedAt)} · MELDER ALLE 2 MIN`;
  });

  let statusAt = 0;
  const demo = demoIncidents();
  const apply = (value: WallStatus): void => {
    for (const slot of slots) {
      // A page that cannot draw what it was given keeps its last picture; the frame and the other pages go on.
      try {
        slot.page.update(value);
      } catch {
        // Nothing to show for it: a television has nobody to read an error.
      }
    }
    slots.forEach((slot, index) => rail.dim(index, slot.page.isEmpty()));
    // Pages fill and empty with the report: keep the page marks in step.
    deck.refresh();
    renderNeed({ actions: value.actions, known: value.reportedAt > 0 });
    renderHerd({ agents: value.agents, reportedAt: value.reportedAt, late: value.reportedAt > 0 && value.generatedAt - value.reportedAt > REPORT_LATE_MS });
    showIncidents(demo ?? value.incidents);
    alignToBeat();
  };
  let lastStatus = INITIAL_STATUS;
  apply(lastStatus);
  poll<WallStatus>('/api/wall/status', STATUS_REFRESH_MS, (value) => {
    statusAt = Date.now();
    lastStatus = value;
    apply(value);
  });
  // No answer for three rounds: show "unbekannt" rather than a state nobody confirmed.
  setInterval(() => {
    if (statusAt > 0 && Date.now() - statusAt > 3 * STATUS_REFRESH_MS + 5_000) apply(asUnknown(lastStatus));
  }, STATUS_REFRESH_MS);

  // The line of this screen in the time signal. The appointment is personal: hidden, it is not in the status at all.
  setSignalLine(() => {
    const now = Date.now();
    const cells: SignalCell[] = [];
    const next = [...(lastStatus.personal?.events ?? [])].filter((event) => !event.allDay && event.at > now).sort((a, b) => a.at - b.at)[0];
    if (next) cells.push({ label: 'NÄCHSTER TERMIN', text: `${dateOf(next.at) === dateOf(now) ? clockTime(next.at) : dayTime(next.at)} · ${clip(next.title, 34)}` });
    const weather = lastStatus.weather;
    if (weather) cells.push({ label: 'DRAUSSEN', text: `${signed(weather.temp)} °C · ${SKY_WORD[sky(weather.code)]} · gefühlt ${signed(weather.feels)} °C` });
    const mine = lastStatus.actions.filter((action) => action.kind === 'you');
    const first = mine[0];
    if (lastStatus.reportedAt > 0) cells.push({ label: 'DU BIST DRAN', text: first ? `${mine.length} · ${clip(first.title, 30)}` : 'nichts offen' });
    return cells;
  });

  // Everything on this screen comes with the status; the frame only carries the title bar's figures.
  return () => undefined;
}
