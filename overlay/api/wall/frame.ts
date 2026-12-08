/**
 * GET /api/wall/frame?view=map|ops|home
 *
 * Everything one wall screen shows, in a single small response (Lagezentrum fork).
 *
 * The frame is composed from this install's own RPC routes over loopback, the
 * same routes the dashboard calls, so each source keeps its own cache, seed and
 * fallback rules. Results are held in memory and served stale while a refresh
 * runs: a television must always get an answer quickly, and a slow or failing
 * source only makes its own part of the picture older. Runs in the Node sidecar;
 * it is not an edge function.
 */

import { INTEL_HOTSPOTS } from '../../shared/geo-data';
import { getHotspotCountries } from '../../shared/hotspot-country-map';
import { REGION, HEISE_SECURITY, readFeed, SPIEGEL, TAGESSCHAU, type FeedItem } from './_feeds';
import { placeOfTitle } from './_places';
import { redis } from './_redis';
import { allocate, buildStories, fixGerman, GERMAN_NO_CRISIS, germanHeadlines, germanLevel, REGION_KEYS, REGION_ROWS, regionOfTitle, toldInGerman, type Board, type RawItem, type Story } from './_stories';
import { loadTranslations, type Translation } from './_translations';
import {
  WALL_VIEWS,
  type WallCondition,
  type WallFrame,
  type WallHotspot,
  type WallLevel,
  type WallNaturalEvent,
  type WallQuake,
  type WallQuote,
  type WallRisk,
  type WallTheater,
  type WallView,
} from '../../shared/wall-frame';

const LOCAL_BASE = `http://127.0.0.1:${process.env.LOCAL_API_PORT ?? '46123'}`;
const TRANSPORT_HEADER = 'x-worldmonitor-local-token';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

interface SourceSpec {
  path: string;
  ttlMs: number;
  timeoutMs: number;
}

const SOURCES = {
  digest: { path: '/api/news/v1/list-feed-digest?variant=full&lang=en', ttlMs: 4 * MINUTE, timeoutMs: 60_000 },
  quakes: { path: '/api/seismology/v1/list-earthquakes', ttlMs: 3 * MINUTE, timeoutMs: 15_000 },
  natural: { path: '/api/natural/v1/list-natural-events', ttlMs: 15 * MINUTE, timeoutMs: 15_000 },
  risk: { path: '/api/intelligence/v1/get-risk-scores', ttlMs: 5 * MINUTE, timeoutMs: 20_000 },
  quotes: { path: '/api/market/v1/list-market-quotes', ttlMs: 2 * MINUTE, timeoutMs: 15_000 },
  commodities: { path: '/api/market/v1/list-commodity-quotes', ttlMs: 3 * MINUTE, timeoutMs: 15_000 },
  crypto: { path: '/api/market/v1/list-crypto-quotes', ttlMs: 3 * MINUTE, timeoutMs: 15_000 },
  theaters: { path: '/api/military/v1/get-theater-posture', ttlMs: 5 * MINUTE, timeoutMs: 15_000 },
} as const satisfies Record<string, SourceSpec>;

type SourceName = keyof typeof SOURCES;

interface SourceState {
  value: unknown;
  loadedAt: number;
  inflight: Promise<void> | null;
}

const states = new Map<SourceName, SourceState>();

// ── Loopback access ─────────────────────────────────────────────────────────

let sessionToken: string | null = null;
let sessionInflight: Promise<string | null> | null = null;

function transportHeaders(): Record<string, string> {
  const token = process.env.LOCAL_API_TOKEN ?? '';
  return token ? { [TRANSPORT_HEADER]: token } : {};
}

/** The anonymous browser session every dashboard tab mints; enough for the public routes. */
async function mintSession(): Promise<string | null> {
  sessionInflight ??= (async () => {
    try {
      const resp = await fetch(`${LOCAL_BASE}/api/wm-session`, {
        method: 'POST',
        headers: { ...transportHeaders(), 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(10_000),
      });
      if (!resp.ok) return null;
      const body: unknown = await resp.json();
      const token = asRecord(body).token;
      return typeof token === 'string' && token ? token : null;
    } catch {
      return null;
    } finally {
      sessionInflight = null;
    }
  })();
  return sessionInflight;
}

async function loadJson(spec: SourceSpec): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    sessionToken ??= await mintSession();
    if (!sessionToken) throw new Error('no session');
    const resp = await fetch(`${LOCAL_BASE}${spec.path}`, {
      headers: { ...transportHeaders(), Accept: 'application/json', 'X-WorldMonitor-Key': sessionToken },
      signal: AbortSignal.timeout(spec.timeoutMs),
    });
    if (resp.status === 401 || resp.status === 403) {
      // The session expired or the signing secret changed: mint once more.
      sessionToken = null;
      continue;
    }
    if (!resp.ok) throw new Error(`status ${resp.status}`);
    return await resp.json();
  }
  throw new Error('unauthorized');
}

function refresh(name: SourceName): Promise<void> {
  const current = states.get(name) ?? { value: null, loadedAt: 0, inflight: null };
  states.set(name, current);
  current.inflight ??= (async () => {
    try {
      current.value = await loadJson(SOURCES[name]);
      current.loadedAt = Date.now();
    } catch (error) {
      console.warn(`[wall] ${name} refresh failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      current.inflight = null;
    }
  })();
  return current.inflight;
}

/** Cached value; refreshes in the background, and waits only when nothing was ever loaded. */
async function read(name: SourceName, firstLoadWaitMs: number): Promise<unknown> {
  const state = states.get(name);
  if (state && state.loadedAt > 0 && Date.now() - state.loadedAt < SOURCES[name].ttlMs) return state.value;
  const pending = refresh(name);
  if (!state || state.loadedAt === 0) {
    await Promise.race([pending, new Promise((resolve) => setTimeout(resolve, firstLoadWaitMs))]);
  }
  return states.get(name)?.value ?? null;
}

// ── Narrowing helpers ───────────────────────────────────────────────────────

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// ── Headlines ───────────────────────────────────────────────────────────────

const THREAT_LEVELS: Record<string, WallLevel> = {
  THREAT_LEVEL_CRITICAL: 4,
  THREAT_LEVEL_HIGH: 3,
  THREAT_LEVEL_MEDIUM: 2,
  THREAT_LEVEL_LOW: 1,
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body.startsWith('#')) {
      const code = body[1]?.toLowerCase() === 'x' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/** Google News appends " - Publisher" to every title; the wall shows the source in its own place. */
function cleanTitle(rawTitle: string, link: string, publishers: string[]): string {
  let title = decodeEntities(rawTitle).replace(/\s+/g, ' ').trim();
  const cut = title.lastIndexOf(' - ');
  if (cut > 20) {
    const tail = title.slice(cut + 3).toLowerCase();
    const known = publishers.some((name) => name && (tail === name.toLowerCase() || tail.startsWith(name.toLowerCase())));
    if (known || link.includes('news.google.com')) title = title.slice(0, cut).trim();
  }
  return title.replace(/^\[+/, '');
}

function newsItem(raw: unknown, category: string): RawItem | null {
  const item = asRecord(raw);
  const source = asString(item.source);
  const title = cleanTitle(asString(item.title), asString(item.link), [source, asString(item.publisherName), asString(item.originPublisher)]);
  if (!title) return null;
  return {
    title,
    source,
    publishedAt: asNumber(item.publishedAt),
    level: THREAT_LEVELS[asString(asRecord(item.threat).level)] ?? 0,
    alert: item.isAlert === true,
    score: asNumber(item.importanceScore),
    category,
  };
}

function digestItems(digest: unknown): RawItem[] {
  const out: RawItem[] = [];
  for (const [category, bucket] of Object.entries(asRecord(asRecord(digest).categories))) {
    for (const raw of asArray(asRecord(bucket).items)) {
      const item = newsItem(raw, category);
      if (item) out.push(item);
    }
  }
  return out;
}

/** Feed entries as raw items; a newsroom's own order becomes the score. */
function feedItems(entries: FeedItem[], base: number): RawItem[] {
  return entries.map((entry) => ({
    title: entry.title,
    source: entry.source,
    publishedAt: entry.publishedAt,
    level: germanLevel(entry.title),
    alert: false,
    score: base - entry.rank * 2,
    category: 'de',
  }));
}

// ── Hotspots ────────────────────────────────────────────────────────────────

// Unrated and low items barely count: a place is active when serious stories name it.
const LEVEL_WEIGHT: Record<WallLevel, number> = { 0: 0, 1: 0.25, 2: 1, 3: 2, 4: 3 };

function wordPattern(words: readonly string[]): RegExp | null {
  const escaped = words.map((word) => word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return escaped.length ? new RegExp(`\\b(?:${escaped.join('|')})\\b`, 'i') : null;
}

/**
 * Keywords of the curated hotspots that also turn up in headlines about other
 * places: "airstrike" pinned a Thai story on the Pakistani border, "strait" put
 * Hormuz news on Taipei. The dashboard weighs them among other signals; the wall
 * shows one headline per place, so it only trusts names.
 */
const GENERIC_WORDS = new Set([
  'border', 'cross-border', 'airstrike', 'junta', 'coup', 'gangs', 'barbecue', 'piracy', 'oil', 'energy', 'lng',
  'ai', 'artificial intelligence', 'tech layoffs', 'fed', 'dow', 'stock market', 'strait', 'kim', 'korean',
  'europe', 'eu', 'militia', 'mit', 'arctic', 'elon', 'texas', 'opec', 'cartel', 'narco', 'fentanyl',
]);

function specificWords(words: readonly string[]): string[] {
  return words.filter((word) => !GENERIC_WORDS.has(word.toLowerCase()));
}

const hotspotPatterns = INTEL_HOTSPOTS.map((spot) => ({ spot, pattern: wordPattern(specificWords(spot.keywords)) }));

interface Mentions {
  weight: number;
  count: number;
}

/** Every story counts once, however many feeds carry it. */
function countMentions(pattern: RegExp | null, stories: Story[]): Mentions {
  const found: Mentions = { weight: 0, count: 0 };
  if (!pattern) return found;
  for (const story of stories) {
    if (!pattern.test(story.title)) continue;
    found.count += 1;
    found.weight += LEVEL_WEIGHT[story.level];
  }
  return found;
}

function hotspots(stories: Story[], board: Board): WallHotspot[] {
  return hotspotPatterns.map(({ spot, pattern }) => {
    const found = countMentions(pattern, stories);
    const activity: WallHotspot['activity'] = found.weight >= 8 ? 3 : found.weight >= 3 ? 2 : found.weight >= 1 ? 1 : 0;
    return {
      id: spot.id,
      name: spot.name,
      lat: spot.lat,
      lon: spot.lon,
      baseline: spot.escalationScore ?? 0,
      activity,
      mentions: found.count,
      // The story no other screen shows; the frame puts a region's story there when the place has none of its own.
      story: board.hotspotStories.get(spot.id) ?? null,
    };
  });
}

// ── Country news pressure ───────────────────────────────────────────────────

// Countries of the risk index that no curated hotspot stands for.
const COUNTRY_WORDS: Record<string, readonly string[]> = {
  MM: ['myanmar', 'burma', 'burmese'],
  CU: ['cuba', 'cuban', 'havana'],
  IN: ['india', 'indian', 'modi', 'new delhi'],
  BR: ['brazil', 'brazilian', 'lula'],
  KR: ['south korea', 'south korean', 'seoul'],
  PL: ['poland', 'polish', 'warsaw'],
  FR: ['france', 'french', 'macron', 'paris'],
  DE: ['germany', 'german', 'berlin', 'merz'],
  JP: ['japan', 'japanese', 'tokyo'],
  SD: ['sudan', 'sudanese', 'khartoum', 'darfur'],
};

const countryPatterns = new Map<string, RegExp>();
{
  const words = new Map<string, string[]>(Object.entries(COUNTRY_WORDS).map(([iso2, list]) => [iso2, [...list]]));
  for (const spot of INTEL_HOTSPOTS) {
    // Hubs like Wall Street or Silicon Valley say nothing about a country's stability.
    if (spot.escalationScore === undefined && ['dc', 'silicon_valley', 'wall_street', 'houston'].includes(spot.id)) continue;
    for (const iso2 of getHotspotCountries(spot.id)) {
      words.set(iso2, [...(words.get(iso2) ?? []), ...specificWords(spot.keywords)]);
    }
  }
  for (const [iso2, list] of words) {
    const pattern = wordPattern(list);
    if (pattern) countryPatterns.set(iso2, pattern);
  }
}

/** How loudly serious headlines of the last two days name each country. */
function countryNews(stories: Story[]): Map<string, number> {
  const news = new Map<string, number>();
  for (const [iso2, pattern] of countryPatterns) news.set(iso2, countMentions(pattern, stories).weight);
  return news;
}

// ── Other sources ───────────────────────────────────────────────────────────

function quakes(value: unknown, now: number): WallQuake[] {
  return asArray(asRecord(value).earthquakes)
    .map((raw): WallQuake => {
      const quake = asRecord(raw);
      const location = asRecord(quake.location);
      return {
        id: asString(quake.id),
        place: asString(quake.place),
        magnitude: asNumber(quake.magnitude),
        depthKm: asNumber(quake.depthKm),
        lat: asNumber(location.latitude, Number.NaN),
        lon: asNumber(location.longitude, Number.NaN),
        at: asNumber(quake.occurredAt),
      };
    })
    .filter((quake) => quake.magnitude >= 4.5 && now - quake.at < 72 * HOUR && Number.isFinite(quake.lat) && Number.isFinite(quake.lon))
    .sort((a, b) => b.at - a.at)
    .slice(0, 40);
}

function naturalEvents(value: unknown): WallNaturalEvent[] {
  return asArray(asRecord(value).events)
    .map((raw) => asRecord(raw))
    // Icebergs fill the list and mean nothing on a situation wall.
    .filter((event) => event.closed !== true && asString(event.category) !== 'seaLakeIce')
    .map((event): WallNaturalEvent => ({
      id: asString(event.id),
      title: decodeEntities(asString(event.title)).replace(/^[^\p{L}\p{N}]+/u, '').trim(),
      category: asString(event.category),
      lat: asNumber(event.lat, Number.NaN),
      lon: asNumber(event.lon, Number.NaN),
      at: asNumber(event.date),
      alert: asString(event.alertLevel).toLowerCase(),
    }))
    .filter((event) => event.title && Number.isFinite(event.lat) && Number.isFinite(event.lon))
    .sort((a, b) => b.at - a.at)
    .slice(0, 25);
}

const TRENDS: Record<string, WallRisk['trend']> = {
  TREND_DIRECTION_RISING: 1,
  TREND_DIRECTION_FALLING: -1,
};

/**
 * Without a conflict-event account the index rests on its baseline and the
 * travel advisories, so many countries share a score. Among equals the one in
 * the news comes first, then the one with the higher baseline.
 */
function riskScores(value: unknown, news: Map<string, number>): WallRisk[] {
  return asArray(asRecord(value).ciiScores)
    .map((raw) => {
      const score = asRecord(raw);
      const iso2 = asString(score.region).toUpperCase();
      const entry: WallRisk = {
        iso2,
        score: Math.round(asNumber(score.combinedScore)),
        trend: TRENDS[asString(score.trend)] ?? 0,
        news: Math.round(news.get(iso2) ?? 0),
      };
      return { entry, baseline: asNumber(score.staticBaseline) };
    })
    .filter(({ entry }) => /^[A-Z]{2}$/.test(entry.iso2))
    .sort((a, b) => b.entry.score - a.entry.score || b.entry.news - a.entry.news || b.baseline - a.baseline)
    .map(({ entry }) => entry);
}

const SEVERITY_LEVELS: Record<string, WallCondition['level']> = {
  SEVERITY_LEVEL_LOW: 1,
  SEVERITY_LEVEL_MEDIUM: 2,
  SEVERITY_LEVEL_HIGH: 3,
  SEVERITY_LEVEL_CRITICAL: 4,
};

function condition(value: unknown): WallCondition {
  const global = asArray(asRecord(value).strategicRisks).map(asRecord).find((risk) => asString(risk.region) === 'global');
  if (!global) return { level: 1, score: -1 };
  return { level: SEVERITY_LEVELS[asString(global.level)] ?? 1, score: Math.round(asNumber(global.score, -1)) };
}

function downsample(values: number[], points: number): number[] {
  if (values.length <= points) return values;
  const step = (values.length - 1) / (points - 1);
  return Array.from({ length: points }, (_, index) => values[Math.round(index * step)] ?? 0);
}

function pickQuotes(value: unknown, wanted: ReadonlyArray<readonly [symbol: string, label: string]>): WallQuote[] {
  const bySymbol = new Map(asArray(asRecord(value).quotes).map((raw) => {
    const quote = asRecord(raw);
    return [asString(quote.symbol), quote] as const;
  }));
  const out: WallQuote[] = [];
  for (const [symbol, label] of wanted) {
    const quote = bySymbol.get(symbol);
    if (!quote || !(asNumber(quote.price) > 0)) continue;
    const spark = asArray(quote.sparkline).filter((point): point is number => typeof point === 'number' && Number.isFinite(point));
    out.push({ symbol, label, price: asNumber(quote.price), change: asNumber(quote.change), spark: downsample(spark, 32) });
  }
  return out;
}

// What this household follows; the dashboard's other ninety symbols stay out.
const INDICES = [['^GDAXI', 'DAX'], ['^GSPC', 'S&P 500'], ['^IXIC', 'NASDAQ']] as const;
const CRYPTO = [['BTC', 'BITCOIN']] as const;
const CURRENCY_AND_GAS = [['EURUSD=X', 'EUR/USD'], ['TTF=F', 'GAS TTF']] as const;

function theaters(value: unknown): WallTheater[] {
  return asArray(asRecord(value).theaters).map((raw): WallTheater => {
    const theater = asRecord(raw);
    return {
      id: asString(theater.theater).replace(/-theater$/, ''),
      level: asString(theater.postureLevel),
      flights: asNumber(theater.activeFlights),
      vessels: asNumber(theater.trackedVessels),
    };
  }).filter((theater) => theater.id);
}

// ── Frame ───────────────────────────────────────────────────────────────────

const SHORT_WAIT_MS = 6_000;
const DIGEST_WAIT_MS = 20_000;
const STORY_MAX_AGE_HOURS = 48;
const LEAD_HEADLINES = 6;
const SECURITY_HEADLINES = 4;
const REGIONAL_HEADLINES = 4;

interface StoryBoard {
  key: string;
  stories: Story[];
  board: Board;
  lead: Story[];
}

let storyBoardCache: StoryBoard | null = null;

/**
 * Stories and their places, computed once per digest. All three views read the
 * same result, which is what keeps a story from showing up on two screens.
 */
function storyBoard(digest: unknown, digestAt: number, germanFeed: RawItem[], now: number): StoryBoard {
  const lead = germanHeadlines(germanFeed, now, LEAD_HEADLINES);
  const key = `${digestAt}:${lead.map((story) => story.id).join(',')}`;
  if (storyBoardCache?.key === key) return storyBoardCache;
  const all = buildStories(digestItems(digest), digestAt, STORY_MAX_AGE_HOURS, 'en', true);
  // What the German lead column already tells is not told again in English on another screen.
  const told = toldInGerman(all, lead.map((story) => story.title));
  const stories = all.filter((story) => !told.has(story.id));
  // The busiest hotspot picks its story first. Only places the map visits get one: a quiet place
  // that is never in focus would take its story off the wall (Houston took the Tesla/SpaceX story so).
  const matchers = hotspotPatterns
    .map(({ spot, pattern }) => ({ id: spot.id, pattern, weight: countMentions(pattern, stories).weight, baseline: spot.escalationScore ?? 0 }))
    .filter((entry) => entry.weight >= 1 && (entry.baseline >= 3 || entry.weight >= 8))
    .sort((a, b) => b.weight - a.weight);
  storyBoardCache = { key, stories, board: allocate(stories, matchers), lead };
  return storyBoardCache;
}

/** German text where a translation was posted; the English original otherwise. */
function present(story: Story, translations: Map<string, Translation>): Story {
  const german = story.lang === 'en' ? translations.get(story.id)?.de : undefined;
  return german ? { ...story, title: fixGerman(german), lang: 'de' } : story;
}

/**
 * The region columns as they stand right now. Each region reserved more candidates than it shows; shown is what is
 * there in German and is a crisis, the gravest first. Where the translating model said so, its word on crisis,
 * region and level overrules the word lists. What is still English waits in `pending` for its translation.
 */
function regionColumns(board: Board, translations: Map<string, Translation>): NonNullable<WallFrame['regions']> {
  const columns = new Map<string, Story[]>(REGION_KEYS.map((key) => [key, []]));
  const pending: Story[] = [];
  for (const key of REGION_KEYS) {
    for (const story of board.regions.get(key) ?? []) {
      const verdict = translations.get(story.id);
      if (!verdict && story.lang === 'en') {
        pending.push(story);
        continue;
      }
      if (verdict?.crisis === false) continue;
      const level = (verdict?.level ?? story.level) as Story['level'];
      const shown = present(story, translations);
      if (GERMAN_NO_CRISIS.test(shown.title)) continue;
      // The column: the translating model's word first; else the place the German headline names, where that is
      // another region than the feed's ("Mpox-Ausbruch in Toronto" came from a Latin American newsroom).
      const named = regionOfTitle(shown.title, key);
      const region = verdict?.region && columns.has(verdict.region) ? verdict.region : named && columns.has(named) ? named : key;
      const place = placeOfTitle(story.title, region);
      columns.get(region)?.push({ ...shown, level, ...(place ? { place } : {}) });
    }
  }
  return {
    columns: REGION_KEYS.map((key) => ({ key, items: (columns.get(key) ?? []).sort((a, b) => b.level - a.level || b.score - a.score).slice(0, REGION_ROWS) })),
    pending,
  };
}

async function translations(): Promise<Map<string, Translation>> {
  try {
    return await loadTranslations(redis);
  } catch {
    return new Map();
  }
}

// A ticker with fewer German headlines than this shows the English ones as well: if the translating job stops,
// the line must not run empty.
const TICKER_GERMAN_MIN = 5;

/** The wall speaks German: of a list, what is there in German; the rest goes to `pending` for its translation. */
function germanOnly(stories: Story[], pending: Story[], atLeast: number): Story[] {
  const german = stories.filter((story) => story.lang === 'de');
  if (german.length < atLeast) return stories;
  pending.push(...stories.filter((story) => story.lang !== 'de'));
  return german;
}

async function composeFrame(view: WallView): Promise<WallFrame> {
  const now = Date.now();
  // Started together so one slow source does not delay the rest.
  const digestRead = read('digest', DIGEST_WAIT_MS);
  const riskRead = read('risk', SHORT_WAIT_MS);
  const [digest, risk, german, tagesschau, spiegel] = await Promise.all([
    digestRead, riskRead, translations(), readFeed(TAGESSCHAU, SHORT_WAIT_MS), readFeed(SPIEGEL, SHORT_WAIT_MS),
  ]);
  const germanFeed = [...feedItems(tagesschau, 100), ...feedItems(spiegel, 96)];
  const { stories, board, lead } = storyBoard(digest, states.get('digest')?.loadedAt ?? 0, germanFeed, now);
  const show = (story: Story): Story => present(story, german);

  const frame: WallFrame = {
    view,
    generatedAt: now,
    ready: stories.length > 0,
    condition: condition(risk),
    ticker: [],
  };

  if (view === 'map') {
    const [quakeData, naturalData, theaterData] = await Promise.all([
      read('quakes', SHORT_WAIT_MS), read('natural', SHORT_WAIT_MS), read('theaters', SHORT_WAIT_MS),
    ]);
    const waiting: Story[] = [];
    frame.ticker = germanOnly(board.tickerWorld.map(show), waiting, TICKER_GERMAN_MIN);
    frame.map = {
      quakes: quakes(quakeData, now),
      natural: naturalEvents(naturalData),
      // A place whose story is still English shows how often it is named until the German text is there.
      hotspots: hotspots(stories, board).map((spot) => {
        const story = spot.story ? show(spot.story) : null;
        if (story && story.lang !== 'de') waiting.push(story);
        if (story && story.lang === 'de') return { ...spot, story };
        // No story of its own in German: the newest of the region columns' stories about the place that is
        // (those wait for their translation in the list of the second screen).
        const echo = (board.hotspotEchoes.get(spot.id) ?? []).filter((candidate) => german.get(candidate.id)?.crisis !== false).map(show).find((candidate) => candidate.lang === 'de');
        return { ...spot, story: echo ?? null };
      }),
      risk: riskScores(risk, countryNews(stories)),
      theaters: theaters(theaterData),
    };
    frame.pending = waiting;
  } else if (view === 'ops') {
    const [heise, regional, quoteData, commodityData, cryptoData] = await Promise.all([
      readFeed(HEISE_SECURITY, SHORT_WAIT_MS), (REGION.url ? readFeed(REGION, SHORT_WAIT_MS) : Promise.resolve<FeedItem[]>([])),
      read('quotes', SHORT_WAIT_MS), read('commodities', SHORT_WAIT_MS), read('crypto', SHORT_WAIT_MS),
    ]);
    const newest = (entries: FeedItem[], maxAgeHours: number): Story[] =>
      buildStories(feedItems(entries, 100), now, maxAgeHours, 'de').sort((a, b) => b.publishedAt - a.publishedAt);
    // The national feed carries some regional items too: what stands in the lead column is not repeated beside it.
    const inLead = new Set(lead.map((story) => story.title));
    const waiting: Story[] = [];
    frame.ticker = germanOnly(board.tickerBusiness.map(show), waiting, TICKER_GERMAN_MIN);
    frame.pending = waiting;
    frame.ops = {
      headlines: lead,
      risk: riskScores(risk, countryNews(stories)).slice(0, 10),
      quotes: [...pickQuotes(quoteData, INDICES), ...pickQuotes(cryptoData, CRYPTO), ...pickQuotes(commodityData, CURRENCY_AND_GAS)],
      regional: newest(regional, 48).filter((story) => !inLead.has(story.title)).slice(0, REGIONAL_HEADLINES),
      security: newest(heise, 96).slice(0, SECURITY_HEADLINES),
    };
    // The crisis regions take turns with the main page on the same screen.
    frame.regions = regionColumns(board, german);
  }
  // The home screen takes its content from /api/wall/status; from here it only needs the title bar's figures.
  return frame;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function isWallView(value: string): value is WallView {
  return (WALL_VIEWS as readonly string[]).includes(value);
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const view = new URL(req.url).searchParams.get('view') ?? '';
  if (!isWallView(view)) return json({ error: 'unknown_view' }, 400);
  return json(await composeFrame(view));
}
