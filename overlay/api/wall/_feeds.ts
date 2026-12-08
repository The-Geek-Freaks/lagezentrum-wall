/**
 * German feeds for the wall display, read directly.
 *
 * The fork's digest ranks with an English classifier and keeps twenty items per
 * category, so German newsrooms hardly surface in it, and its RSS proxy only
 * passes hosts of its own catalog (heise is not one). These few fixed addresses
 * are fetched here instead; nothing a caller sends decides what is fetched.
 */

export interface FeedSpec {
  name: string;
  url: string;
  /** Only entries whose address matches: a section of a feed that carries more. */
  only?: RegExp;
  /** How long a reading holds; the default suits small feeds. */
  ttlMs?: number;
}

export interface FeedItem {
  title: string;
  source: string;
  publishedAt: number;
  /** Position in the feed, 0 first: newsrooms order their top feeds by weight. */
  rank: number;
}

export const TAGESSCHAU: FeedSpec = { name: 'Tagesschau', url: 'https://www.tagesschau.de/infoservices/alle-meldungen-100~rss2.xml' };
export const SPIEGEL: FeedSpec = { name: 'Der Spiegel', url: 'https://www.spiegel.de/schlagzeilen/tops/index.rss' };
// The regional desk of the state the house stands in: REGIONAL's own feed, its the region section. The page tagesschau.de
// keeps for the region takes one or two items a day (on 8 December 2026 at noon its newest was 27 hours old).
export const REGION: FeedSpec = { name: process.env.LZ_REGIONAL_NAME ?? 'REGIONAL', url: process.env.LZ_REGIONAL_FEED ?? '', ttlMs: 15 * 60_000 };
export const HEISE_SECURITY: FeedSpec = { name: 'heise Security', url: 'https://www.heise.de/security/feed.xml' };

const TTL_MS = 5 * 60_000;
const TIMEOUT_MS = 15_000;
const MAX_ITEMS = 30;

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };

function plain(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
      if (body.startsWith('#')) {
        const code = body[1]?.toLowerCase() === 'x' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
      }
      return ENTITIES[body.toLowerCase()] ?? match;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function field(block: string, names: readonly string[]): string {
  for (const name of names) {
    const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
    if (match?.[1]) return match[1];
  }
  return '';
}

/** RSS 2.0, RSS 1.0 (RDF) and Atom, as far as a headline list needs them: title and time of each entry. */
export function parseFeed(xml: string, source: string, only?: RegExp): FeedItem[] {
  const items: FeedItem[] = [];
  for (const block of xml.split(/<(?:item|entry)(?=[\s>])/i).slice(1)) {
    const title = plain(field(block, ['title']));
    const publishedAt = Date.parse(plain(field(block, ['pubDate', 'dc:date', 'updated', 'published'])));
    if (!title || !Number.isFinite(publishedAt)) continue;
    // The entry's address: RDF names it on the item itself, the others in a link.
    const address = /^[^>]*\brdf:about="([^"]+)"/.exec(block)?.[1] ?? plain(field(block, ['link', 'guid']));
    if (only && !only.test(address)) continue;
    items.push({ title, source, publishedAt, rank: items.length });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

interface FeedState {
  items: FeedItem[];
  loadedAt: number;
  inflight: Promise<void> | null;
}

const states = new Map<string, FeedState>();

function refresh(spec: FeedSpec): Promise<void> {
  const state = states.get(spec.url) ?? { items: [], loadedAt: 0, inflight: null };
  states.set(spec.url, state);
  state.inflight ??= (async () => {
    try {
      const resp = await fetch(spec.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Lagezentrum/1.0; private wall display)', Accept: 'application/rss+xml, application/atom+xml, application/xml' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!resp.ok) throw new Error(`status ${resp.status}`);
      const items = parseFeed(await resp.text(), spec.name, spec.only);
      if (items.length === 0) throw new Error('no entries');
      state.items = items;
      state.loadedAt = Date.now();
    } catch (error) {
      console.warn(`[wall] feed ${spec.name} failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      state.inflight = null;
    }
  })();
  return state.inflight;
}

/** Cached entries of a feed; refreshes in the background and waits only for the very first load. */
export async function readFeed(spec: FeedSpec, firstLoadWaitMs: number): Promise<FeedItem[]> {
  const state = states.get(spec.url);
  if (state && state.loadedAt > 0 && Date.now() - state.loadedAt < (spec.ttlMs ?? TTL_MS)) return state.items;
  const pending = refresh(spec);
  if (!state || state.loadedAt === 0) {
    await Promise.race([pending, new Promise((resolve) => setTimeout(resolve, firstLoadWaitMs))]);
  }
  return states.get(spec.url)?.items ?? [];
}
