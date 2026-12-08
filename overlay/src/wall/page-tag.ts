/**
 * The day on one page. Its instrument is the arc of the day from midnight to
 * midnight: daylight, what has passed, the official warnings as bands, rain
 * and snow hour by hour, the temperature along the hours, and the day's
 * appointments as numbered marks. Under it what the household has to think
 * of, and the days after.
 *
 * Appointments, tasks and the watch's figures are personal: they come only
 * while they are not switched off (status.personal), and without them the
 * page fills with bins, deadlines and holidays alone.
 */

import { BINS_GONE_HOUR, type WallAgenda, type WallPersonal, type WallStatus, type WallWarning, type WallWeather } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { clip, el, formatNumber, signed } from './format';
import { SKY_WORD, ageNote, drawn, field, fuse, pair, polar, rise, sky, skySign, spoke, svgText, type Field } from './parts';
import { CALM_GRID_MS, HOUR_MS, clockTime, dateOf, dayLabel, daysUntil, hourOfDay, longDate, moonPhase, weekOfYear, weekdayOf, type StatusPage } from './times';
import { onChange, svg } from './ui';

// ── Words ───────────────────────────────────────────────────────────────────

const WEATHER_WORD: Array<[upTo: number, word: string]> = [
  [0, 'KLAR'], [1, 'HEITER'], [2, 'WOLKIG'], [3, 'BEDECKT'], [48, 'NEBEL'], [55, 'NIESEL'], [57, 'GEFRIERENDER NIESEL'],
  [65, 'REGEN'], [67, 'GEFRIERENDER REGEN'], [75, 'SCHNEE'], [77, 'SCHNEEGRIESEL'], [82, 'SCHAUER'], [86, 'SCHNEESCHAUER'],
  [95, 'GEWITTER'], [99, 'GEWITTER MIT HAGEL'],
];

function weatherWord(code: number): string {
  return WEATHER_WORD.find(([upTo]) => code <= upTo)?.[1] ?? '';
}


const BIN: Record<string, [name: string, tone: string]> = {
  Papiertonne: ['PAPIER', 'paper'],
  Biotonne: ['BIO', 'bio'],
  Restmüll: ['RESTMÜLL', 'rest'],
  'Gelber Sack': ['GELBER SACK', 'yellow'],
};

function binChip(bin: string, small: boolean): HTMLElement {
  const [name, tone] = BIN[bin] ?? [bin.toUpperCase(), 'rest'];
  const chip = el('span', small ? 'lz-chip sm' : 'lz-chip', name);
  chip.dataset.bin = tone;
  return chip;
}

/**
 * What a deadline is about, from the name Paperless gave the letter:
 * "Fristbenachrichtigung Kfz-Versicherung - Beitrag fällig am 01.03.2027"
 * says "Kfz-Versicherung: Beitrag fällig"; the date stands beside it anyway.
 */
function deadlineText(title: string): string {
  return title.replace(/^Fristbenachrichtigung\s+/i, '').replace(/\s+am\s+\d{1,2}\.\d{1,2}\.\d{2,4}\s*$/, '').replace(/\s+-\s+/, ': ');
}

const SEVERITY_RANK = ['minor', 'moderate', 'severe', 'extreme'];

/** "Amtliche WARNUNG vor LEICHTEM SCHNEEFALL" -> "SCHNEEFALL"; an announcement says so. */
function warningWord(headline: string): string {
  const what = (/ vor (.+)$/i.exec(headline)?.[1] ?? headline).trim().split(/\s+/).pop() ?? '';
  return `${what.toUpperCase()}${/vorab/i.test(headline) ? ' VORAB' : ''}`;
}

// ── The arc of the day ──────────────────────────────────────────────────────

const R = 336;
// Midnight to midnight across the top of a circle whose centre lies below the field.
const DAY = polar(401, 408, R, 203, 337);
// Hours of rain or snow reach inwards from this radius; the wettest hour of the day reaches PRECIP_REACH further.
// The three lanes of warnings end at R - 29: the bars keep clear of them.
const PRECIP_R = R - 45;
const PRECIP_REACH = 29;
const MAX_BANDS = 3;
const MAX_PINS = 5;

interface Band { from: number; to: number; severe: boolean; word: string }
type Event = WallPersonal['events'][number];

interface DayView {
  /** Today's hours by their number, 0 to 23, and tomorrow's first as 24. */
  hours: Map<number, WallWeather['hourly'][number]>;
  bands: Band[];
  /** Today's appointments with a time, in their order: the numbered marks. */
  pins: Event[];
}

function dayView(weather: WallWeather | null, warnings: WallWarning[], mine: WallPersonal | null, now: number): DayView {
  const today = dateOf(now);
  // To the minute: with the seconds left in, a warning that ends at noon would end at 11:59.
  const minute = Math.floor(now / 60_000) * 60_000;
  const midnight = minute - hourOfDay(minute) * HOUR_MS;
  const hours = new Map<number, WallWeather['hourly'][number]>();
  for (const hour of weather?.hourly ?? []) {
    const index = Math.round((hour.at - midnight) / HOUR_MS);
    if (index >= 0 && index <= 24) hours.set(index, hour);
  }
  const bands = warnings
    .map((warning): Band => ({
      from: Math.max(0, (warning.from - midnight) / HOUR_MS),
      to: Math.min(24, warning.until > 0 ? (warning.until - midnight) / HOUR_MS : 24),
      severe: SEVERITY_RANK.indexOf(warning.severity) >= 2,
      word: warningWord(warning.headline),
    }))
    .filter((band) => band.to - band.from > 0.2)
    .sort((a, b) => Number(b.severe) - Number(a.severe) || a.from - b.from)
    .slice(0, MAX_BANDS);
  const pins = (mine?.events ?? []).filter((event) => !event.allDay && dateOf(event.at) === today).sort((a, b) => a.at - b.at).slice(0, MAX_PINS);
  return { hours, bands, pins };
}

/** The hour a band begins or ends, as the legend names it: "12" or "12:30". */
function bandHour(hour: number): string {
  const whole = Math.floor(hour + 1e-6);
  const minutes = Math.round((hour - whole) * 60);
  return minutes === 0 ? String(whole) : `${whole}:${minutes < 10 ? '0' : ''}${minutes}`;
}

function bandLabel(band: Band, nowHour: number): string {
  if (band.from > nowHour) return `${band.word} AB ${bandHour(band.from)}`;
  return band.to < 24 ? `${band.word} BIS ${bandHour(band.to)}` : band.word;
}

function dial(view: DayView, weather: WallWeather | null, nowHour: number): SVGSVGElement {
  const chart = svg('svg', { viewBox: '0 0 802 286' });
  const at = (hour: number): number => hour / 24;
  const defs = svg('defs', {});
  const sun = svg('linearGradient', { id: 'lz-tag-sun', x1: 0, x2: 1 });
  sun.append(svg('stop', { offset: 0, 'stop-color': '#ff8438' }), svg('stop', { offset: 0.5, 'stop-color': '#ffd27a' }), svg('stop', { offset: 1, 'stop-color': '#ff8438' }));
  defs.append(sun);
  chart.append(
    defs,
    // The horizon, and a faint outer ring that the appointment marks stand on.
    svg('line', { x1: 40, y1: 277, x2: 762, y2: 277, stroke: '#1f5670', 'stroke-width': 1 }),
    svg('path', { d: 'M40 271v12M762 271v12', stroke: '#3d6276', 'stroke-width': 1.5 }),
    svg('path', { d: DAY.arc(0, 1, R + 84), fill: 'none', stroke: '#1f5670', 'stroke-width': 1, 'stroke-dasharray': '2 7', opacity: 0.7 }),
    // The track of the day.
    svg('path', { d: DAY.arc(0, 1), fill: 'none', stroke: '#143445', 'stroke-width': 9, opacity: 0.55 }),
    drawn(svg('path', { d: DAY.arc(0, 1), fill: 'none', stroke: '#3d6276', 'stroke-width': 2 }), DAY.length(0, 1)),
  );

  // Daylight: the stretch between sunrise and sunset.
  const rises = weather && weather.sunrise > 0 ? hourOfDay(weather.sunrise) : -1;
  const sets = weather && weather.sunset > 0 ? hourOfDay(weather.sunset) : -1;
  if (rises >= 0 && sets > rises) {
    chart.append(
      svg('path', { d: DAY.arc(at(rises), at(sets)), fill: 'none', stroke: '#ffb648', 'stroke-width': 11, opacity: 0.16 }),
      drawn(svg('path', { d: DAY.arc(at(rises), at(sets)), fill: 'none', stroke: 'url(#lz-tag-sun)', 'stroke-width': 4 }), DAY.length(at(rises), at(sets)), 6),
    );
  }
  // What of the day has passed.
  chart.append(drawn(svg('path', { d: DAY.arc(0, at(nowHour)), fill: 'none', stroke: '#62d9ff', 'stroke-width': 2, opacity: 0.9 }), DAY.length(0, at(nowHour)), 2));

  // Hours along the outside, every third with its number and the temperature of that hour.
  const sunMarks: Array<[hour: number, label: string]> = rises >= 0 && sets > rises
    ? [[rises, `▲ ${clockTime(weather?.sunrise ?? 0)}`], [sets, `▼ ${clockTime(weather?.sunset ?? 0)}`]]
    : [];
  for (let hour = 0; hour <= 24; hour += 1) {
    const major = hour % 3 === 0;
    chart.append(spoke(DAY, at(hour), R + 5, R + (major ? 13 : 9), { stroke: major ? '#7fa9bb' : '#3d6276', 'stroke-width': major ? 1.5 : 1 }));
    if (!major) continue;
    // Where sunrise or sunset is written, the hour's number steps aside; its temperature stays.
    if (!sunMarks.some(([mark]) => Math.abs(mark - hour) < 1.15)) {
      const [x, y] = DAY.point(at(hour), R + 23);
      chart.append(svgText(hour < 10 ? `0${hour}` : String(hour), x, y + 4, 'lz-tag-hour'));
    }
    const temp = view.hours.get(hour)?.temp;
    if (temp !== undefined) {
      const [x, y] = DAY.point(at(hour), R + 38);
      chart.append(svgText(`${signed(temp)}°`, x, y + 4, 'lz-tag-temp'));
    }
  }
  for (const [hour, label] of sunMarks) {
    const [x, y] = DAY.point(at(hour), R + 23);
    chart.append(svgText(label, x, y + 4, 'lz-tag-sun'));
  }

  // Official warnings: bands on the inside of the track, the most severe outermost.
  view.bands.forEach((band, lane) => {
    const r = R - 10 - lane * 8;
    const path = svg('path', { d: DAY.arc(at(band.from), at(band.to), r), fill: 'none', stroke: band.severe ? '#ff4b5c' : '#ffb648', 'stroke-width': 5 });
    if (band.severe) chart.append(drawn(path, DAY.length(at(band.from), at(band.to), r), 8 + lane * 2));
    else {
      // A warning of the lower levels is dashed, so it reads as lighter even without its colour.
      path.setAttribute('stroke-dasharray', '4 4');
      chart.append(rise(path, 8 + lane * 2));
    }
  });

  // Rain and snow per hour: bars towards the centre, snow light, rain blue, what has fallen faded.
  const wettest = Math.max(0.8, ...[...view.hours.entries()].filter(([hour]) => hour < 24).map(([, hour]) => hour.rain));
  for (const [index, hour] of view.hours) {
    if (index >= 24 || hour.rain <= 0) continue;
    const reach = 5 + Math.min(1, hour.rain / wettest) * (PRECIP_REACH - 5);
    chart.append(spoke(DAY, at(index + 0.5), PRECIP_R, PRECIP_R - reach, { stroke: hour.snow ? '#dff4ff' : '#4da3ff', 'stroke-width': 13, opacity: index + 1 <= nowHour ? 0.35 : 0.9 }));
  }

  // Appointments: a numbered mark outside, a line to the track. Two close together stand at different heights.
  let before = -9;
  let low = false;
  view.pins.forEach((event, index) => {
    const hour = hourOfDay(event.at);
    low = hour - before < 0.75 ? !low : false;
    before = hour;
    const r = R + (low ? 46 : 62);
    const [x, y] = DAY.point(at(hour), r);
    const mark = svg('g', { class: 'lz-tag-pin' });
    mark.append(
      svg('rect', { x: (x - 7.5).toFixed(1), y: (y - 7.5).toFixed(1), width: 15, height: 15, fill: '#ffb648', transform: `rotate(45 ${x.toFixed(1)} ${y.toFixed(1)})` }),
      svgText(String(index + 1), x, y + 4, ''),
    );
    // Where sunrise or sunset is written beside the track, the line leaves the words free: it is drawn up to them and on from above them.
    const style = { stroke: '#ffb648', 'stroke-width': 1.2, opacity: 0.8 };
    if (sunMarks.some(([sunHour]) => Math.abs(sunHour - hour) < 1.1)) chart.append(spoke(DAY, at(hour), R + 2, R + 13, style), spoke(DAY, at(hour), R + 33, r - 10, style), mark);
    else chart.append(spoke(DAY, at(hour), R + 2, r - 10, style), mark);
  });

  // Now.
  const [nx, ny] = DAY.point(at(nowHour));
  // The pointer comes from the middle and ends at the inner edge of the warnings' lanes, so it crosses none of them; a short tick continues it outside the track.
  const inner = view.bands.length > 0 ? R - 10 - (view.bands.length - 1) * 8 - 6 : R - 6;
  chart.append(
    spoke(DAY, at(nowHour), R - 60, inner, { stroke: '#ffffff', 'stroke-width': 1.4, opacity: 0.85 }),
    spoke(DAY, at(nowHour), R + 6, R + 16, { stroke: '#ffffff', 'stroke-width': 1.4, opacity: 0.85 }),
    svg('circle', { cx: nx.toFixed(1), cy: ny.toFixed(1), r: 5, fill: '#ffffff' }),
  );
  return chart;
}

// ── Lists under the arc ─────────────────────────────────────────────────────

// What a field under the arc holds: lines of a list, about 26 px each.
const LIST_LINES = 6;

interface Line { node: HTMLElement; lines: number }

/** As many rows as the field holds, and the lines they take; a row of two lines counts twice. */
function fitRows(rows: Line[], budget: number): { nodes: HTMLElement[]; used: number } {
  const nodes: HTMLElement[] = [];
  let used = 0;
  for (const row of rows) {
    if (used + row.lines > budget) break;
    used += row.lines;
    nodes.push(row.node);
  }
  return { nodes, used };
}

function eventRow(event: Event, pin: number): Line {
  const row = el('div', 'lz-row');
  if (pin > 0) {
    const mark = el('span', 'n');
    mark.append(el('b', '', String(pin)));
    row.append(mark);
  }
  // A short title has room for the name of its calendar; a long one gets the line to itself.
  const tag = event.title.length <= 16;
  const perLine = pin > 0 ? (tag ? 16 : 24) : (tag ? 20 : 27);
  const title = clip(event.title, perLine * 2);
  row.append(el('span', 't', event.allDay ? '·' : clockTime(event.at)), el('span', 'x', title));
  if (tag) row.append(el('span', 'k', event.calendar.toUpperCase()));
  return { node: row, lines: title.length > perLine ? 2 : 1 };
}

function taskRow(todo: WallPersonal['todos'][number]): Line {
  const row = el('div', 'lz-row');
  const title = clip(todo.title, 66);
  row.append(el('span', 'box'), el('span', 'x', title));
  return { node: row, lines: title.length > 33 ? 2 : 1 };
}

interface Household {
  pickups: WallAgenda['waste'];
  due: WallAgenda['deadlines'];
  dates: Array<{ name: string; from: string; to: string }>;
}

function household(agenda: WallAgenda | null, now: number): Household {
  return {
    pickups: (agenda?.waste ?? []).filter((entry) => daysUntil(entry.date, now) >= 0),
    // Paperless files every letter: two notices about the same thing on the same day are one deadline, the fuller title wins.
    due: (agenda?.deadlines ?? []).filter((entry, index, all) => !all.some((other, at) =>
      at !== index && other.date === entry.date && other.title.startsWith(entry.title) && (other.title.length > entry.title.length || at < index))),
    dates: [...(agenda?.breaks ?? []), ...(agenda?.holidays ?? [])].filter((entry) => daysUntil(entry.to, now) >= 0).sort((a, b) => a.from.localeCompare(b.from)),
  };
}

/** The next pickup as chips, and the ones after it as lines. */
function wasteBlock(pickups: WallAgenda['waste'], later: number, now: number): HTMLElement[] {
  const next = pickups[0];
  if (!next) return [el('div', 'lz-none', 'KEIN TERMIN BEKANNT')];
  const days = daysUntil(next.date, now);
  // In the morning of the day they are fetched; after that there is nothing left to do about them.
  const fetched = days === 0 && hourOfDay(now) >= BINS_GONE_HOUR;
  const chips = el('div', 'lz-chips');
  const when = el('span', 'lz-chip sm when', fetched ? 'HEUTE ABGEHOLT' : days === 0 ? 'HEUTE RAUS' : days === 1 ? 'MORGEN RAUS' : dayLabel(next.date));
  when.dataset.near = fetched ? 'done' : days <= 1 ? 'yes' : 'no';
  chips.append(when, ...next.bins.map((bin) => binChip(bin, false)));
  return [chips, ...pickups.slice(1, 1 + later).map((entry) => {
    const row = el('div', 'lz-kv');
    const bins = el('span', 'lz-chips sm');
    bins.append(...entry.bins.map((bin) => binChip(bin, true)));
    row.append(el('b', '', dayLabel(entry.date)), bins);
    return row;
  })];
}

function dueBlock(due: WallAgenda['deadlines'], max: number, now: number): HTMLElement[] {
  return due.slice(0, max).map((entry) => {
    const days = daysUntil(entry.date, now);
    const box = el('div', 'lz-dueby');
    box.dataset.near = days <= 0 ? 'now' : 'later';
    box.append(
      el('b', '', days < 0 ? `ÜBERFÄLLIG · ${dayLabel(entry.date)}` : days === 0 ? 'HEUTE FÄLLIG' : `FÄLLIG ${dayLabel(entry.date)} · IN ${days} T`),
      el('span', '', clip(deadlineText(entry.title), 62)),
    );
    return box;
  });
}

/** Breaks and holidays with how far away they are; the bar fills as the date comes closer over two months. */
function datesBlock(dates: Household['dates'], max: number, now: number, order: number): HTMLElement[] {
  return dates.slice(0, max).flatMap((entry) => {
    const days = daysUntil(entry.from, now);
    const row = pair(clip(entry.name.toUpperCase(), 24), days <= 0 ? `bis ${dayLabel(entry.to)}` : days === 1 ? 'morgen' : `in ${days} T`);
    row.classList.add('violet');
    return [row, fuse(days <= 0 ? 1 : 1 - days / 60, order)];
  });
}

// ── The page ────────────────────────────────────────────────────────────────

interface State {
  agenda: WallAgenda | null;
  mine: WallPersonal | null;
  weather: WallWeather | null;
  warnings: WallWarning[];
  /** Counts up every five minutes: the mark of the present moment moves along the arc. */
  slot: number;
}

function sleepText(minutes: number): string {
  return `${Math.floor(minutes / 60)} h ${String(Math.round(minutes % 60)).padStart(2, '0')}`;
}

const BODY_STALE_MS = 2 * HOUR_MS;

export function tagPage(seconds: number): StatusPage {
  const element = el('div', 'lz-tag');
  let filled = false;
  let pressingNow = false;
  let place = '';

  const render = onChange<State>((state) => {
    const now = Date.now();
    const nowHour = hourOfDay(now);
    const { agenda, mine, weather } = state;
    filled = agenda !== null || weather !== null;
    place = weather?.place ?? '';
    const view = dayView(weather, state.warnings, mine, now);
    const home = household(agenda, now);

    // What should not be out of sight for long: bins on their morning and the evening before, a deadline on its day, a storm.
    const pickup = home.pickups[0] ? daysUntil(home.pickups[0].date, now) : -1;
    pressingNow = (pickup === 0 && nowHour < 10) || (pickup === 1 && nowHour >= 16)
      || home.due.some((entry) => daysUntil(entry.date, now) === 0)
      || view.bands.some((band) => band.severe && band.from < nowHour + 6 && band.to > nowHour);

    // ── The arc with the weather of the moment in its middle.
    const dialBox = rise(el('div', 'lz-tag-dial'), 0);
    // The ring around the present moment steps on a layer of its own: as part of the drawing, each of its steps
    // had the whole arc drawn again.
    const ping = el('i', 'lz-tag-ping');
    const [pingX, pingY] = DAY.point(nowHour / 24);
    ping.style.left = `${pingX.toFixed(1)}px`;
    ping.style.top = `${pingY.toFixed(1)}px`;
    dialBox.append(dial(view, weather, nowHour), ping, el('i', 'lz-tag-sweep'));
    const today = [...view.hours.entries()].filter(([hour]) => hour < 24).map(([, hour]) => hour);
    const fallen = today.reduce((sum, hour) => sum + hour.rain, 0);
    const where = el('div', 'lz-tag-where');
    where.append(el('b', '', (weather?.place ?? '').toUpperCase()));
    if (weather) {
      where.append(
        el('span', '', `HEUTE ${signed(weather.min)} BIS ${signed(weather.max)} °C`),
        el('span', '', fallen >= 0.05 ? `NIEDERSCHLAG ${formatNumber(fallen, 1)} mm${today.some((hour) => hour.snow && hour.rain > 0) ? ' · SCHNEE' : ''}` : 'KEIN NIEDERSCHLAG'),
      );
    }
    const sky2 = el('div', 'lz-tag-moon');
    sky2.append(el('b', '', `MOND ${moonPhase(now)}`));
    if (weather && weather.sunset > weather.sunrise && weather.sunrise > 0) {
      const minutes = Math.round((weather.sunset - weather.sunrise) / 60_000);
      sky2.append(el('span', '', `TAGESLÄNGE ${Math.floor(minutes / 60)} H ${minutes % 60} MIN`));
    }
    dialBox.append(where, sky2);
    if (weather) {
      const nowBox = el('div', 'lz-tag-now');
      const sign = rise(el('div', 'lz-tag-sign'), 5);
      sign.append(skySign(sky(weather.code)));
      const figure = rise(el('div', 'lz-tag-figure'), 4);
      const big = el('div', 'lz-tag-big', signed(weather.temp));
      big.append(el('sup', '', '°'));
      figure.append(big, el('div', 'lz-tag-state', weatherWord(weather.code)));
      const facts = rise(el('div', 'lz-tag-facts'), 6);
      facts.append(el('span', '', 'GEFÜHLT'), el('b', '', `${signed(weather.feels)} °C`), el('span', '', 'WIND'), el('b', '', `${formatNumber(weather.wind, 0)} km/h`));
      nowBox.append(sign, figure, facts);
      dialBox.append(nowBox);
    }
    const legend = rise(el('div', 'lz-tag-legend'), 10);
    legend.append(...view.bands.map((band) => {
      const entry = el('span');
      const swatch = el('i', band.severe ? '' : 'dash');
      swatch.style.setProperty('--c', band.severe ? 'var(--red)' : 'var(--amber)');
      entry.append(swatch, bandLabel(band, nowHour));
      return entry;
    }));
    dialBox.append(legend);

    // ── Three fields: with the personal part, appointments and tasks beside the household; without it, the household alone.
    const cols = el('div', 'lz-tag-cols');
    const add = (made: Field, order: number, ...content: HTMLElement[]): void => {
      made.body.append(...content);
      cols.append(rise(made.root, order));
    };
    if (mine) {
      const day = dateOf(now);
      // Those with a time first: they are the numbered marks on the arc. The pickup of the bins stands in the household field.
      const listed = mine.events.filter((event) => !/^Müllabfuhr/i.test(event.title));
      const inOrder = (a: Event, b: Event): number => Number(a.allDay) - Number(b.allDay) || a.at - b.at;
      const todays = listed.filter((event) => dateOf(event.at) === day).sort(inOrder);
      const tomorrows = listed.filter((event) => daysUntil(dateOf(event.at), now) === 1).sort(inOrder);
      const dates = field('TERMINE', 'amber');
      dates.note(todays.length === 0 ? 'HEUTE KEINER' : `HEUTE ${todays.length}`);
      const first = fitRows(todays.map((event) => eventRow(event, view.pins.indexOf(event) + 1)), LIST_LINES);
      const rows = el('div', 'lz-rows');
      rows.append(...(first.nodes.length > 0 ? first.nodes : [el('div', 'lz-none', 'HEUTE NICHTS EINGETRAGEN')]));
      // Tomorrow fills what today leaves, under a heading that takes the room of a line.
      const left = LIST_LINES - Math.max(1, first.used);
      const second = fitRows(tomorrows.map((event) => eventRow(event, 0)), left - 1);
      const more = el('div', 'lz-rows tight');
      more.append(...second.nodes);
      // With room for one more line only, tomorrow is said in that line: its first appointment and how many follow.
      const next = tomorrows[0];
      const brief = el('div', 'lz-sublab one');
      brief.append('MORGEN', el('b', '', next ? `${next.allDay ? '' : `${clockTime(next.at)} `}${clip(next.title, 20)}${tomorrows.length > 1 ? ` · +${tomorrows.length - 1}` : ''}` : 'nichts eingetragen'));
      add(dates, 8, rows, ...(second.nodes.length > 0 ? [el('div', 'lz-sublab', 'MORGEN'), more] : left >= 1 ? [brief] : []));

      const tasks = field('AUFGABEN', 'violet');
      const shown = fitRows(mine.todos.map(taskRow), LIST_LINES).nodes;
      tasks.note(mine.todoCount === 0 ? 'NICHTS OFFEN' : shown.length < mine.todoCount ? `${shown.length} VON ${mine.todoCount}` : `${mine.todoCount} OFFEN`);
      const taskRows = el('div', 'lz-rows');
      taskRows.append(...(shown.length > 0 ? shown : [el('div', 'lz-none', 'KEINE AUFGABE OFFEN')]));
      add(tasks, 9, taskRows);

      const house = field('HAUSHALT', 'green');
      house.note('MÜLL · FRIST · FERIEN');
      const due = dueBlock(home.due, 1, now);
      // No deadline open is said in a line, so that nobody wonders whether the watch still looks.
      const none = el('div', 'lz-kv ok');
      none.append(el('b', '', 'FRISTEN'), el('em', '', 'keine offen'));
      // A deadline takes the room of the second later pickup and of a second holiday.
      add(house, 10, ...wasteBlock(home.pickups, due.length > 0 ? 1 : 2, now), ...(due.length > 0 ? due : [none]), ...datesBlock(home.dates, due.length > 0 ? 1 : 2, now, 10));
    } else {
      const waste = field('MÜLLABFUHR', 'green');
      const days = home.pickups[0] ? daysUntil(home.pickups[0].date, now) : -1;
      waste.note(days === 0 && hourOfDay(now) >= BINS_GONE_HOUR ? 'HEUTE ABGEHOLT' : days === 0 || days === 1 ? 'TONNEN RAUSSTELLEN' : 'NÄCHSTE ABHOLUNG');
      add(waste, 8, ...wasteBlock(home.pickups, 3, now));
      const dues = field('FRISTEN', 'red');
      dues.note('PAPERLESS');
      const boxes = dueBlock(home.due, 3, now);
      add(dues, 9, ...(boxes.length > 0 ? boxes : [el('div', 'lz-none', 'KEINE OFFEN')]));
      const dates = field('FERIEN · FEIERTAGE', 'violet');
      const rows = datesBlock(home.dates, 4, now, 10);
      add(dates, 10, ...(rows.length > 0 ? rows : [el('div', 'lz-none', 'NICHTS EINGETRAGEN')]));
    }

    // ── The days after, and the watch's figures of the day.
    const foot = el('div', 'lz-tag-foot');
    const body = mine?.body ?? null;
    foot.dataset.body = body ? 'yes' : 'no';
    const days = weather?.days.slice(0, 4) ?? [];
    if (days.length > 0) {
      const lows = days.map((day) => day.min);
      const highs = days.map((day) => day.max);
      const low = Math.floor(Math.min(...lows, 0)) - 1;
      const high = Math.ceil(Math.max(...highs, 0)) + 1;
      const pos = (value: number): string => ((value - low) / (high - low)).toFixed(3);
      const ahead = field('');
      const tiles = el('div', 'lz-tag-days');
      tiles.append(...days.map((day) => {
        const tile = el('div', 'lz-tag-day');
        const head = el('b', '', weekdayOf(day.date));
        head.append(el('span', '', `${signed(day.min)} / ${signed(day.max)}°`));
        const range = el('div', 'lz-tag-range');
        range.style.setProperty('--a', pos(day.min));
        range.style.setProperty('--b', pos(day.max));
        range.style.setProperty('--z', pos(0));
        range.append(el('i'), el('u'));
        // The sign says what kind of weather; the line under it how much falls, in one short word.
        const kind = sky(day.code);
        tile.append(skySign(kind), head, range, el('em', '', day.rain >= 0.1 ? `${formatNumber(day.rain, 1)} mm ${SKY_WORD[kind]}` : SKY_WORD[kind]));
        return tile;
      }));
      ahead.body.append(tiles);
      foot.append(rise(ahead.root, 12));
    }
    if (body && typeof body.battery === 'number') {
      const watch = field('');
      const box = el('div', 'lz-tag-body');
      const length = 2 * Math.PI * 26 * 0.75;
      const ring = svg('svg', { viewBox: '0 0 70 62' });
      ring.append(
        svg('circle', { cx: 35, cy: 34, r: 26, fill: 'none', stroke: '#143445', 'stroke-width': 6, 'stroke-dasharray': `${length.toFixed(1)} 200`, transform: 'rotate(135 35 34)' }),
        svg('circle', { cx: 35, cy: 34, r: 26, fill: 'none', stroke: '#62d9ff', 'stroke-width': 6, 'stroke-dasharray': `${((length * Math.min(100, Math.max(0, body.battery))) / 100).toFixed(1)} 200`, transform: 'rotate(135 35 34)' }),
        svgText(String(Math.round(body.battery)), 35, 40, 'lz-tag-batt'),
        svgText('BATTERY', 35, 59, 'lz-tag-battlab'),
      );
      const lines = el('div');
      const label = el('div', 'lz-lab');
      // The watch hands its figures over when it meets the phone, about once an hour: older than two, they are set back.
      const synced = ageNote(typeof body.syncedAt === 'number' ? body.syncedAt : 0, BODY_STALE_MS, now);
      label.append(el('span', '', 'KÖRPER'), el('em', '', synced.text));
      box.classList.toggle('stale', synced.stale);
      lines.append(label);
      if (typeof body.sleepMinutes === 'number') lines.append(pair('SCHLAF', sleepText(body.sleepMinutes)));
      if (typeof body.stress === 'number') lines.append(pair('STRESS', String(Math.round(body.stress))));
      if (typeof body.steps === 'number') lines.append(pair('SCHRITTE', `${formatNumber(body.steps, 0)}${typeof body.stepGoal === 'number' ? ` / ${formatNumber(body.stepGoal, 0)}` : ''}`));
      box.append(ring, lines);
      watch.body.append(box);
      foot.append(rise(watch.root, 13));
    } else {
      foot.dataset.body = 'no';
    }

    element.replaceChildren(dialBox, cols, foot);
    alignToBeat(element, CALM_GRID_MS);
  });

  return {
    element,
    seconds,
    // In the morning and while something presses, long enough to read all of it.
    dwell: () => {
      const hour = hourOfDay(Date.now());
      return pressingNow || (hour >= 5 && hour < 10) ? seconds * 1.5 : seconds;
    },
    urgent: () => pressingNow,
    title: 'TAG',
    subtitle: () => {
      const now = Date.now();
      return `${longDate(now)} · KW ${weekOfYear(now)}${place ? ` · ${place.toUpperCase()}` : ''}`;
    },
    isEmpty: () => !filled,
    shown: () => alignToBeat(element, CALM_GRID_MS),
    update: (status: WallStatus) => render({
      agenda: status.agenda,
      mine: status.personal,
      weather: status.weather,
      warnings: status.local?.warnings ?? [],
      slot: Math.floor(Date.now() / 300_000),
    }),
  };
}
