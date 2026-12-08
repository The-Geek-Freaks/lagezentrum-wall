/**
 * German texts for English headlines, kept in one Redis key.
 * Written by /api/wall/translate, read by /api/wall/frame.
 */

const KEY = 'lz:wall:translations:v1';
const KEEP_S = 14 * 24 * 3600;
const MAX_ENTRIES = 800;
const READ_TTL_MS = 30_000;

export interface Translation {
  de: string;
  at: number;
  /** Optional verdicts of whoever translated, with a model that reads the headline: is it a crisis, where, how grave (0 to 4). */
  crisis?: boolean;
  region?: string;
  level?: number;
}

type Redis = (command: string[]) => Promise<unknown>;

let cache: { at: number; entries: Map<string, Translation> } | null = null;

/** `fresh` skips the half-minute memo, for the writer that is about to merge into the stored state. */
export async function loadTranslations(redis: Redis, fresh = false): Promise<Map<string, Translation>> {
  if (!fresh && cache && Date.now() - cache.at < READ_TTL_MS) return cache.entries;
  const raw = await redis(['GET', KEY]);
  const entries = new Map<string, Translation>();
  if (typeof raw === 'string') {
    for (const [id, value] of Object.entries(JSON.parse(raw) as Record<string, Translation>)) {
      if (typeof value?.de === 'string' && typeof value.at === 'number') entries.set(id, value);
    }
  }
  cache = { at: Date.now(), entries };
  return entries;
}

export async function saveTranslations(redis: Redis, entries: Map<string, Translation>): Promise<void> {
  // Headlines leave the wall within two days; the newest few hundred are plenty.
  const newest = [...entries.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES);
  await redis(['SET', KEY, JSON.stringify(Object.fromEntries(newest)), 'EX', String(KEEP_S)]);
  cache = { at: Date.now(), entries: new Map(newest) };
}
