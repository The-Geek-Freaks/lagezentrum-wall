/**
 * GET /api/wall/outside   what is in the air around the town (Lagezentrum fork)
 *
 * Two public sources, read from here and kept for a while, so the television
 * never talks to them itself:
 *   aircraft  adsb.lol, everything it hears within 100 km (half a minute)
 *   rain      the German weather service's radar composite through Bright Sky:
 *             one picture of the 200 km around the town, and the next two
 *             hours over the town itself (five minutes)
 *
 * Only the town's coordinates go out, rounded to a hundredth of a degree: the
 * same that the weather forecast is asked with. Nothing a caller sends decides
 * what is fetched. Runs in the Node sidecar.
 */

import { gunzipSync } from 'node:zlib';
import type { WallOutside } from '../../shared/wall-frame';
import { cleanText, jsonResponse as json } from './_redis';

const LAT = 52.52;
const LON = 13.405;
const RADIUS_KM = 100;
const NM_KM = 1.852;
const PLANES_URL = `https://api.adsb.lol/v2/point/${LAT}/${LON}/${Math.round(RADIUS_KM / NM_KM)}`;
const RADAR_URL = `https://api.brightsky.dev/radar?lat=${LAT}&lon=${LON}&format=plain`;
const PLANES_TTL_MS = 30_000;
const RADAR_TTL_MS = 5 * 60_000;
const TIMEOUT_MS = 8_000;
const MAX_PLANES = 14;
// The radar picture is 201 cells of one kilometre a side; the wall gets it as 50 cells of four.
const RADAR_SIZE = 50;
// The radar counts hundredths of a millimetre per five minutes.
const TO_MM_PER_HOUR = 0.12;
// Where a cell's level begins, in mm per hour: level 1 is a trace, level 9 a cloudburst.
const LEVELS = [0.1, 0.5, 1, 2, 4, 8, 15, 30, 60];

type Planes = WallOutside['planes'];
interface Kept<T> { at: number; value: T }

let planes: Kept<Planes> | null = null;
let radar: Kept<{ picture: WallOutside['radar']; nowcast: number[] }> | null = null;
let planesBusy = false;
let radarBusy = false;

/**
 * The radar service answers its plain format only compressed. The sidecar's fetch neither asks for
 * that nor unpacks it, so this does both; a fetch that has already unpacked the answer is left alone.
 */
async function getJson(url: string): Promise<unknown> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(url, { signal: abort.signal, headers: { Accept: 'application/json', 'Accept-Encoding': 'gzip', 'User-Agent': 'wall-display/1.0' } });
    if (!resp.ok) throw new Error(`status ${resp.status}`);
    const bytes = Buffer.from(await resp.arrayBuffer());
    const packed = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    return JSON.parse((packed ? gunzipSync(bytes) : bytes).toString('utf8'));
  } finally {
    clearTimeout(timer);
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

async function readPlanes(): Promise<Planes> {
  const answer = record(await getJson(PLANES_URL));
  const list = Array.isArray(answer.ac) ? answer.ac : [];
  return list
    .map((raw) => {
      const entry = record(raw);
      const distance = finite(entry.dst);
      const bearing = finite(entry.dir);
      // On the ground it is a vehicle at an airfield, not something overhead.
      const altitude = finite(entry.alt_baro);
      const seen = finite(entry.seen_pos);
      if (distance === null || bearing === null || altitude === null || (seen !== null && seen > 60)) return null;
      const name = cleanText(entry.flight, 9) || cleanText(entry.r, 9) || cleanText(entry.hex, 6).toUpperCase();
      return { id: name.toUpperCase(), type: cleanText(entry.t, 5).toUpperCase(), altFt: Math.round(altitude), km: Math.round(distance * NM_KM), bearing: Math.round(bearing), track: Math.round(finite(entry.track) ?? bearing) };
    })
    .filter((entry): entry is Planes[number] => entry !== null && entry.id !== '' && entry.km <= RADIUS_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, MAX_PLANES);
}

function grid(frame: unknown): number[][] {
  const rows = record(frame).precipitation_5;
  return Array.isArray(rows) ? rows.filter((row): row is number[] => Array.isArray(row)) : [];
}

function level(mmPerHour: number): number {
  let reached = 0;
  for (const from of LEVELS) {
    if (mmPerHour >= from) reached += 1;
  }
  return reached;
}

async function readRadar(now: number): Promise<{ picture: WallOutside['radar']; nowcast: number[] }> {
  // The service knows five-minute pictures; ask for the one that holds now.
  const stamp = (at: number): string => new Date(Math.floor(at / 300_000) * 300_000).toISOString().replace('.000Z', 'Z');
  const [area, point] = await Promise.all([
    getJson(`${RADAR_URL}&distance=${RADIUS_KM * 1000}&date=${stamp(now)}&last_date=${stamp(now)}`),
    getJson(`${RADAR_URL}&distance=2000&date=${stamp(now)}&last_date=${stamp(now + 2 * 3_600_000)}`),
  ]);

  let picture: WallOutside['radar'] = null;
  const frame = (Array.isArray(record(area).radar) ? record(area).radar as unknown[] : [])[0];
  const cells = grid(frame);
  if (cells.length >= RADAR_SIZE) {
    const block = cells.length / RADAR_SIZE;
    let text = '';
    for (let row = 0; row < RADAR_SIZE; row += 1) {
      for (let column = 0; column < RADAR_SIZE; column += 1) {
        // The mean of the block: a single wet kilometre does not paint four.
        let sum = 0;
        let count = 0;
        for (let y = Math.floor(row * block); y < Math.floor((row + 1) * block); y += 1) {
          for (let x = Math.floor(column * block); x < Math.floor((column + 1) * block); x += 1) {
            const value = cells[y]?.[x];
            if (typeof value === 'number' && value >= 0) {
              sum += value;
              count += 1;
            }
          }
        }
        text += String(level(count > 0 ? (sum / count) * TO_MM_PER_HOUR : 0));
      }
    }
    const taken = Date.parse(String(record(frame).timestamp ?? ''));
    picture = { size: RADAR_SIZE, cells: text, at: Number.isFinite(taken) ? taken : now };
  }

  // Over the town: the mean of the few cells around it, picture by picture.
  const nowcast = (Array.isArray(record(point).radar) ? record(point).radar as unknown[] : []).slice(0, 25).map((entry) => {
    const values = grid(entry).flat().filter((value) => typeof value === 'number' && value >= 0);
    return values.length > 0 ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * TO_MM_PER_HOUR * 100) / 100 : 0;
  });
  return { picture, nowcast };
}

/** What is kept, at once; whatever is too old is fetched anew behind the answer, so a slow source never holds the wall up. */
function outside(now: number): WallOutside {
  if (!planesBusy && (!planes || now - planes.at > PLANES_TTL_MS)) {
    planesBusy = true;
    void readPlanes().then((value) => { planes = { at: Date.now(), value }; }).catch(() => undefined).finally(() => { planesBusy = false; });
  }
  if (!radarBusy && (!radar || now - radar.at > RADAR_TTL_MS)) {
    radarBusy = true;
    void readRadar(now).then((value) => { radar = { at: Date.now(), value }; }).catch(() => undefined).finally(() => { radarBusy = false; });
  }
  // Aircraft from five minutes ago are somewhere else by now; rain from half an hour ago has moved on.
  const freshPlanes = planes && now - planes.at < 5 * 60_000 ? planes : null;
  const freshRadar = radar && now - radar.at < 30 * 60_000 ? radar : null;
  return {
    at: now,
    planes: freshPlanes?.value ?? [],
    planesAt: freshPlanes?.at ?? 0,
    nowcast: freshRadar?.value.nowcast ?? [],
    radar: freshRadar?.value.picture ?? null,
  };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const first = outside(Date.now());
  // Nothing kept yet and the first fetch under way: wait a moment for it instead of answering empty.
  if ((planesBusy && !planes) || (radarBusy && !radar)) {
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    return json(outside(Date.now()));
  }
  return json(first);
}
