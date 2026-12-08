/**
 * The house itself. The instrument is the air where the desk stands: the
 * monitor there measures particulate matter, humidity and temperature, and the
 * arc says whether it is time to open a window. Beside it the doors and
 * windows that have a contact, the bell and the alarm system, the lights, and
 * below a tile for every room with a thermometer.
 *
 * Only fresh, believable values are shown as values. A thermometer that
 * reports frost in a heated stairwell is named as broken, one that does not
 * answer as unreachable: that is what there is to do about it.
 */

import type { WallHouse, WallStatus } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { clip, el, formatNumber, signed } from './format';
import { drawn, fact, field, rise } from './parts';
import { CALM_GRID_MS, DAY_MS, clockTime, dateOf, dayLabel, type StatusPage } from './times';
import { onChange, svg } from './ui';

// Particulate matter (PM2.5) in µg/m³: up to here the air is good, up to here acceptable; the arc ends at the last.
const PM_GOOD = 15;
const PM_FAIR = 35;
const PM_FULL = 150;
// Relative humidity a room should stay within.
const DRY_PCT = 30;
const DAMP_PCT = 65;
// A heated house: outside these, a thermometer indoors is broken rather than right.
const ROOM_MIN_C = 3;
const ROOM_MAX_C = 40;
const COLD_ROOM_C = 14;
// The air monitor reports every ten minutes; after this long without a report its last figure says nothing (as the reporter holds it).
const AIR_STALE_MS = 25 * 60_000;
// A window that has reported open for longer than this is a contact to look at, not an open window; the same span as the list uses.
const OPEN_NEWS_MS = DAY_MS;
// A battery empty for longer than this is a device nobody uses.
const FLAT_NEWS_MS = 14 * DAY_MS;

const ALARM_WORD: Record<string, string> = {
  disarmed: 'unscharf', armed_home: 'scharf · zu Hause', armed_away: 'scharf · abwesend', armed_night: 'scharf · Nacht',
  triggered: 'AUSGELÖST', arming: 'wird scharf', pending: 'wartet',
};

interface Verdict { word: string; tone: 'green' | 'amber' | 'red'; color: string; air: boolean }

function airVerdict(pm: number): Verdict {
  if (pm < 0) return { word: 'UNBEKANNT', tone: 'amber', color: '#3d6276', air: false };
  if (pm <= PM_GOOD) return { word: 'GUT', tone: 'green', color: '#45e594', air: false };
  if (pm <= PM_FAIR) return { word: 'MÄSSIG', tone: 'amber', color: '#ffb648', air: false };
  return { word: 'HOCH', tone: 'red', color: '#ff4b5c', air: true };
}

/** "gestern 18:22", "heute 08:04", "FR 04.12. 18:22" */
function lastTime(at: number, now: number): string {
  const days = Math.round((Date.parse(`${dateOf(now)}T00:00:00Z`) - Date.parse(`${dateOf(at)}T00:00:00Z`)) / DAY_MS);
  return `${days === 0 ? 'heute' : days === 1 ? 'gestern' : dayLabel(dateOf(at))} ${clockTime(at)}`;
}

// The course of a room's day, in the units of its drawing.
const COURSE_W = 240;
const COURSE_H = 64;
// A course never spans less than this, so a room that holds its temperature draws a level line and not a mountain range.
const COURSE_MIN_SPAN_C = 3;

/** A room's temperature over the last 24 hours, with its lowest and highest below; nothing where the course is not known yet. */
function roomCourse(series: Array<number | null>, color: string, order: number): Element[] {
  const known = series.filter((value): value is number => value !== null);
  // Two hours of readings make a course; until then the tile says that it is being gathered.
  if (known.length < 4) return [el('div', 'lz-hs-gather', 'VERLAUF WIRD GESAMMELT')];
  const low = Math.min(...known);
  const high = Math.max(...known);
  const middle = (low + high) / 2;
  const span = Math.max(COURSE_MIN_SPAN_C, high - low) * 1.15;
  const x = (index: number): number => 2 + (index * (COURSE_W - 8)) / (series.length - 1);
  const y = (value: number): number => COURSE_H / 2 - ((value - middle) / span) * (COURSE_H - 8);
  const chart = svg('svg', { viewBox: `0 0 ${COURSE_W} ${COURSE_H}`, class: 'lz-hs-course', preserveAspectRatio: 'none' });
  // Marks at six-hour steps back from now.
  for (const hours of [18, 12, 6]) {
    const at = x(series.length - 1 - hours * 2);
    chart.append(svg('line', { x1: at.toFixed(1), x2: at.toFixed(1), y1: 0, y2: COURSE_H, stroke: '#143445', 'vector-effect': 'non-scaling-stroke' }));
  }
  let run: string[] = [];
  const flush = (): void => {
    if (run.length >= 2) chart.append(drawn(svg('polyline', { points: run.join(' '), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }), 500, order));
    run = [];
  };
  series.forEach((value, index) => {
    if (value === null) flush();
    else run.push(`${x(index).toFixed(1)},${y(value).toFixed(1)}`);
  });
  flush();
  const last = series[series.length - 1];
  if (typeof last === 'number') chart.append(svg('circle', { cx: x(series.length - 1).toFixed(1), cy: y(last).toFixed(1), r: 3, fill: '#fff' }));
  const legend = el('div', 'lz-hs-range');
  legend.append(el('i', '', '24 H'), el('u', '', `TIEF ${formatNumber(low, 1)}`), el('u', '', `HOCH ${formatNumber(high, 1)} °C`));
  return [chart, legend];
}

interface State { house: WallHouse | null; heldAt: number; slot: number }

export function housePage(seconds: number): StatusPage {
  const element = el('div', 'lz-hs');
  let filled = false;
  let attention = false;

  const render = onChange<State>(({ house, heldAt }) => {
    const now = Date.now();
    filled = house !== null;
    attention = false;
    if (!house) {
      element.replaceChildren();
      return;
    }
    // A report stored before these parts existed has none of them.
    const rooms = house.rooms ?? [];
    const contacts = house.contacts ?? [];
    const batteries = house.batteries ?? [];
    const studio = rooms.find((room) => room.name === 'Studio')?.temp ?? null;
    // A monitor that has stopped reporting keeps its last figure in Home Assistant: then the air is unknown, and the page says since when.
    const airSilent = (house.pmAt ?? 0) > 0 && now - (house.pmAt ?? 0) > AIR_STALE_MS;
    const pm = typeof house.pm === 'number' && !airSilent ? house.pm : -1;
    const verdict = airVerdict(pm);
    const dry = house.humidity >= 0 && house.humidity < DRY_PCT;
    const damp = house.humidity > DAMP_PCT;
    // "Air it" is said here when the list says it: after ten minutes above the mark, not at the first high reading.
    const airIt = house.airHigh ?? verdict.air;
    if (airIt) attention = true;

    // ── Top: the air, the doors, the lights.
    const top = el('div', 'lz-hs-top');
    const air = field('LUFT IM STUDIO', verdict.tone, 'lz-hs-airfield');
    air.note(heldAt > 0 ? `STAND ${clockTime(heldAt)}` : 'HIER SITZT DU');
    element.classList.toggle('held', heldAt > 0);
    const dial = el('div', 'lz-hs-air');
    const around = 2 * Math.PI * 78 * 0.75;
    const chart = svg('svg', { viewBox: '0 0 220 200' });
    chart.append(
      svg('circle', { cx: 110, cy: 108, r: 78, fill: 'none', stroke: '#143445', 'stroke-width': 14, 'stroke-dasharray': `${around.toFixed(1)} 600`, transform: 'rotate(135 110 108)' }),
      svg('circle', { cx: 110, cy: 108, r: 92, fill: 'none', stroke: '#1f5670', 'stroke-dasharray': '2 6' }),
    );
    if (pm >= 0) chart.append(drawn(svg('circle', { cx: 110, cy: 108, r: 78, fill: 'none', stroke: verdict.color, 'stroke-width': 14, transform: 'rotate(135 110 108)' }), around * Math.min(1, Math.max(0.02, pm / PM_FULL)), 2));
    const number = el('div', 'lz-hs-num');
    number.dataset.tone = verdict.tone;
    number.append(el('b', '', pm >= 0 ? formatNumber(pm, 0) : '—'), el('span', '', 'µg/m³ FEINSTAUB'), el('em', '', airSilent ? `STUMM SEIT ${clockTime(house.pmAt ?? 0)}` : verdict.word));
    dial.append(chart, number);
    const facts = el('div', 'lz-hs-facts');
    if (studio !== null) facts.append(fact('TEMPERATUR', `${formatNumber(studio, 1)} °C`));
    if (house.humidity >= 0) facts.append(fact('FEUCHTE', `${formatNumber(house.humidity, 0)} %${dry ? ' · trocken' : damp ? ' · feucht' : ''}`, dry || damp ? 'warn' : ''));
    if (typeof house.iaq === 'number' && house.iaq >= 0) facts.append(fact('LUFTGÜTE-ZAHL', formatNumber(house.iaq, 0)));
    facts.append(fact('LÜFTEN', airIt ? 'ja, jetzt' : pm < 0 ? 'unbekannt' : verdict.air ? 'erst ab 10 min hoch' : 'nicht nötig', airIt ? 'warn' : pm >= 0 && !verdict.air ? 'ok' : ''));
    air.body.append(dial, facts);

    // A window that has said "open" for days in winter is a contact that has stopped working: named as that, and not counted as open.
    const stuck = (contact: WallHouse['contacts'][number]): boolean => contact.open && contact.kind === 'window' && !(contact.since > 0 && now - contact.since < OPEN_NEWS_MS);
    const openOnes = contacts.filter((contact) => contact.open && !stuck(contact));
    const stuckOnes = contacts.filter(stuck);
    const doors = field('TÜREN · FENSTER', openOnes.some((contact) => contact.kind === 'window') ? 'amber' : '');
    doors.note(contacts.length === 0 ? '' : `${openOnes.length === 0 ? 'ALLE ZU' : `${openOnes.length} OFFEN`}${stuckOnes.length > 0 ? ` · ${stuckOnes.length} UNKLAR` : ''}`);
    const list = el('div', 'lz-hs-contacts');
    list.append(...contacts.map((contact) => {
      const row = el('div');
      row.dataset.state = stuck(contact) ? 'stuck' : contact.open ? (contact.kind === 'window' ? 'warn' : 'open') : 'shut';
      // The date without its weekday, so the line stays one line.
      const since = contact.open && contact.since > 0 && now - contact.since > DAY_MS ? ` · SEIT ${dayLabel(dateOf(contact.since)).split(' ').pop() ?? ''}` : '';
      row.append(el('span', '', contact.name.toUpperCase()), el('b', '', stuck(contact) ? `FÜHLER PRÜFEN${since.replace('SEIT ', '') || ' · SEIT TAGEN'}` : contact.open ? `OFFEN${since}` : 'zu'));
      return row;
    }));
    doors.body.append(list);
    if (house.bellAt > 0) doors.body.append(fact('ZULETZT GEKLINGELT', lastTime(house.bellAt, now)));
    if (house.alarm) doors.body.append(fact('ALARMANLAGE', ALARM_WORD[house.alarm] ?? house.alarm, house.alarm === 'triggered' ? 'down' : ''));
    if (house.alarm === 'triggered') attention = true;

    const things = field('GERÄTE', 'violet');
    things.note('IM HAUS');
    if (house.lights) {
      const lit = el('div', 'lz-bign');
      lit.append(el('b', '', formatNumber(house.lights.on, 0)), el('span', '', house.lights.on === 1 ? 'LAMPE AN' : 'LAMPEN AN'));
      things.body.append(lit);
    }
    // Nearly empty or empty since a few days wants a new battery; empty for weeks is a device nobody uses, said in one figure.
    const flat = batteries.filter((battery) => battery.since > 0 && now - battery.since < FLAT_NEWS_MS);
    const dead = batteries.length - flat.length;
    if (flat.length > 0) attention = true;
    things.body.append(fact('BATTERIE WECHSELN', flat.length === 0 ? 'keine' : clip(flat.map((battery) => battery.name).join(', '), 40), flat.length === 0 ? 'ok' : 'warn'));
    if (dead > 0) things.body.append(fact('SCHWACH, NICHT NEU GEFALLEN', dead === 1 ? '1 Gerät' : `${dead} Geräte`));
    if (house.updates > 0) things.body.append(fact('UPDATES OFFEN', String(house.updates)));
    top.append(rise(air.root, 0), rise(doors.root, 2), rise(things.root, 4));

    // ── Below: the rooms.
    // A tile for every room with a value one can believe; the thermometers without one are named in a line, not given a tile each.
    const believable = (temp: number | null): temp is number => temp !== null && temp >= ROOM_MIN_C && temp <= ROOM_MAX_C;
    const measured = rooms.filter((room) => believable(room.temp));
    const silent = rooms.filter((room) => !believable(room.temp));
    const board = field('RÄUME', '', 'lz-hs-rooms');
    board.note(`${measured.length} MIT WERT${silent.length > 0 ? ` · ${silent.length} FÜHLER OHNE` : ''}`);
    const tiles = el('div', 'lz-hs-tiles');
    tiles.style.setProperty('--n', String(Math.max(1, Math.min(8, measured.length))));
    tiles.append(...measured.slice(0, 8).map((room, index) => {
      const tile = rise(el('div', 'lz-hs-room'), index + 6);
      let note = '';
      if (room.temp === null) {
        note = '';
      } else if (room.temp < COLD_ROOM_C) {
        tile.dataset.state = 'warn';
        note = 'kalt';
      } else if (room.name === 'Studio') {
        note = airIt ? 'Feinstaub hoch' : dry ? 'Luft trocken' : pm >= 0 && !verdict.air ? 'Luft gut' : '';
      } else if (room.name === 'Küche' && house.fridge !== null && house.freezer !== null) {
        note = `Kühlschrank ${signed(house.fridge)} / ${signed(house.freezer)} °C`;
      }
      // Humidity where the room has a sensor for it; a room's own note comes first.
      const dryRoom = room.hum !== undefined && room.hum < DRY_PCT;
      const wet = room.hum !== undefined ? `Feuchte ${formatNumber(room.hum, 0)} %${dryRoom ? ' · trocken' : room.hum > DAMP_PCT ? ' · feucht' : ''}` : '';
      tile.append(
        el('span', '', room.name.toUpperCase()),
        el('b', '', room.temp === null ? '—' : `${formatNumber(room.temp, 1)} °C`),
        el('em', '', [note, wet].filter(Boolean).join(' · ')),
        ...roomCourse(room.series ?? [], tile.dataset.state === 'warn' ? '#ffb648' : '#62d9ff', index + 7),
      );
      return tile;
    }));
    board.body.append(tiles);
    if (silent.length > 0) {
      // What each of them says: nothing at all, or a figure no heated house has.
      const line = el('div', 'lz-hs-silent');
      line.append(el('span', '', 'FÜHLER OHNE WERT'), ...silent.map((room) => el('b', '', `${room.name} · ${room.temp === null ? 'stumm' : `meldet ${signed(room.temp)} °C`}`)));
      board.body.append(line);
    }

    element.replaceChildren(top, rise(board.root, 5));
    alignToBeat(element, CALM_GRID_MS);
  });

  return {
    element,
    seconds,
    dwell: () => (attention ? seconds * 1.4 : seconds),
    title: 'HAUS',
    subtitle: () => 'LUFT · TÜREN · LICHT · RÄUME',
    isEmpty: () => !filled,
    shown: () => alignToBeat(element, CALM_GRID_MS),
    // "gestern 18:22" turns into a date at midnight.
    update: (status: WallStatus) => render({ house: status.house, heldAt: status.held?.house ?? 0, slot: Math.floor(Date.now() / 3_600_000) }),
  };
}
