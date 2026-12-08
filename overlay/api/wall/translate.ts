/**
 * GET  /api/wall/translate   English headlines now on the wall that have no German text yet
 * POST /api/wall/translate   German texts for them
 *
 * The wall itself has no language model. A job that does (on a machine of the homelab) asks here what is missing, translates, and
 * posts the result; the frames show German where it exists and English until
 * then. If the job stops, nothing breaks: new headlines simply stay English.
 *
 *   GET  -> { "items": [ { "id": "1a2b3c4d", "text": "UK to deliver ..." } ] }
 *   POST    { "items": [ { "id": "1a2b3c4d", "de": "Großbritannien liefert ..." } ] }
 *        -> { "ok": true, "stored": 1 }      header X-Lagezentrum-Token required
 *
 * An item may also carry what the translating model thinks of the headline; each
 * of the three is optional and overrules the wall's own word lists where given:
 *   "crisis": true|false                 an armed conflict, attack, coup, unrest, disaster or epidemic, yes or no
 *   "region": "middleeast"|"europe"|"asia"|"africa"|"us"|"latam"   where it happens
 *   "level":  0..4                       how grave (4 critical)
 *
 * Runs in the Node sidecar; it is not an edge function.
 */

import { WALL_VIEWS, type WallFrame, type WallHeadline } from '../../shared/wall-frame';
import { cleanText, jsonResponse, redis, sameToken } from './_redis';
import { fixGerman, REGION_KEYS } from './_stories';
import { loadTranslations, saveTranslations, type Translation } from './_translations';

const LOCAL_BASE = `http://127.0.0.1:${process.env.LOCAL_API_PORT ?? '46123'}`;
const MAX_PENDING = 40;
const MAX_POSTED = 80;
const MAX_GERMAN_CHARS = 240;

async function frame(view: string): Promise<WallFrame | null> {
  try {
    const token = process.env.LOCAL_API_TOKEN ?? '';
    const resp = await fetch(`${LOCAL_BASE}/api/wall/frame?view=${view}`, {
      headers: token ? { 'x-worldmonitor-local-token': token } : {},
      signal: AbortSignal.timeout(30_000),
    });
    return resp.ok ? await resp.json() as WallFrame : null;
  } catch {
    return null;
  }
}

/** Every headline the three views show right now. */
function shown(frames: Array<WallFrame | null>): WallHeadline[] {
  const out: WallHeadline[] = [];
  for (const entry of frames) {
    if (!entry) continue;
    out.push(...entry.ticker, ...(entry.pending ?? []));
    for (const column of entry.regions?.columns ?? []) out.push(...column.items);
    // What a region column holds back until it is there in German.
    out.push(...(entry.regions?.pending ?? []));
    for (const spot of entry.map?.hotspots ?? []) {
      if (spot.story) out.push(spot.story);
    }
  }
  return out;
}

async function pending(): Promise<Response> {
  const frames = await Promise.all(WALL_VIEWS.map((view) => frame(view)));
  const seen = new Set<string>();
  const items: Array<{ id: string; text: string }> = [];
  for (const headline of shown(frames)) {
    if (headline.lang !== 'en' || seen.has(headline.id)) continue;
    seen.add(headline.id);
    items.push({ id: headline.id, text: headline.title });
    if (items.length >= MAX_PENDING) break;
  }
  return jsonResponse({ items });
}

async function store(req: Request): Promise<Response> {
  const expected = process.env.LZ_INGEST_TOKEN ?? '';
  if (!expected) return jsonResponse({ error: 'ingest_disabled' }, 503);
  if (!sameToken(req.headers.get('X-Lagezentrum-Token') ?? '', expected)) return jsonResponse({ error: 'forbidden' }, 403);

  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > 64_000) return jsonResponse({ error: 'too_large' }, 413);
    body = JSON.parse(text);
  } catch {
    return jsonResponse({ error: 'invalid_json' }, 400);
  }
  const posted = Array.isArray((body as { items?: unknown } | null)?.items) ? (body as { items: unknown[] }).items : [];
  const accepted: Array<[id: string, entry: Omit<Translation, 'at'>]> = [];
  for (const raw of posted.slice(0, MAX_POSTED)) {
    const entry = raw as { id?: unknown; de?: unknown; crisis?: unknown; region?: unknown; level?: unknown } | null;
    const id = typeof entry?.id === 'string' && /^[0-9a-f]{8}$/.test(entry.id) ? entry.id : '';
    const de = fixGerman(cleanText(entry?.de, MAX_GERMAN_CHARS));
    if (!id || de.length < 3) continue;
    const verdict: Omit<Translation, 'at'> = { de };
    if (typeof entry?.crisis === 'boolean') verdict.crisis = entry.crisis;
    if (typeof entry?.region === 'string' && REGION_KEYS.includes(entry.region)) verdict.region = entry.region;
    if (typeof entry?.level === 'number' && Number.isInteger(entry.level) && entry.level >= 0 && entry.level <= 4) verdict.level = entry.level;
    accepted.push([id, verdict]);
  }
  if (accepted.length === 0) return jsonResponse({ error: 'nothing_usable' }, 400);
  try {
    const translations = await loadTranslations(redis, true);
    const now = Date.now();
    for (const [id, entry] of accepted) translations.set(id, { ...entry, at: now });
    await saveTranslations(redis, translations);
  } catch {
    return jsonResponse({ error: 'store_unavailable' }, 503);
  }
  return jsonResponse({ ok: true, stored: accepted.length });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'POST') return store(req);
  if (req.method !== 'GET') return jsonResponse({ error: 'method_not_allowed' }, 405);
  return pending();
}
