/**
 * Pages that take turns, and the incident panel that overrides them.
 *
 * A wall nobody operates can still show more than one screenful: pages swipe to
 * the right, each staying as long as it has something to say. A page that
 * carries something pressing (a storm warning, bins due today) comes round
 * again after a few minutes instead of waiting for its turn. When something in the homelab goes wrong, the
 * incident panel rises from the bottom, covers the pages and stops the
 * rotation; once the problem is known and in someone's hands it steps back to
 * a reminder until the problem is gone.
 */

import type { WallIncident, WallMetricGroup } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { el, truncate } from './format';
import { guardTurn } from './guard';
import { following } from './rotation';
import { onChange, panel } from './ui';

export interface Page {
  element: HTMLElement;
  /** How long the page stays up, unless `dwell` decides. */
  seconds: number;
  /** Asked each time the page comes up: its stay in seconds for what it shows right now. */
  dwell?: () => number;
  /** True while the page shows something that should not be out of sight for long. */
  urgent?: () => boolean;
  /** The title bar's big word while the page is up. */
  title: string;
  /** The smaller line beside it. */
  subtitle: () => string;
  /** A page without content is skipped. */
  isEmpty: () => boolean;
  /** Called each time the page comes up, to start what should move on arrival. */
  shown?: () => void;
  /**
   * Called when the page gives way to another. Animations started from script belong stopped here: the
   * style sheet stops its own on a page nobody sees, but one started with animate() runs on, and off screen
   * it cannot be handed to the compositor, so it keeps the page working at every refresh of the screen.
   */
  hidden?: () => void;
}

export interface PageInfo {
  title: string;
  subtitle: string;
  /** Position among the pages as they were handed to the deck, from 0. */
  at: number;
  /** Position among the pages that have content, from 0. */
  index: number;
  count: number;
  seconds: number;
}

export interface DeckEvents {
  /** A page came up (`fresh`), or the subtitle of the page that is up changed. */
  page(info: PageInfo, fresh: boolean): void;
  /** The rotation stopped (an incident holds the screen) or runs again. */
  held(paused: boolean): void;
}

export interface Deck {
  /** Stop on the current page (incident mode) or resume. */
  hold(paused: boolean): void;
  /** Refresh the title bar's subtitle for the page that is up. */
  refresh(): void;
}

const SWIPE_MS = 900;
const SHORTEST_STAY_S = 15;
const LONGEST_STAY_S = 600;

export function createDeck(host: HTMLElement, pages: Page[], events: DeckEvents): Deck {
  host.classList.add('lz-deck');
  for (const page of pages) {
    page.element.classList.add('lz-page');
    host.append(page.element);
  }
  // A streak of light runs ahead of the page that comes in.
  const streak = el('div', 'lz-deck-streak');
  host.append(streak);
  let current = -1;
  // Where the regular order stands; a pressing page shown out of turn does not move it.
  let cursor = 0;
  // The stay the page that is up was given when it came up.
  let stay = 120;
  const shownAt: number[] = pages.map(() => 0);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let paused = false;

  const info = (): PageInfo | null => {
    const page = pages[current];
    if (!page) return null;
    // A page may stand in the order twice; the marks in the title bar count it once.
    const live = [...new Set(pages)].filter((entry) => entry === page || !entry.isEmpty());
    return { title: page.title, subtitle: page.subtitle(), at: current, index: live.indexOf(page), count: live.length, seconds: stay };
  };
  const announce = (fresh: boolean): void => {
    const now = info();
    if (now) events.page(now, fresh);
  };

  const show = (index: number): void => {
    const next = pages[index];
    if (!next || index === current) return;
    const previous = pages[current];
    // The new page waits on the left, then both move right together.
    next.element.classList.remove('leave');
    next.element.classList.add('enter');
    void next.element.offsetWidth;
    next.element.classList.add('current');
    next.element.classList.remove('enter');
    if (previous) {
      previous.element.classList.add('leave');
      previous.hidden?.();
      previous.element.classList.remove('current');
      setTimeout(() => previous.element.classList.remove('leave'), SWIPE_MS + 100);
      streak.animate(
        [{ transform: 'translateX(-200px)' }, { transform: `translateX(${host.clientWidth + 200}px)` }],
        { duration: SWIPE_MS, easing: 'cubic-bezier(0.3, 0.85, 0.25, 1)' },
      );
      guardTurn();
    }
    current = index;
    stay = Math.min(LONGEST_STAY_S, Math.max(SHORTEST_STAY_S, Math.round(next.dwell?.() ?? next.seconds)));
    shownAt[index] = Date.now();
    announce(true);
    next.shown?.();
  };

  /** The page to show next, by the rule in rotation.ts. */
  const upNext = (): number => {
    const choice = following(pages.map((page, index) => ({ empty: page.isEmpty(), urgent: page.urgent?.() === true, shownAt: shownAt[index] ?? 0 })), current, cursor, Date.now());
    cursor = choice.cursor;
    return choice.index;
  };

  const schedule = (): void => {
    if (timer !== null) clearTimeout(timer);
    if (paused) return;
    timer = setTimeout(() => {
      show(upNext());
      schedule();
    }, stay * 1000);
  };

  // ?start=2 opens on the third page, to look at one without waiting for its turn.
  const start = Number(new URLSearchParams(window.location.search).get('start')) || 0;
  cursor = start > 0 && start < pages.length ? start : 0;
  show(cursor);
  schedule();
  return {
    hold: (value) => {
      if (value === paused) return;
      paused = value;
      schedule();
      events.held(paused);
      // Released, the page gets its full time again.
      if (!paused) announce(true);
    },
    refresh: () => announce(false),
  };
}

// ── Metrics page ────────────────────────────────────────────────────────────

/** Panels of figures with bars, one panel per group the homelab reports. */
export function renderMetrics(root: HTMLElement, groups: WallMetricGroup[]): void {
  root.style.setProperty('--columns', String(Math.min(2, Math.max(1, groups.length))));
  root.replaceChildren(...groups.map((group, index) => {
    const box = panel(group.title, 'lz-metrics', ['', 'green', 'violet', 'amber'][index % 4]);
    box.body.append(...group.items.map((item) => {
      const row = el('div', 'lz-metric');
      row.dataset.state = item.state;
      row.append(el('span', 'lz-metric-label', truncate(item.label, 26)));
      if (item.bar >= 0) {
        const bar = el('span', 'lz-metric-bar');
        const fill = el('i');
        fill.style.width = `${Math.round(Math.max(0.02, item.bar) * 100)}%`;
        bar.append(fill);
        row.append(bar);
      } else {
        row.append(el('span'));
      }
      row.append(el('span', 'lz-metric-value', item.value));
      return row;
    }));
    return box.root;
  }));
}

export function metricsPage(seconds: number, title: string, subtitle: string, pick: (groups: WallMetricGroup[]) => WallMetricGroup[]): Page & { update(groups: WallMetricGroup[]): void } {
  const element = el('div', 'lz-metrics-page');
  let shown: WallMetricGroup[] = [];
  const render = onChange<WallMetricGroup[]>((groups) => renderMetrics(element, groups));
  return {
    element,
    seconds,
    title,
    subtitle: () => subtitle,
    isEmpty: () => shown.length === 0,
    update: (groups) => {
      shown = pick(groups);
      render(shown);
    },
  };
}

/** The groups whose titles start with one of `names`, in that order. */
export function groupsNamed(groups: WallMetricGroup[], names: readonly string[]): WallMetricGroup[] {
  return names.flatMap((name) => groups.filter((group) => group.title.startsWith(name)));
}

// ── Incident panel ──────────────────────────────────────────────────────────

function duration(since: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - since) / 60_000));
  if (minutes < 1) return 'SEIT EBEN';
  if (minutes < 90) return `SEIT ${minutes} MIN`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `SEIT ${hours} H` : `SEIT ${Math.round(hours / 24)} T`;
}

const MAX_SHOWN = 4;

export interface IncidentPanelOptions {
  /** The panel covers the host (true) or has freed it: hold or release what runs underneath. */
  onCover: (covered: boolean) => void;
  /** How many incidents are open and how bad the worst is, for the title bar. */
  onOpen: (count: number, severity: WallIncident['severity']) => void;
  /** What the top line says while a fresh outage holds the screen. */
  acuteNote: string;
}

const REMIND_EVERY_MS = 5 * 60_000;
const REMIND_FOR_MS = 30_000;
const PANEL_TICK_MS = 5_000;

/**
 * The incident panel. Only an outage raises it; warnings are a note in the
 * title bar and ride along in the list when it is up. It covers `host` from
 * the bottom while an outage is acute. An outage that is in someone's hands no
 * longer holds the screen: the panel then rises for half a minute every five
 * minutes, on the wall clock so that all screens rise together, until the
 * outage is gone. Returns the function that takes the current list.
 */
export function createIncidentPanel(host: HTMLElement, options: IncidentPanelOptions): (incidents: WallIncident[]) => void {
  const box = el('section', 'lz-alarm');
  const head = el('header', 'lz-alarm-head');
  const count = el('span', 'lz-alarm-count');
  const note = el('span', 'lz-alarm-note');
  head.append(el('i'), el('span', 'lz-alarm-title', 'STÖRUNG'), count, note);
  const list = el('div', 'lz-alarm-list');
  box.append(head, list);
  host.append(box);

  let open: WallIncident[] = [];
  let covered = false;
  let drawn = '';
  const draw = (now: number, acute: boolean): void => {
    // Rebuild only when something a reader can see has changed.
    const signature = JSON.stringify([acute, open.map((incident) => [incident.id, incident.severity, incident.owner, incident.title, incident.detail, duration(incident.since, now)])]);
    if (signature === drawn) return;
    drawn = signature;
    note.textContent = acute ? options.acuteNote : 'NOCH OFFEN · ERINNERUNG ALLE 5 MIN';
    count.textContent = open.length === 1 ? '1 AKTIV' : `${open.length} AKTIV`;
    box.dataset.severity = open.some((incident) => incident.severity === 'crit') ? 'crit' : 'warn';
    // One or two incidents get the whole panel and larger type.
    list.dataset.count = String(Math.min(open.length, MAX_SHOWN));
    list.replaceChildren(...open.slice(0, MAX_SHOWN).map((incident) => {
      const row = el('article', 'lz-alarm-row');
      row.dataset.severity = incident.severity;
      const text = el('div', 'lz-alarm-text');
      text.append(el('div', 'lz-alarm-what', truncate(incident.title, 62)), el('div', 'lz-alarm-detail', truncate(incident.detail, 96)));
      const owner = el('div', 'lz-alarm-owner');
      owner.dataset.taken = incident.owner ? 'yes' : 'no';
      owner.append(el('span', '', incident.owner ? 'BEARBEITET VON' : 'BEARBEITER'), el('b', '', incident.owner ? truncate(incident.owner.toUpperCase(), 28) : 'NOCH NIEMAND'));
      row.append(el('i'), text, el('div', 'lz-alarm-since', duration(incident.since, now)), owner);
      return row;
    }));
    if (open.length > MAX_SHOWN) list.append(el('div', 'lz-alarm-more', `+ ${open.length - MAX_SHOWN} WEITERE`));
    alignToBeat();
  };

  const update = (): void => {
    const now = Date.now();
    const raises = open.some((incident) => incident.severity === 'crit');
    const acute = open.some((incident) => incident.acute);
    const up = acute || (raises && now % REMIND_EVERY_MS < REMIND_FOR_MS);
    if (up) draw(now, acute);
    box.classList.toggle('on', up);
    if (up !== covered) {
      covered = up;
      options.onCover(up);
    }
  };
  // Starts and ends the reminders and lets the durations count up.
  setInterval(update, PANEL_TICK_MS);

  return onChange<WallIncident[]>((incidents) => {
    open = incidents;
    options.onOpen(open.length, open.some((incident) => incident.severity === 'crit') ? 'crit' : 'warn');
    update();
  });
}

/**
 * Sample incidents drawn on this screen only, to look at each state without a
 * real fault: `?demo=incident` a fresh outage (panel up), `?demo=open` the same
 * outage once it is in someone's hands (note in the title bar, panel at the
 * five-minute marks), `?demo=hint` a warning alone (note only).
 */
export function demoIncidents(): WallIncident[] | null {
  const kind = new URLSearchParams(window.location.search).get('demo');
  if (kind !== 'incident' && kind !== 'open' && kind !== 'hint') return null;
  const now = Date.now();
  const outage: WallIncident = { id: 'demo-1', title: 'DEMO · CHARLIE ist nicht erreichbar', detail: 'Unraid .12 antwortet auf keinem Port', since: now - 7 * 60_000, severity: 'crit', owner: 'Atlas · untersucht', acute: kind === 'incident' };
  const hint: WallIncident = { id: 'demo-2', title: 'DEMO · ALPHA: Container fehlen', detail: 'laufend/erwartet 23/25', since: now - 3 * 60_000, severity: 'warn', owner: 'Atlas · Container-Wächter', acute: false };
  return kind === 'hint' ? [hint] : [outage, hint];
}
