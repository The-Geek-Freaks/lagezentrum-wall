// A stand-in for the whole stack, to look at the wall without Docker, Redis or a homelab:
// serves the built wall display and answers its three requests with example data.
//
//   node demo/server.mjs [dist-folder] [port]        default: source/dist, 8791
//
// then open  http://localhost:8791/?wall=map  ·  ?wall=ops  ·  ?wall=home
//
// The example data lies in demo/fixtures. Every time in it is moved forward to "now" with each answer,
// so the pages never look stale. Nothing here is real: the place, the names, the headlines and all
// figures are invented; only public facts (earthquakes, market quotes, the country index) were kept
// from the day the data was made.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(process.argv[2] ?? join(here, '..', 'source', 'dist'));
const port = Number(process.argv[3] ?? process.env.PORT ?? 8791);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const DAY = 86_400_000;

if (!existsSync(join(dist, 'wall.html'))) {
  console.error(`No wall.html in ${dist}. Build it first:  scripts/assemble.sh && (cd source && npm ci && npx vite build --config vite.wall.config.ts)`);
  process.exit(1);
}

/**
 * The example data with its times moved to now. What happened "so long ago" (a headline, a reading) moves by the
 * exact span since the data was made; what belongs to a day's plan (an appointment, the hourly weather, sunrise,
 * a warning's hours, the morning report) moves by whole days and keeps its time of day.
 */
function fixture(name) {
  const { capturedAt, data } = JSON.parse(readFileSync(join(here, 'fixtures', `${name}.json`), 'utf8'));
  const now = Date.now();
  const startOfDay = (stamp) => new Date(stamp).setHours(0, 0, 0, 0);
  const days = Math.round((startOfDay(now) - startOfDay(capturedAt)) / DAY);
  const daily = (key, owner) => ['from', 'until', 'sunrise', 'sunset', 'nextAt'].includes(key)
    || (key === 'at' && ['events', 'hourly', 'haUpdates'].includes(owner)) || (key === 'reportedAt' && owner === 'lab');
  const move = (value, key, owner) => {
    if (Array.isArray(value)) return value.map((entry) => move(entry, key, owner));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name_, entry]) => [name_, move(entry, name_, key)]));
    // Milliseconds since 1970 in this century: a moment.
    if (typeof value === 'number' && value > 1.5e12 && value < 2.2e12) return daily(key, owner) ? value + days * DAY : value + (now - capturedAt);
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(Date.parse(`${value}T12:00:00`) + days * DAY).toLocaleDateString('sv-SE');
    return value;
  };
  return move(data, '', '');
}

createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const send = (code, body, type = 'application/json') => {
    response.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
    response.end(body);
  };
  if (url.pathname === '/api/wall/frame') {
    const view = ['map', 'ops', 'home'].includes(url.searchParams.get('view') ?? '') ? url.searchParams.get('view') : 'map';
    return send(200, JSON.stringify({ ...fixture(`frame-${view}`), generatedAt: Date.now() }));
  }
  if (url.pathname === '/api/wall/status') {
    if (request.method !== 'GET') return send(501, JSON.stringify({ error: 'the demo only answers; a reporter needs the real stack' }));
    return send(200, JSON.stringify({ ...fixture('status'), generatedAt: Date.now() }));
  }
  if (url.pathname === '/api/wall/outside') return send(200, JSON.stringify(fixture('outside')));
  if (url.pathname.startsWith('/api/')) return send(404, JSON.stringify({ error: 'not part of the demo' }));

  const wanted = normalize(join(dist, url.pathname === '/' ? 'wall.html' : url.pathname));
  if (!wanted.startsWith(dist) || !existsSync(wanted) || !statSync(wanted).isFile()) return send(404, 'not found', 'text/plain');
  send(200, readFileSync(wanted), TYPES[extname(wanted)] ?? 'application/octet-stream');
}).listen(port, '127.0.0.1', () => {
  console.log(`Lagezentrum demo on http://localhost:${port}/?wall=map  (also ?wall=ops, ?wall=home)`);
});
