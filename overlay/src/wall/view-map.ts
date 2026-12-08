/**
 * The first screen: the world as a field of dots, and what happens on it.
 *
 * Land is one dot per cell of the grid in welt-data.ts. The side of the earth
 * the sun shines on is brighter: a real figure, reckoned from the clock. Cells
 * inside a conflict zone are red. On top stand the places in the news, the
 * earthquakes, the storms, the air theatres and other natural events; a
 * target mark visits them one after another, and a window says what is there.
 * The window has two fixed places and takes the one on the other side of its
 * target, so it never covers the neighbours of what it describes.
 *
 * Until 8 December 2026 the map was drawn from country outlines on a canvas.
 * Measured on the TCL: 62 per cent of one core; this one takes 24.
 */

import './map.css';

import { CONFLICT_ZONES } from '../../shared/geo-data';
import type { WallFrame, WallHeadline, WallMapData, WallStatus } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import type { Chrome } from './chrome';
import { poll } from './data';
import { createIncidentPanel, demoIncidents } from './deck';
import { dotMap, sunlit, type Cell } from './dotmap';
import { ago, clip, el, formatNumber, germanCountry } from './format';
import { guardTurn, mapSection } from './guard';
import { field, rise, svgText } from './parts';
import { createRail } from './rail';
import { CALM_GRID_MS } from './times';
import { newsroom, onChange, onFonts, svg } from './ui';

const WIDTH = 888;
const HEIGHT = 452;
const FOCUS_SECONDS = 8;
const LOG_ROWS = 4;
// What one line of the log and of the window's title holds.
const TITLE_CHARS = 24;
const HOUR = 3_600_000;
const STATUS_REFRESH_MS = 60_000;
const DAYLIGHT_EVERY_MS = 10 * 60_000;

interface Rect { x: number; y: number; w: number; h: number }

// Where the log stands and where the note on day and night does; names keep clear of both.
const LOG_BOX: Rect = { x: 0, y: HEIGHT - 196, w: 254, h: 196 };
const NOTE_BOX: Rect = { x: WIDTH - 236, y: 0, w: 236, h: 30 };
// The window's two places: its left edge, and whether it hangs from the top or stands on the bottom.
const WINDOW_W = 300;
const WINDOW_EDGE = 6;

type Tone = 'red' | 'orange' | 'amber' | 'violet' | 'cyan' | 'green';
const COLOR: Record<Tone, string> = { red: '#ff4b5c', orange: '#ff8438', amber: '#ffb648', violet: '#b79bff', cyan: '#62d9ff', green: '#45e594' };
const LABEL_COLOR: Record<Tone, string> = { red: '#ffd9dd', orange: '#ffe0cc', amber: '#ffe2b0', violet: '#e2d6ff', cyan: '#c9f0ff', green: '#c9f7dd' };

// The layers of the map, as the rail down the left edge counts them.
const LAYERS = [
  { label: 'KRISEN', tone: 'red' }, { label: 'BEBEN', tone: 'amber' }, { label: 'STÜRME', tone: 'cyan' }, { label: 'FLÜGE', tone: 'violet' }, { label: 'NATUR', tone: 'green' },
] as const;

interface FocusEvent {
  id: string;
  /** Which layer of the map it belongs to: the index into LAYERS. */
  layer: number;
  tag: string;
  title: string;
  detail: string;
  /** The quiet line under the text: who says so, and since when. */
  meta: string;
  at: number;
  lon: number;
  lat: number;
  weight: number;
  tone: Tone;
}

const THEATER_NAME: Record<string, string> = {
  iran: 'IRAN', taiwan: 'TAIWAN', baltic: 'BALTIKUM', blacksea: 'SCHWARZES MEER', korea: 'KOREA',
  'south-china-sea': 'SÜDCHIN. MEER', 'east-med': 'ÖSTL. MITTELMEER', 'israel-gaza': 'ISRAEL / GAZA', 'yemen-redsea': 'ROTES MEER',
};

const POSTURE_LABEL: Record<string, string> = { normal: 'normal', elevated: 'erhöht', high: 'hoch', critical: 'kritisch' };

const HOTSPOT_NAME: Record<string, string> = {
  sahel: 'SAHELZONE', haiti: 'HAITI', horn_africa: 'HORN VON AFRIKA', pak_afghan: 'PAK–AFG', dc: 'WASHINGTON',
  silicon_valley: 'SILICON VALLEY', wall_street: 'NEW YORK', houston: 'HOUSTON', moscow: 'MOSKAU', beijing: 'PEKING',
  kyiv: 'KIEW', taipei: 'TAIPEH', tehran: 'TEHERAN', telaviv: 'TEL AVIV', pyongyang: 'PJÖNGJANG', london: 'LONDON',
  brussels: 'BRÜSSEL', caracas: 'CARACAS', mexico: 'MEXIKO', nuuk: 'GRÖNLAND', riyadh: 'RIAD', cairo: 'KAIRO',
  baghdad: 'BAGDAD', damascus: 'DAMASKUS', doha: 'DOHA', ankara: 'ANKARA', beirut: 'BEIRUT', sanaa: 'SANAA',
  abudhabi: 'ABU DHABI',
};

const NATURAL_TAG: Record<string, string> = {
  severeStorms: 'STURM', volcanoes: 'VULKAN', wildfires: 'BRAND', floods: 'FLUT', drought: 'DÜRRE',
  earthquakes: 'BEBEN', landslides: 'ERDRUTSCH', dustHaze: 'STAUB', tempExtremes: 'EXTREMTEMP.',
};

const THEATER_SPOT: Record<string, readonly [lon: number, lat: number]> = {
  iran: [56, 28], taiwan: [121, 24], baltic: [20, 57.5], blacksea: [34, 43.5], korea: [128, 37],
  'south-china-sea': [114, 13], 'east-med': [31, 34.5], 'israel-gaza': [34.6, 31.4], 'yemen-redsea': [42, 15],
};

/**
 * The sections the map shows in turn, five minutes each (burn-in protection: the land does not stand on the
 * same dots all day): west, east, north, south. The first is the whole grid. The others are cut so that a
 * cell stays close to a square.
 */
const SECTIONS: ReadonlyArray<{ name: string; bounds: readonly [west: number, east: number, north: number, south: number] }> = [
  { name: 'WELT', bounds: [-180, 180, 80, -56] },
  { name: 'EUROPA · AFRIKA · NAHOST', bounds: [-40, 120, 70, -36] },
  { name: 'ASIEN · PAZIFIK', bounds: [30, 180, 60, -40] },
  { name: 'AMERIKA · ATLANTIK', bounds: [-170, 10, 66, -56] },
];

// ── Geometry ────────────────────────────────────────────────────────────────

/** Whether a point lies inside a ring of [longitude, latitude] corners. */
function inside(lon: number, lat: number, ring: ReadonlyArray<readonly [number, number]>): boolean {
  let within = false;
  for (let index = 0, before = ring.length - 1; index < ring.length; before = index, index += 1) {
    const [x1, y1] = ring[index] ?? [0, 0];
    const [x2, y2] = ring[before] ?? [0, 0];
    if ((y1 > lat) !== (y2 > lat) && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) within = !within;
  }
  return within;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Greedy label placement: the most important name picks its side first; one that finds no free side is left out. */
class LabelPlacer {
  // The log, the note on day and night, and the dashed line of the equator: no name stands on any of them.
  private readonly taken: Rect[];

  constructor(equatorY: number) {
    this.taken = [LOG_BOX, NOTE_BOX, { x: 0, y: equatorY - 3, w: WIDTH, h: 6 }];
  }

  reserve(rect: Rect): void {
    this.taken.push(rect);
  }

  place(x: number, y: number, w: number, h: number, gap: number): { rect: Rect; anchor: 'start' | 'end' | 'middle' } | null {
    const candidates: Array<{ rect: Rect; anchor: 'start' | 'end' | 'middle' }> = [
      { rect: { x: x + gap, y: y - h / 2, w, h }, anchor: 'start' },
      { rect: { x: x - gap - w, y: y - h / 2, w, h }, anchor: 'end' },
      { rect: { x: x - w / 2, y: y - gap - h, w, h }, anchor: 'middle' },
      { rect: { x: x - w / 2, y: y + gap, w, h }, anchor: 'middle' },
    ];
    for (const candidate of candidates) {
      const { rect } = candidate;
      if (rect.x < 2 || rect.y < 2 || rect.x + rect.w > WIDTH - 2 || rect.y + rect.h > HEIGHT - 2) continue;
      if (this.taken.some((other) => overlaps(rect, other))) continue;
      this.taken.push(rect);
      return candidate;
    }
    return null;
  }
}

// ── Focus events ────────────────────────────────────────────────────────────

function shortPlace(place: string, max: number): string {
  // "2 km ESE of Tarragona, Philippines" reads better on a wall as "Tarragona, Philippinen".
  const cut = place.indexOf(' of ');
  const parts = (cut >= 0 ? place.slice(cut + 4) : place).split(',').map((part) => part.trim());
  const last = parts.length - 1;
  parts[last] = germanCountry(parts[last] ?? '');
  const full = parts.join(', ').toUpperCase();
  if (full.length <= max) return full;
  // Too long for one line: without "region", then the country alone.
  const plain = full.replace(/ REGION\b/g, '');
  if (plain.length <= max) return plain;
  const country = (parts[last] ?? '').toUpperCase();
  return parts.length > 1 && country.length <= max ? country : clip(plain, max);
}

const EVENT_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^tropical cyclone\b/i, 'Zyklon'],
  [/^tropical storm\b/i, 'Tropensturm'],
  [/^(super )?typhoon\b/i, 'Taifun'],
  [/^hurricane\b/i, 'Hurrikan'],
  [/^drought in\b/i, 'Dürre in'],
  [/^floods? in\b/i, 'Überschwemmung in'],
  [/^wildfires? in\b/i, 'Waldbrand in'],
  [/^earthquake in\b/i, 'Erdbeben in'],
  [/ volcano\b/i, ' (Vulkan)'],
];

/** "Drought in Aruba, Brazil, Colombia, …" -> "Dürre in Aruba, Brasilien +7": as many places as one line holds. */
function germanEvent(title: string, max: number): string {
  let text = title;
  for (const [pattern, german] of EVENT_WORDS) text = text.replace(pattern, german);
  const lead = text.match(/^(.*? in )(.+)$/);
  if (!lead) return clip(text, max);
  const places = (lead[2] ?? '').split(',').map((place) => germanCountry(place.trim()));
  let line = `${lead[1]}${places[0] ?? ''}`;
  let used = 1;
  while (used < places.length) {
    const next = `${line}, ${places[used]}`;
    const left = places.length - used - 1;
    if (next.length + (left > 0 ? ` +${left}`.length : 0) > max) break;
    line = next;
    used += 1;
  }
  return used < places.length ? `${line} +${places.length - used}` : line;
}

/** "vor 3 h" for fresh events; a drought that began years ago is simply ongoing. */
function eventAge(at: number, now: number): string {
  if (!(at > 0)) return '';
  return now - at > 14 * 24 * HOUR ? 'laufend' : ago(at, now);
}

/** "35,7° N · 51,4° O", the way a chart table would give a position. */
function coordinates(lat: number, lon: number): string {
  const part = (value: number, positive: string, negative: string): string =>
    `${formatNumber(Math.abs(value), 1)}° ${value >= 0 ? positive : negative}`;
  return `${part(lat, 'N', 'S')} · ${part(lon, 'O', 'W')}`;
}

function magnitude(value: number): string {
  return `M ${formatNumber(value, 1)}`;
}

function storyMeta(story: WallHeadline, now: number): string {
  return `${newsroom(story.source).toUpperCase()} · ${story.more > 0 ? `+${story.more} ${story.more === 1 ? 'QUELLE' : 'QUELLEN'} · ` : ''}${ago(story.publishedAt, now).toUpperCase()}`;
}

function mentions(count: number): string {
  return count === 1 ? '1 Meldung' : `${count} Meldungen`;
}

function focusEvents(data: WallMapData, now: number): FocusEvent[] {
  const events: FocusEvent[] = [];
  for (const spot of data.hotspots) {
    if (spot.activity === 0) continue;
    // Capitals and business hubs only earn a slot when the news about them is loud.
    if (spot.baseline < 3 && spot.activity < 3) continue;
    // A place whose stories all sit on the other screens still shows how loud it is.
    if (!spot.story && spot.activity < 2) continue;
    events.push({
      id: `hot-${spot.id}`,
      layer: 0,
      tag: 'KRISENHERD',
      title: HOTSPOT_NAME[spot.id] ?? spot.name.toUpperCase(),
      // The headline for the place, and how often it was named as the line below; without a headline, the count alone.
      detail: spot.story?.title ?? `${mentions(spot.mentions)} in den letzten 48 Stunden`,
      meta: spot.story ? `${mentions(spot.mentions).toUpperCase()} IN 48 STUNDEN\n${storyMeta(spot.story, now)}` : 'NACHRICHTEN · 48 STUNDEN',
      at: 0,
      lon: spot.lon,
      lat: spot.lat,
      weight: 40 + spot.activity * 14 + spot.baseline * 4,
      tone: spot.activity >= 3 ? 'red' : spot.activity === 2 ? 'orange' : 'amber',
    });
  }
  for (const quake of data.quakes) {
    const ageHours = (now - quake.at) / HOUR;
    if (quake.magnitude < 5 || ageHours > 48) continue;
    events.push({
      id: `quake-${quake.id}`,
      layer: 1,
      tag: 'ERDBEBEN',
      title: `${magnitude(quake.magnitude)} · ${shortPlace(quake.place, TITLE_CHARS - magnitude(quake.magnitude).length - 3)}`,
      detail: `Stärke ${formatNumber(quake.magnitude, 1)} in ${formatNumber(quake.depthKm, 0)} km Tiefe`,
      meta: `USGS · ${ago(quake.at, now).toUpperCase()}`,
      at: quake.at,
      lon: quake.lon,
      lat: quake.lat,
      weight: 30 + (quake.magnitude - 5) * 28 - ageHours * 0.5,
      tone: quake.magnitude >= 6 ? 'red' : 'amber',
    });
  }
  for (const event of data.natural) {
    const storm = event.category === 'severeStorms';
    events.push({
      id: `nat-${event.id}`,
      layer: storm ? 2 : 4,
      tag: NATURAL_TAG[event.category] ?? 'NATUREREIGNIS',
      title: germanEvent(event.title, TITLE_CHARS).toUpperCase(),
      detail: event.alert ? `Warnstufe ${event.alert === 'red' ? 'Rot' : event.alert === 'orange' ? 'Orange' : 'Grün'} des Katastrophenwarnsystems GDACS` : 'Gemeldet vom Erdbeobachtungsdienst der NASA',
      meta: `${event.alert ? 'GDACS' : 'NASA EONET'}${eventAge(event.at, now) ? ` · ${eventAge(event.at, now).toUpperCase()}` : ''}`,
      at: event.at,
      lon: event.lon,
      lat: event.lat,
      weight: event.alert === 'red' ? 85 : event.alert === 'orange' ? 62 : 48,
      tone: storm ? 'cyan' : 'green',
    });
  }
  for (const theater of data.theaters) {
    const spot = THEATER_SPOT[theater.id];
    if (!spot || theater.level === 'normal') continue;
    events.push({
      id: `theater-${theater.id}`,
      layer: 3,
      tag: 'LUFTLAGE',
      title: THEATER_NAME[theater.id] ?? theater.id.toUpperCase(),
      detail: `${theater.flights} Militärflüge im Raum, Lage ${POSTURE_LABEL[theater.level] ?? theater.level}`,
      meta: 'FLUGBEWEGUNGEN · JETZT',
      at: 0,
      lon: spot[0],
      lat: spot[1],
      weight: theater.level === 'elevated' ? 64 : 88,
      tone: 'violet',
    });
  }
  // No kind may crowd out the others: the log should show what happens, not only where people argue.
  const quota: Record<string, number> = { hot: 6, quake: 4, nat: 3, theater: 2 };
  return events
    .sort((a, b) => b.weight - a.weight)
    .filter((event) => {
      const kind = event.id.slice(0, event.id.indexOf('-'));
      quota[kind] = (quota[kind] ?? 0) - 1;
      return (quota[kind] ?? -1) >= 0;
    })
    .slice(0, 12);
}

// ── View ────────────────────────────────────────────────────────────────────

export function mountMap(root: HTMLElement, chrome: Chrome): (frame: WallFrame) => void {
  root.classList.add('lz-map');
  const stage = el('div', 'lz-wm arrive');
  let world = dotMap(WIDTH, HEIGHT);
  const project = (lon: number, lat: number): [number, number] | null => {
    const point = world.project(lon, lat);
    return point[0] >= 0 && point[0] <= WIDTH && point[1] >= 0 && point[1] <= HEIGHT ? point : null;
  };

  // ── The still picture: the grid of degrees, the land by day and by night, the conflict zones.
  const chart = svg('svg', { class: 'lz-wm-map', viewBox: `0 0 ${WIDTH} ${HEIGHT}` });
  const grid = svg('g', {});
  const land = svg('g', {});
  const conflict = svg('g', {});
  const marks = svg('g', {});
  chart.append(grid, land, conflict, marks);
  const zones = CONFLICT_ZONES.map((zone) => zone.coords.map(([lon, lat]) => [lon, lat] as const));
  let calm: Cell[] = [];
  let sectionIndex = 0;
  // Where the equator runs on the drawing; far outside when the section does not reach it.
  let equatorY = -100;
  /** Day and night change with the clock: the lit cells and the dark ones are painted anew every ten minutes. */
  const paintLand = (): void => {
    const now = Date.now();
    const day: Cell[] = [];
    const night: Cell[] = [];
    for (const cell of calm) {
      const [lon, lat] = world.lonLat(cell);
      (sunlit(lon, lat, now) ? day : night).push(cell);
    }
    land.replaceChildren(world.dots(day, '#3d9cc4', 0.85), world.dots(night, '#1f5670', 0.8));
  };
  /** Draws the still picture of one section: its grid, its land, its conflict zones. */
  const drawSection = (index: number): void => {
    const [west, east, north, south] = (SECTIONS[index] ?? SECTIONS[0])?.bounds ?? [-180, 180, 80, -56];
    sectionIndex = index;
    world = dotMap(WIDTH, HEIGHT, west, east, north, south);
    const lines: SVGElement[] = [];
    for (let lon = -150; lon <= 150; lon += 30) {
      if (lon <= west || lon >= east) continue;
      const x = world.project(lon, 0)[0].toFixed(1);
      lines.push(svg('line', { x1: x, y1: 0, x2: x, y2: HEIGHT, stroke: '#123243', 'stroke-width': 1 }));
    }
    for (let lat = -30; lat <= 60; lat += 30) {
      if (lat >= north || lat <= south) continue;
      const y = world.project(0, lat)[1].toFixed(1);
      const line = svg('line', { x1: 0, y1: y, x2: WIDTH, y2: y, stroke: lat === 0 ? '#1f5670' : '#123243', 'stroke-width': 1 });
      if (lat === 0) line.setAttribute('stroke-dasharray', '4 6');
      lines.push(line);
    }
    grid.replaceChildren(...lines);
    equatorY = north > 0 && south < 0 ? world.project(0, 0)[1] : -100;
    const embattled: Cell[] = [];
    calm = [];
    for (const cell of world.cells) {
      const [lon, lat] = world.lonLat(cell);
      (zones.some((ring) => inside(lon, lat, ring)) ? embattled : calm).push(cell);
    }
    conflict.replaceChildren(world.dots(embattled, COLOR.red, 0.75, 1.08));
    paintLand();
  };
  drawSection(0);
  setInterval(paintLand, DAYLIGHT_EVERY_MS);

  // ── What moves: the target mark, the line to the window, the window, the log.
  const link = svg('svg', { class: 'lz-wm-link', viewBox: `0 0 ${WIDTH} ${HEIGHT}` });
  const linkPath = svg('path', { fill: 'none', 'stroke-width': 1.2 });
  link.append(linkPath);
  const reticle = el('div', 'lz-wm-lock');
  reticle.append(el('i'), el('b'));

  const focusBox = field('KRISENHERD', 'red', 'lz-wm-focus');
  const focusTitle = el('h2');
  const focusName = el('span');
  const focusPosition = el('em');
  focusTitle.append(focusName, focusPosition);
  const focusText = el('p');
  const focusMeta = el('u');
  focusBox.body.append(focusTitle, focusText, focusMeta);

  const log = field('EREIGNISPROTOKOLL', '', 'lz-wm-log');
  const logRows = el('div', 'lz-wm-rows');
  log.body.append(logRows);

  const note = el('div', 'lz-wm-sun');
  note.append(el('b', '', 'TAG UND NACHT'), 'HELL = SONNE ÜBER DEM HORIZONT');
  stage.append(rise(chart, 0), link, reticle, note, rise(focusBox.root, 3), rise(log.root, 5));

  const rail = createRail(chrome, LAYERS);
  root.append(stage, rail.root);
  // The picture arrives once, when the screen starts.
  setTimeout(() => stage.classList.remove('arrive'), 2_600);

  // ── Incidents: an outage takes the map away, a warning is a note in the title bar.
  const showIncidents = createIncidentPanel(root, {
    onCover: (covered) => root.classList.toggle('alarm', covered),
    onOpen: (count, severity) => chrome.setAlert(count, severity),
    acuteNote: 'AKUT · KARTE PAUSIERT',
  });
  const demo = demoIncidents();
  showIncidents(demo ?? []);
  poll<WallStatus>('/api/wall/status', STATUS_REFRESH_MS, (status) => showIncidents(demo ?? status.incidents));

  // ── Name measuring; falls back to an estimate until the display font is in.
  const ruler = document.createElement('canvas').getContext('2d');
  const labelWidth = (text: string): number => {
    if (ruler) {
      ruler.font = '600 10px Antonio';
      return ruler.measureText(text).width + text.length * 1.0 + 6;
    }
    return text.length * 6.2 + 6;
  };

  let lastData: WallMapData | null = null;

  // ── Marks and names.
  const renderMarks = (data: WallMapData): void => {
    const now = Date.now();
    const placer = new LabelPlacer(equatorY);
    const nodes: SVGElement[] = [];
    placedNames = [];
    interface NameRequest { id: string; x: number; y: number; text: string; tone: Tone; priority: number; gap: number }
    const names: NameRequest[] = [];
    const at = (x: number, y: number): { cx: string; cy: string } => ({ cx: x.toFixed(1), cy: y.toFixed(1) });
    // Every mark keeps its own ground: a name may stand beside a ring, never on it.
    const ground = (x: number, y: number, r: number): void => placer.reserve({ x: x - r, y: y - r, w: 2 * r, h: 2 * r });

    for (const quake of [...data.quakes].sort((a, b) => a.magnitude - b.magnitude)) {
      const point = project(quake.lon, quake.lat);
      if (!point) continue;
      const strong = quake.magnitude >= 6;
      const color = strong ? COLOR.red : COLOR.amber;
      const radius = 5 + (quake.magnitude - 4.5) * 2.6;
      nodes.push(
        svg('circle', { ...at(point[0], point[1]), r: radius.toFixed(1), fill: 'none', stroke: color, 'stroke-width': 1, opacity: now - quake.at < 12 * HOUR ? 1 : 0.55 }),
        svg('circle', { ...at(point[0], point[1]), r: quake.magnitude >= 5 ? 3 : 2, fill: color, opacity: now - quake.at < 12 * HOUR ? 1 : 0.55 }),
      );
      ground(point[0], point[1], radius + 1);
      if (quake.magnitude >= 5.5) names.push({ id: `quake-${quake.id}`, x: point[0], y: point[1], text: `${magnitude(quake.magnitude)} · ${shortPlace(quake.place, 16)}`, tone: strong ? 'red' : 'amber', priority: 20 + quake.magnitude * 6, gap: radius + 3 });
    }
    for (const event of data.natural) {
      const point = project(event.lon, event.lat);
      if (!point) continue;
      if (event.category === 'severeStorms') {
        // A storm turns: a dashed ring around a small one.
        nodes.push(
          svg('circle', { ...at(point[0], point[1]), r: 11, fill: 'none', stroke: COLOR.cyan, 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }),
          svg('circle', { ...at(point[0], point[1]), r: 5, fill: 'none', stroke: COLOR.cyan, 'stroke-width': 1.5 }),
        );
        ground(point[0], point[1], 12);
        names.push({ id: `nat-${event.id}`, x: point[0], y: point[1], text: germanEvent(event.title, 20).toUpperCase(), tone: 'cyan', priority: 45, gap: 14 });
      } else {
        // Fire, flood, drought, volcano: a small square on its corner, in the colour of its warning.
        const color = event.alert === 'red' ? COLOR.red : event.alert === 'orange' ? COLOR.orange : COLOR.green;
        nodes.push(svg('rect', { x: (point[0] - 3.5).toFixed(1), y: (point[1] - 3.5).toFixed(1), width: 7, height: 7, fill: color, opacity: 0.9, transform: `rotate(45 ${point[0].toFixed(1)} ${point[1].toFixed(1)})` }));
        ground(point[0], point[1], 6);
      }
    }
    for (const theater of data.theaters) {
      const spot = THEATER_SPOT[theater.id];
      const point = spot ? project(spot[0], spot[1]) : null;
      if (!point || theater.level === 'normal') continue;
      // Military flights over a region: an arrowhead, as a chart marks an air track.
      nodes.push(svg('path', { d: `M${(point[0] - 6).toFixed(1)} ${(point[1] + 5).toFixed(1)}L${point[0].toFixed(1)} ${(point[1] - 7).toFixed(1)}L${(point[0] + 6).toFixed(1)} ${(point[1] + 5).toFixed(1)}L${point[0].toFixed(1)} ${(point[1] + 1.5).toFixed(1)}Z`, fill: COLOR.violet, opacity: theater.level === 'elevated' ? 0.75 : 1 }));
      ground(point[0], point[1], 8);
      names.push({ id: `theater-${theater.id}`, x: point[0], y: point[1], text: `${THEATER_NAME[theater.id] ?? theater.id.toUpperCase()} · ${theater.flights}`, tone: 'violet', priority: 50, gap: 10 });
    }
    for (const spot of data.hotspots) {
      const point = project(spot.lon, spot.lat);
      if (!point) continue;
      const priority = spot.baseline * 10 + spot.activity * 15;
      // Capitals and business hubs without a crisis rating appear only when the news is loud.
      if (!(priority >= 30 && (spot.baseline > 0 || spot.activity >= 3))) continue;
      const tone: Tone = spot.activity >= 3 ? 'red' : spot.activity === 2 ? 'orange' : spot.activity === 1 ? 'amber' : 'red';
      const quiet = spot.activity === 0;
      if (!quiet) nodes.push(svg('circle', { ...at(point[0], point[1]), r: 8, fill: COLOR[tone], opacity: 0.22 }));
      nodes.push(svg('circle', { ...at(point[0], point[1]), r: quiet ? 2.4 : 3.5, fill: COLOR[tone], opacity: quiet ? 0.6 : 1 }));
      ground(point[0], point[1], quiet ? 4 : 9);
      names.push({ id: `hot-${spot.id}`, x: point[0], y: point[1], text: HOTSPOT_NAME[spot.id] ?? spot.name.toUpperCase(), tone, priority: 60 + priority, gap: 10 });
    }

    for (const request of names.sort((a, b) => b.priority - a.priority)) {
      const placed = placer.place(request.x, request.y, labelWidth(request.text), 13, request.gap);
      if (!placed) continue;
      const { rect, anchor } = placed;
      const x = anchor === 'start' ? rect.x : anchor === 'end' ? rect.x + rect.w : rect.x + rect.w / 2;
      const label = svgText(request.text, x, rect.y + 10, 'lz-wm-name', anchor);
      label.setAttribute('fill', LABEL_COLOR[request.tone]);
      nodes.push(label);
      placedNames.push({ id: request.id, rect, node: label });
    }
    marks.replaceChildren(...nodes);
    clearNames();
  };

  // ── Names give way to what moves: the window, the target mark and the line between them.
  let placedNames: Array<{ id: string; rect: Rect; node: SVGElement }> = [];
  let cover: Rect[] = [];
  let ownName = '';
  /** A name that the window, the mark or the line would cross is taken away for as long as they are there; so is the target's own, which the window says in large letters. */
  const clearNames = (): void => {
    for (const name of placedNames) {
      const hidden = name.id === ownName || cover.some((rect) => overlaps(name.rect, rect));
      name.node.style.visibility = hidden ? 'hidden' : '';
    }
  };

  // ── Target acquisition: the mark visits the events of the section one after another.
  let allEvents: FocusEvent[] = [];
  let events: FocusEvent[] = [];
  let focusIndex = -1;
  const inSection = (): FocusEvent[] => allEvents.filter((event) => project(event.lon, event.lat) !== null);
  // ausschnitt=2 holds one section, to look at it without waiting for its turn.
  const fixedSection = Number(new URLSearchParams(window.location.search).get('ausschnitt') ?? NaN);
  /** The section that is due. One without a target would leave the window empty for five minutes: then the next that has one, the world at the latest. */
  const sectionDue = (): number => {
    if (Number.isInteger(fixedSection) && fixedSection >= 0 && fixedSection < SECTIONS.length) return fixedSection;
    const due = mapSection(SECTIONS.length, Date.now());
    for (let step = 0; step < SECTIONS.length; step += 1) {
      const index = (due + step) % SECTIONS.length;
      const [west, east, north, south] = SECTIONS[index]?.bounds ?? [0, 0, 0, 0];
      if (index === 0 || allEvents.some((event) => event.lon > west && event.lon < east && event.lat < north && event.lat > south)) return index;
    }
    return 0;
  };
  const sectionName = (): string => SECTIONS[sectionIndex]?.name ?? '';

  const renderLog = (): void => {
    const now = Date.now();
    const start = Math.max(0, Math.min(focusIndex - 1, events.length - LOG_ROWS));
    logRows.replaceChildren(...events.slice(start, start + LOG_ROWS).map((event, offset) => {
      const row = el('div', 'lz-wm-row');
      const on = start + offset === focusIndex;
      if (on) row.classList.add('on');
      const mark = el('i');
      mark.style.setProperty('--c', COLOR[event.tone]);
      // Kind and age share the first line, the name has the second to itself: nothing is cut.
      row.append(mark, el('span', '', event.tag), el('em', '', on ? 'jetzt' : eventAge(event.at, now).replace('vor ', '')), el('b', '', clip(event.title, TITLE_CHARS)));
      return row;
    }));
    log.note(events.length > 0 ? `${focusIndex + 1} / ${events.length}` : '');
  };

  const focus = (index: number): void => {
    const event = events[index];
    const point = event ? project(event.lon, event.lat) : null;
    if (!event || !point) {
      stage.classList.remove('locked');
      cover = [];
      ownName = '';
      clearNames();
      rail.activate(-1, 0);
      chrome.setSubtitle(`${sectionName()} · KEIN ZIEL`);
      return;
    }
    focusIndex = index;
    const color = COLOR[event.tone];
    stage.classList.add('locked');
    stage.style.setProperty('--lock', color);
    reticle.style.transform = `translate(${point[0].toFixed(1)}px, ${point[1].toFixed(1)}px)`;

    // The window stands on the other side of its target: top left for one in the east, bottom right for one in the west.
    const east = point[0] > WIDTH / 2;
    focusBox.root.dataset.place = east ? 'top' : 'bottom';
    focusBox.root.classList.toggle('hot', event.tone === 'red');
    focusBox.tone(event.tone === 'cyan' ? '' : event.tone);
    focusBox.root.querySelector('.lz-lab span')?.replaceChildren(event.tag);
    focusBox.note(`${index + 1} / ${events.length}`);
    focusName.textContent = clip(event.title, TITLE_CHARS);
    focusPosition.textContent = coordinates(event.lat, event.lon);
    focusText.textContent = event.detail;
    focusMeta.textContent = event.meta;
    // From the window's edge level across, then up or down to the mark.
    const fromX = east ? WINDOW_EDGE + WINDOW_W : WIDTH - WINDOW_EDGE - WINDOW_W;
    const fromY = east ? WINDOW_EDGE + 70 : HEIGHT - WINDOW_EDGE - 70;
    const side = east ? -1 : 1;
    linkPath.setAttribute('d', `M${fromX} ${fromY}H${(point[0] + side * 60).toFixed(1)}L${(point[0] + side * 22).toFixed(1)} ${point[1].toFixed(1)}`);
    linkPath.setAttribute('stroke', color);
    // What these three cover, with a little air around each.
    const boxH = focusBox.root.offsetHeight + 2 * WINDOW_EDGE + 4;
    const elbowX = point[0] + side * 60;
    cover = [
      east ? { x: 0, y: 0, w: WINDOW_EDGE + WINDOW_W + 6, h: boxH } : { x: WIDTH - WINDOW_EDGE - WINDOW_W - 6, y: HEIGHT - boxH, w: WINDOW_EDGE + WINDOW_W + 6, h: boxH },
      { x: point[0] - 33, y: point[1] - 33, w: 66, h: 66 },
      { x: Math.min(fromX, elbowX), y: fromY - 4, w: Math.abs(elbowX - fromX), h: 8 },
      { x: Math.min(elbowX, point[0] + side * 22) - 2, y: Math.min(fromY, point[1]) - 2, w: 42, h: Math.abs(point[1] - fromY) + 4 },
    ];
    ownName = event.id;
    clearNames();

    rail.activate(event.layer, FOCUS_SECONDS);
    chrome.setSubtitle(`${sectionName()} · ZIEL ${index + 1} VON ${events.length}`);
    renderLog();
    alignToBeat(stage, CALM_GRID_MS);
  };

  setInterval(() => {
    // The section changes together with the target, so the picture jumps once and not twice.
    const due = sectionDue();
    if (due !== sectionIndex) {
      drawSection(due);
      if (lastData) renderMarks(lastData);
      events = inSection();
      focusIndex = -1;
    }
    focus(events.length > 0 ? (focusIndex + 1) % events.length : -1);
    guardTurn();
  }, FOCUS_SECONDS * 1000);

  const updateData = onChange<WallMapData>((data) => {
    renderMarks(data);
    const previous = events[focusIndex]?.id;
    allEvents = focusEvents(data, Date.now());
    events = inSection();
    const kept = events.findIndex((event) => event.id === previous);
    focus(kept >= 0 ? kept : 0);
    if (events.length === 0) renderLog();
    // What each layer of the map holds right now stands on the rail down the left edge.
    rail.figure(0, String(data.hotspots.filter((spot) => spot.activity >= 2 && (spot.baseline > 0 || spot.activity >= 3)).length));
    rail.figure(1, String(data.quakes.filter((quake) => quake.magnitude >= 5).length));
    rail.figure(2, String(data.natural.filter((event) => event.category === 'severeStorms').length));
    rail.figure(3, String(data.theaters.reduce((sum, theater) => sum + theater.flights, 0)));
    rail.figure(4, String(data.natural.filter((event) => event.category !== 'severeStorms').length));
  });

  // The display font changes the width of names; lay them out again once it is there.
  onFonts(() => { if (lastData) renderMarks(lastData); });

  chrome.setTitle('GLOBALE LAGE');
  return (frame) => {
    if (!frame.map) return;
    lastData = frame.map;
    updateData(frame.map);
  };
}
