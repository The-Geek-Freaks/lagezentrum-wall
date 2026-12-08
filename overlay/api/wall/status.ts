/**
 * GET  /api/wall/status   system status strip of the wall display (Lagezentrum fork)
 * POST /api/wall/status   the homelab reports agent and container states
 *
 * Two independent halves:
 *   servers  probed from here with a plain TCP connect, so the strip shows a
 *            host as down even when nothing reports any more.
 *   agents   reported by a small job on the Atlas VM, which is the only place
 *            that sees the agents' shared ledger. A report older than a few minutes is
 *            shown as "unbekannt", never as the last known good state.
 *
 * The page gets states and short labels only. Runs in the Node sidecar; it is
 * not an edge function.
 */

import { connect } from 'node:net';
import type { WallAgenda, WallCluster, WallCube, WallDefense, WallDns, WallEnergy, WallFlow, WallHouse, WallLab, WallLimits, WallLocal, WallMetricGroup, WallNet, WallPersonal, WallSource, WallStatus, WallStatusItem, WallStatusState, WallUpdateRun, WallWarning, WallWeather } from '../../shared/wall-frame';
import { actionItems } from './_actions';
import { incidentSignature, settleIncidents, type FoundIncident, type IncidentMemory, type Settled } from './_incidents';
import { cleanText, jsonResponse as json, redis, sameToken } from './_redis';

const AGENTS: ReadonlyArray<readonly [id: string, name: string]> = [
  ['atlas', 'ATLAS'],
  ['codex', 'CODEX'],
  ['claude-desktop', 'CLAUDE'],
  ['scout', 'SCOUT'],
  // The agent is called Iris; Helper is the software she runs on and her name in the agents' shared ledger.
  ['helper', 'IRIS'],
];

// id:host[:name], comma separated. The id is the key the container watcher reports counts under.
const DEFAULT_SERVERS = '10:192.0.2.10:ALPHA,11:192.0.2.11:BRAVO,12:192.0.2.12:CHARLIE,13:192.0.2.13:DELTA';
const PROBE_PORTS = [80, 443, 22];
const PROBE_TIMEOUT_MS = 1500;
const PROBE_TTL_MS = 20_000;
const REPORT_KEY = 'lz:wall:herd:v1';
const REPORT_KEEP_S = 6 * 3600;
const AGENTS_FRESH_MS = 5 * 60_000;
const CONTAINERS_FRESH_MS = 15 * 60_000;
const LOCAL_FRESH_MS = 45 * 60_000;
const SEVERITIES = ['minor', 'moderate', 'severe', 'extreme'];
const STATES: readonly WallStatusState[] = ['ok', 'busy', 'idle', 'warn', 'down', 'unknown'];

interface SiteReport {
  receivedAt: number;
  /** Sections taken over from an earlier report because this one came without them: when they were read. */
  heldAt?: Partial<Record<'house' | 'flow' | 'energy', number>>;
  agents: Record<string, { state: WallStatusState; detail: string }>;
  containers: Record<string, string>;
  containersAt: number;
  local: WallLocal | null;
  metrics: WallMetricGroup[];
  incidents: ReportedIncident[];
  energy: WallEnergy | null;
  flow: WallFlow | null;
  agenda: WallAgenda | null;
  defense: WallDefense | null;
  weather: WallWeather | null;
  dns: WallDns | null;
  lab: WallLab | null;
  net: WallNet | null;
  cluster: WallCluster | null;
  personal: WallPersonal | null;
  limits: WallLimits | null;
  forge: WallCube | null;
  house: WallHouse | null;
  haUpdates: WallUpdateRun | null;
  sources: WallSource[];
}

type ReportedIncident = FoundIncident;

// ── Servers ─────────────────────────────────────────────────────────────────

interface ServerTarget {
  id: string;
  host: string;
  name: string;
}

function serverTargets(): ServerTarget[] {
  return (process.env.LZ_SERVERS || DEFAULT_SERVERS)
    .split(',')
    .map((entry) => entry.trim().split(':'))
    .filter((parts) => /^[\w.-]{1,8}$/.test(parts[0] ?? '') && /^[\w.-]{1,64}$/.test(parts[1] ?? ''))
    .map(([id = '', host = '', name = '']) => ({ id, host, name: /^[\w .-]{1,14}$/.test(name) ? name : `UNRAID .${id}` }));
}

/** True when the host answers at all: an open port and a refused one both prove it is up. */
function probePort(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    let settled = false;
    const finish = (up: boolean): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(up);
    };
    socket.setTimeout(PROBE_TIMEOUT_MS, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', (error: NodeJS.ErrnoException) => finish(error.code === 'ECONNREFUSED'));
  });
}

async function probeHost(host: string): Promise<boolean> {
  for (const port of PROBE_PORTS) {
    if (await probePort(host, port)) return true;
  }
  return false;
}

let probeCache: { at: number; up: Map<string, boolean> } | null = null;
let probeInflight: Promise<Map<string, boolean>> | null = null;

async function probeServers(targets: ServerTarget[]): Promise<Map<string, boolean>> {
  if (probeCache && Date.now() - probeCache.at < PROBE_TTL_MS) return probeCache.up;
  probeInflight ??= (async () => {
    try {
      const results = await Promise.all(targets.map(async (target) => [target.id, await probeHost(target.host)] as const));
      const up = new Map(results);
      probeCache = { at: Date.now(), up };
      return up;
    } finally {
      probeInflight = null;
    }
  })();
  return probeInflight;
}

// ── Report storage (Redis through the REST proxy) ───────────────────────────

let reportCache: { at: number; report: SiteReport | null } | null = null;

async function readReport(): Promise<SiteReport | null> {
  if (reportCache && Date.now() - reportCache.at < 10_000) return reportCache.report;
  let report: SiteReport | null = null;
  try {
    const raw = await redis(['GET', REPORT_KEY]);
    if (typeof raw === 'string') report = JSON.parse(raw) as SiteReport;
  } catch (error) {
    console.warn(`[wall] status report unreadable: ${error instanceof Error ? error.message : String(error)}`);
  }
  reportCache = { at: Date.now(), report };
  return report;
}

// ── Ingest ──────────────────────────────────────────────────────────────────

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function parseMetrics(value: unknown): WallMetricGroup[] {
  return asArray(value).slice(0, 10).map((raw): WallMetricGroup => {
    const group = asRecord(raw);
    return {
      title: cleanText(group.title, 28),
      items: asArray(group.items).slice(0, 9).map((entry) => {
        const item = asRecord(entry);
        const bar = typeof item.bar === 'number' && item.bar >= 0 ? Math.min(1, item.bar) : -1;
        return {
          label: cleanText(item.label, 26),
          value: cleanText(item.value, 22),
          state: STATES.find((candidate) => candidate === item.state) ?? 'ok',
          bar,
        };
      }).filter((item) => item.label && item.value),
    };
  }).filter((group) => group.title && group.items.length > 0);
}

function parseIncidents(value: unknown): ReportedIncident[] {
  return asArray(value).slice(0, 8).map((raw): ReportedIncident => {
    const entry = asRecord(raw);
    return {
      id: cleanText(entry.id, 48).replace(/[^\w.-]/g, '-'),
      title: cleanText(entry.title, 90),
      detail: cleanText(entry.detail, 140),
      severity: entry.severity === 'crit' ? 'crit' : 'warn',
      owner: cleanText(entry.owner, 40),
      since: typeof entry.since === 'number' && entry.since > 0 ? entry.since : 0,
    };
  }).filter((incident) => incident.id && incident.title);
}

/** Weather as the reporter read it; null without a present temperature. */
function parseWeather(value: unknown): WallWeather | null {
  const record = asRecord(value);
  const degrees = (entry: unknown): number | null => (typeof entry === 'number' && entry > -80 && entry < 70 ? entry : null);
  const amount = (entry: unknown): number => (typeof entry === 'number' && Number.isFinite(entry) && entry >= 0 ? entry : 0);
  const temp = degrees(record.temp);
  if (temp === null) return null;
  return {
    place: cleanText(record.place, 24),
    temp,
    feels: degrees(record.feels) ?? temp,
    code: Math.round(amount(record.code)),
    wind: amount(record.wind),
    min: degrees(record.min) ?? temp,
    max: degrees(record.max) ?? temp,
    sunrise: amount(record.sunrise),
    sunset: amount(record.sunset),
    hourly: asArray(record.hourly).slice(0, 76)
      .map((raw) => { const entry = asRecord(raw); return { at: amount(entry.at), temp: degrees(entry.temp), rain: Math.min(200, amount(entry.rain)), snow: entry.snow === true }; })
      .filter((entry): entry is { at: number; temp: number; rain: number; snow: boolean } => entry.at > 0 && entry.temp !== null),
    days: asArray(record.days).slice(0, 5)
      .map((raw) => {
        const entry = asRecord(raw);
        return { date: typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date) ? entry.date : '', min: degrees(entry.min), max: degrees(entry.max), code: Math.round(amount(entry.code)), rain: Math.min(2000, amount(entry.rain)) };
      })
      .filter((entry): entry is { date: string; min: number; max: number; code: number; rain: number } => entry.date !== '' && entry.min !== null && entry.max !== null),
  };
}

const ADDRESS = /^[0-9a-f.:]{3,45}$/i;

/** What the firewall turned away; null when the reporter sent no count. */
function parseDefense(value: unknown): WallDefense | null {
  const record = asRecord(value);
  const count = (entry: unknown): number => (typeof entry === 'number' && Number.isFinite(entry) && entry >= 0 ? entry : 0);
  if (typeof record.lastHour !== 'number') return null;
  return {
    lastHour: Math.round(count(record.lastHour)),
    perMinute: count(record.perMinute),
    sources: Math.round(count(record.sources)),
    today: Math.round(count(record.today)),
    lines: asArray(record.lines).slice(0, 4)
      .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 12), count: Math.round(count(entry.count)) }; })
      .filter((entry) => entry.name),
    ports: asArray(record.ports).slice(0, 8)
      .map((raw) => { const entry = asRecord(raw); return { port: Math.round(count(entry.port)), count: Math.round(count(entry.count)) }; })
      .filter((entry) => entry.port > 0 && entry.port < 65536),
    series: asArray(record.series).slice(-192).map((entry) => Math.round(count(entry))),
    recent: asArray(record.recent).slice(-16)
      .map((raw) => { const entry = asRecord(raw); return { at: count(entry.at), src: cleanText(entry.src, 45), port: Math.round(count(entry.port)), line: cleanText(entry.line, 12), cc: cleanText(entry.cc, 2) }; })
      .filter((entry) => entry.at > 0 && ADDRESS.test(entry.src)),
    crowdsec: asArray(record.crowdsec).slice(0, 8)
      .map((raw) => { const entry = asRecord(raw); return { ip: cleanText(entry.ip, 45), reason: cleanText(entry.reason, 60), country: cleanText(entry.country, 2), at: cleanText(entry.at, 25) }; })
      .filter((entry) => entry.reason),
    crowdsecCount: Math.round(count(record.crowdsecCount)),
    countries: asArray(record.countries).slice(0, 16)
      .map((raw) => { const entry = asRecord(raw); return { code: cleanText(entry.code, 2).toUpperCase(), count: Math.round(count(entry.count)) }; })
      .filter((entry) => /^[A-Z]{2}$/.test(entry.code) && entry.count > 0),
  };
}

/** The DNS filter's totals; null without a number of queries. */
function parseDns(value: unknown): WallDns | null {
  const record = asRecord(value);
  const count = (entry: unknown): number => (typeof entry === 'number' && Number.isFinite(entry) && entry >= 0 ? entry : 0);
  if (typeof record.queries !== 'number') return null;
  return {
    queries: Math.round(count(record.queries)),
    blocked: Math.round(count(record.blocked)),
    avgMs: count(record.avgMs),
    series: asArray(record.series).slice(-48).map((entry) => Math.round(count(entry))),
    blockedSeries: asArray(record.blockedSeries).slice(-48).map((entry) => Math.round(count(entry))),
    topBlocked: asArray(record.topBlocked).slice(0, 6)
      .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 60), count: Math.round(count(entry.count)) }; })
      .filter((entry) => entry.name),
  };
}

/** A number within bounds, or `otherwise`. */
function bounded(entry: unknown, low: number, high: number, otherwise: number): number {
  return typeof entry === 'number' && Number.isFinite(entry) && entry >= low && entry <= high ? entry : otherwise;
}

const PETABYTE = 1e15;

/** Storage, backups, disks, the VM and the scheduled jobs; null without a single volume or backup. */
function parseLab(value: unknown): WallLab | null {
  const record = asRecord(value);
  const volumes = asArray(record.volumes).slice(0, 12)
    .map((raw) => {
      const entry = asRecord(raw);
      return {
        host: cleanText(entry.host, 8),
        name: cleanText(entry.name, 28),
        pct: bounded(entry.pct, 0, 100, -1),
        freeBytes: bounded(entry.freeBytes, 0, PETABYTE, -1),
        capBytes: bounded(entry.capBytes, 0, PETABYTE, -1),
        perDayBytes: bounded(entry.perDayBytes, -PETABYTE, PETABYTE, 0),
        trendDays: Math.round(bounded(entry.trendDays, 0, 400, 0)),
        fullDays: bounded(entry.fullDays, 0, 100_000, -1),
      };
    })
    .filter((entry) => entry.name && entry.pct >= 0);
  const backups = asArray(record.backups).slice(0, 6)
    .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 18), ageHours: bounded(entry.ageHours, 0, 100_000, -1), limitHours: bounded(entry.limitHours, 1, 10_000, -1) }; })
    .filter((entry) => entry.name && entry.ageHours >= 0 && entry.limitHours > 0);
  if (volumes.length === 0 && backups.length === 0) return null;
  const disks = asRecord(record.disks);
  const vm = asRecord(record.vm);
  const jobs = asRecord(record.jobs);
  const whole = (entry: unknown): number => Math.round(bounded(entry, 0, 1e6, 0));
  return {
    volumes,
    backups,
    disks: typeof disks.ok === 'number' ? { ok: whole(disks.ok), flagged: whole(disks.flagged), noData: whole(disks.noData) } : null,
    vm: typeof vm.memBytes === 'number' ? {
      memBytes: bounded(vm.memBytes, 0, PETABYTE, -1),
      memFreeBytes: bounded(vm.memFreeBytes, 0, PETABYTE, -1),
      swapBytes: bounded(vm.swapBytes, 0, PETABYTE, -1),
      swapUsedBytes: bounded(vm.swapUsedBytes, 0, PETABYTE, -1),
      oomKills: Math.round(bounded(vm.oomKills, 0, 1e6, -1)),
      oomAt: bounded(vm.oomAt, 1, 1e14, 0),
      cpuPct: bounded(vm.cpuPct, 0, 100, -1),
      uptimeS: bounded(vm.uptimeS, 0, 1e9, -1),
    } : null,
    hosts: asArray(record.hosts).slice(0, 6)
      .map((raw) => {
        const entry = asRecord(raw);
        return { id: cleanText(entry.id, 8), uptimeS: bounded(entry.uptimeS, 0, 1e9, -1), stopped: asArray(entry.stopped).slice(0, 3).map((name) => cleanText(name, 28)).filter(Boolean) };
      })
      .filter((entry) => entry.id),
    jobs: typeof jobs.total === 'number' ? {
      total: whole(jobs.total),
      failing: asArray(jobs.failing).slice(0, 4)
        .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 44), errors: whole(entry.errors) }; })
        .filter((entry) => entry.name && entry.errors > 0),
    } : null,
    datasets: asArray(record.datasets).slice(0, 6)
      .map((raw) => { const entry = asRecord(raw); return { pool: cleanText(entry.pool, 12), name: cleanText(entry.name, 24), bytes: bounded(entry.bytes, 0, PETABYTE, -1) }; })
      .filter((entry) => entry.name && entry.bytes > 0),
    reportedAt: bounded(record.reportedAt, 1, 1e14, 0),
  };
}

/** The phone cluster's own warnings and its copies; null when the reporter sent neither. */
function parseCluster(value: unknown): WallCluster | null {
  const record = asRecord(value);
  if (!Array.isArray(record.alerts) && typeof record.copies !== 'number') return null;
  return {
    alerts: asArray(record.alerts).slice(0, 3)
      .map((raw) => { const entry = asRecord(raw); return { text: cleanText(entry.text, 160), at: cleanText(entry.at, 8) }; })
      .filter((entry) => entry.text),
    phones: asArray(record.phones).slice(0, 12)
      .map((raw) => {
        const entry = asRecord(raw);
        return { name: cleanText(entry.name, 24), down: entry.down === true, cpu: bounded(entry.cpu, 0, 100, 0), tempC: bounded(entry.tempC, -20, 120, 0), ramPct: Math.round(bounded(entry.ramPct, 0, 100, 0)), battery: bounded(entry.battery, 0, 100, -1), charging: entry.charging === true, throttled: entry.throttled === true };
      })
      .filter((entry) => entry.name),
    short: asArray(record.short).slice(0, 4)
      .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 44), running: Math.round(bounded(entry.running, 0, 1000, 0)), wanted: Math.round(bounded(entry.wanted, 0, 1000, 0)) }; })
      .filter((entry) => entry.name && entry.wanted > entry.running),
    copies: Math.round(bounded(record.copies, 0, 1000, 0)),
    copiesHealthy: Math.round(bounded(record.copiesHealthy, 0, 1000, 0)),
  };
}

/** Dates, tasks, the watch's figures, waiting orders; null when the reporter sent none of it. */
function parsePersonal(value: unknown): WallPersonal | null {
  const record = asRecord(value);
  const events = asArray(record.events).slice(0, 10)
    .map((raw) => { const entry = asRecord(raw); return { at: bounded(entry.at, 1, 1e14, 0), allDay: entry.allDay === true, title: cleanText(entry.title, 70), calendar: cleanText(entry.calendar, 16) }; })
    .filter((entry) => entry.at > 0 && entry.title);
  const todos = asArray(record.todos).slice(0, 8)
    .map((raw) => { const entry = asRecord(raw); return { list: cleanText(entry.list, 16), title: cleanText(entry.title, 70) }; })
    .filter((entry) => entry.title);
  const body: Record<string, number> = {};
  for (const [key, figure] of Object.entries(asRecord(record.body))) {
    if (/^[a-zA-Z0-9]{2,16}$/.test(key) && typeof figure === 'number' && Number.isFinite(figure)) body[key] = figure;
  }
  const orders = asArray(record.orders).slice(0, 16)
    .map((raw) => { const entry = asRecord(raw); return { text: cleanText(entry.text, 90), waiting: entry.waiting === true, openedAt: bounded(entry.openedAt, 1, 1e14, 0), reason: cleanText(entry.reason, 32) }; })
    .filter((entry) => entry.text);
  if (events.length + todos.length + orders.length + Object.keys(body).length === 0) return null;
  return {
    events, todos, todoCount: Math.round(bounded(record.todoCount, 0, 1000, todos.length)), body: Object.keys(body).length > 0 ? body : null,
    orders, orderCount: Math.round(bounded(record.orderCount, 0, 1000, orders.length)),
  };
}

function parseLimits(value: unknown): WallLimits | null {
  const record = asRecord(value);
  if (typeof record.sevenDayPct !== 'number' && typeof record.fiveHourPct !== 'number') return null;
  return {
    fiveHourPct: bounded(record.fiveHourPct, 0, 1000, -1),
    fiveHourResetsAt: bounded(record.fiveHourResetsAt, 1, 1e14, 0),
    sevenDayPct: bounded(record.sevenDayPct, 0, 1000, -1),
    sevenDayResetsAt: bounded(record.sevenDayResetsAt, 1, 1e14, 0),
    measuredAt: bounded(record.measuredAt, 1, 1e14, 0),
    creditExpires: typeof record.creditExpires === 'string' && DAY.test(record.creditExpires) ? record.creditExpires : '',
    stage: /^[a-z_]{2,12}$/.test(String(record.stage ?? '')) ? String(record.stage) : '',
    available: asArray(record.available).slice(0, 6).map(String).filter((name) => /^[a-z_]{2,12}$/.test(name)),
    pausedUntil: bounded(record.pausedUntil, 1, 1e14, 0),
    gptOkAt: bounded(record.gptOkAt, 1, 1e14, 0),
  };
}

function parseCube(value: unknown): WallCube | null {
  const record = asRecord(value);
  if (typeof record.state !== 'string') return null;
  return {
    state: record.state === 'up' || record.state === 'down' ? record.state : 'unknown',
    since: bounded(record.since, 1, 1e14, 0),
    checkedAt: bounded(record.checkedAt, 1, 1e14, 0),
    ports: asArray(record.ports).slice(0, 8).filter((port): port is number => typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65536),
  };
}

function parseHouse(value: unknown): WallHouse | null {
  const record = asRecord(value);
  if (Object.keys(record).length === 0) return null;
  return {
    updates: Math.round(bounded(record.updates, 0, 10_000, 0)),
    core: /^[0-9][0-9a-z.]{2,15}$/.test(String(record.core ?? '')) ? String(record.core) : '',
    entities: Math.round(bounded(record.entities, 0, 1e6, 0)),
    humidity: bounded(record.humidity, 0, 100, -1),
    voc: bounded(record.voc, 0, 1e6, -1),
    pm: bounded(record.pm, 0, 100_000, -1),
    iaq: bounded(record.iaq, 0, 1000, -1),
    fridge: typeof record.fridge === 'number' ? bounded(record.fridge, -60, 60, 0) : null,
    freezer: typeof record.freezer === 'number' ? bounded(record.freezer, -60, 60, 0) : null,
    bellAt: bounded(record.bellAt, 1, 1e14, 0),
    ...(typeof record.airHigh === 'boolean' ? { airHigh: record.airHigh, pmMean: bounded(record.pmMean, 0, 100_000, -1) } : {}),
    ...(typeof record.pmAt === 'number' ? { pmAt: bounded(record.pmAt, 1, 1e14, 0) } : {}),
    contacts: asArray(record.contacts).slice(0, 12)
      .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 24), kind: entry.kind === 'window' ? 'window' as const : 'door' as const, open: entry.open === true, since: bounded(entry.since, 1, 1e14, 0) }; })
      .filter((entry) => entry.name),
    alarm: /^[a-z_]{3,24}$/.test(String(record.alarm ?? '')) ? String(record.alarm) : '',
    lights: typeof asRecord(record.lights).on === 'number' ? { on: Math.round(bounded(asRecord(record.lights).on, 0, 100_000, 0)) } : null,
    rooms: asArray(record.rooms).slice(0, 12)
      .map((raw) => {
        const entry = asRecord(raw);
        const degrees = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? bounded(value, -100, 100, 0) : null);
        return {
          name: cleanText(entry.name, 24), temp: degrees(entry.temp),
          ...(typeof entry.hum === 'number' ? { hum: bounded(entry.hum, 0, 100, 0) } : {}),
          ...(Array.isArray(entry.series) ? { series: entry.series.slice(-48).map(degrees) } : {}),
        };
      })
      .filter((entry) => entry.name),
    batteries: asArray(record.batteries).slice(0, 8)
      .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 28), pct: bounded(entry.pct, 0, 100, 0), since: bounded(entry.since, 1, 1e14, 0) }; })
      .filter((entry) => entry.name),
  };
}

/** The network's figures; null when the reporter sent neither a line nor a switch. */
function parseNet(value: unknown): WallNet | null {
  const record = asRecord(value);
  const lines = asArray(record.lines).slice(0, 4)
    .map((raw) => {
      const entry = asRecord(raw);
      return {
        name: cleanText(entry.name, 12),
        delayMs: bounded(entry.delayMs, 0, 60_000, -1),
        lossPct: bounded(entry.lossPct, 0, 100, -1),
        downMbit: bounded(entry.downMbit, 0, 100_000, -1),
        upMbit: bounded(entry.upMbit, 0, 100_000, -1),
        history: asArray(entry.history).slice(-48).map((rate) => bounded(rate, 0, 100_000, -1)),
      };
    })
    .filter((entry) => entry.name);
  const switches = asArray(record.switches).slice(0, 4)
    .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 24), ports: Math.round(bounded(entry.ports, 1, 512, 0)), portsUp: Math.round(bounded(entry.portsUp, 0, 512, 0)) }; })
    .filter((entry) => entry.name && entry.ports > 0);
  if (lines.length === 0 && switches.length === 0) return null;
  return {
    lines,
    switches,
    uptimes: asArray(record.uptimes).slice(0, 8)
      .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 24), hours: bounded(entry.hours, 0, 1e6, -1) }; })
      .filter((entry) => entry.name && entry.hours >= 0),
    devices: Math.round(bounded(record.devices, 0, 100_000, -1)),
    cable: typeof asRecord(record.cable).channels === 'number' ? {
      channels: Math.round(bounded(asRecord(record.cable).channels, 0, 200, 0)),
      locked: Math.round(bounded(asRecord(record.cable).locked, 0, 200, 0)),
      snrMin: bounded(asRecord(record.cable).snrMin, -100, 100, 0),
      powerMin: bounded(asRecord(record.cable).powerMin, -100, 100, 0),
      powerMax: bounded(asRecord(record.cable).powerMax, -100, 100, 0),
    } : null,
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Waste collection, deadlines, holidays; null when the reporter sent none of it. */
function parseAgenda(value: unknown): WallAgenda | null {
  const record = asRecord(value);
  const day = (entry: unknown): string => (typeof entry === 'string' && DAY.test(entry) ? entry : '');
  const spans = (list: unknown): WallAgenda['holidays'] => asArray(list).slice(0, 4)
    .map((raw) => { const entry = asRecord(raw); return { name: cleanText(entry.name, 40), from: day(entry.from), to: day(entry.to) || day(entry.from) }; })
    .filter((entry) => entry.name && entry.from);
  const agenda: WallAgenda = {
    waste: asArray(record.waste).slice(0, 5)
      .map((raw) => { const entry = asRecord(raw); return { date: day(entry.date), bins: asArray(entry.bins).slice(0, 4).map((bin) => cleanText(bin, 20)).filter(Boolean) }; })
      .filter((entry) => entry.date && entry.bins.length > 0),
    deadlines: asArray(record.deadlines).slice(0, 5)
      .map((raw) => { const entry = asRecord(raw); return { date: day(entry.date), title: cleanText(entry.title, 120) }; })
      .filter((entry) => entry.date && entry.title),
    holidays: spans(record.holidays),
    breaks: spans(record.breaks),
  };
  return agenda.waste.length + agenda.deadlines.length + agenda.holidays.length + agenda.breaks.length > 0 ? agenda : null;
}

/** The house's power draw; null unless at least the present draw is a sane number. */
function parseEnergy(value: unknown): WallEnergy | null {
  const record = asRecord(value);
  const watts = (entry: unknown): number | null => (typeof entry === 'number' && Number.isFinite(entry) && entry >= -100_000 && entry <= 100_000 ? Math.round(entry) : null);
  const power = watts(record.power);
  if (power === null) return null;
  const amount = (entry: unknown): number => (typeof entry === 'number' && Number.isFinite(entry) && entry >= 0 ? entry : -1);
  const step = typeof record.stepMinutes === 'number' && record.stepMinutes >= 1 && record.stepMinutes <= 120 ? record.stepMinutes : 15;
  return {
    power,
    readAt: typeof record.readAt === 'number' && record.readAt > 0 ? record.readAt : 0,
    series: asArray(record.series).slice(-192).map((entry) => { const point = watts(entry); return point === null || point < 0 ? -1 : point; }),
    stepMinutes: step,
    seriesEnd: typeof record.seriesEnd === 'number' && record.seriesEnd > 0 ? record.seriesEnd : Date.now(),
    meterKwh: amount(record.meterKwh),
    todayKwh: amount(record.todayKwh),
  };
}

/** Weather warnings for the town and the homelab's own findings, as the reporter sends them. */
function parseFlow(value: unknown): WallFlow | null {
  const record = asRecord(value);
  const watts = (entry: unknown): number => Math.round(bounded(entry, -100_000, 100_000, 0));
  if (typeof record.gridW !== 'number' || !Number.isFinite(record.gridW)) return null;
  return {
    gridW: watts(record.gridW),
    phases: asArray(record.phases).slice(0, 3).map(watts),
    gridAt: bounded(record.gridAt, 1, 1e14, 0),
    feedInKwh: bounded(record.feedInKwh, 0, 1e9, -1),
    limitW: Math.round(bounded(record.limitW, 0, 100_000, -1)),
    trimming: record.trimming === true,
    feeders: asArray(record.feeders).slice(0, 6)
      .map((raw) => {
        const entry = asRecord(raw);
        return {
          name: cleanText(entry.name, 20), soc: bounded(entry.soc, 0, 100, -1), sunW: watts(entry.sunW), chargeW: watts(entry.chargeW), dischargeW: watts(entry.dischargeW), outW: watts(entry.outW), mode: cleanText(entry.mode, 24),
          ...(typeof entry.kwh === 'number' ? { kwh: bounded(entry.kwh, 0, 1000, 0) } : {}),
          ...(typeof entry.tempC === 'number' ? { tempC: bounded(entry.tempC, -50, 150, 0) } : {}),
        };
      })
      .filter((entry) => entry.name),
    known: Math.round(bounded(record.known, 0, 10, 0)),
    givenW: Math.round(bounded(record.givenW, 0, 100_000, -1)),
    gridSource: record.gridSource === 'meter' ? 'meter' : 'computed',
    offline: asArray(record.offline).slice(0, 6).map((name) => cleanText(name, 28)).filter(Boolean),
  };
}

function parseUpdateRun(value: unknown): WallUpdateRun | null {
  const record = asRecord(value);
  const at = bounded(record.at, 1, 1e14, 0);
  if (at <= 0) return null;
  const lines = (entry: unknown): string[] => asArray(entry).slice(0, 6).map((line) => cleanText(line, 120)).filter(Boolean);
  return {
    at, nextAt: bounded(record.nextAt, 1, 1e14, 0), done: Math.round(bounded(record.done, 0, 999, 0)), held: Math.round(bounded(record.held, 0, 999, 0)),
    problems: lines(record.problems), waiting: lines(record.waiting),
  };
}

function parseSources(value: unknown): WallSource[] {
  return asArray(value).slice(0, 12).map((raw): WallSource => {
    const entry = asRecord(raw);
    return { id: cleanText(entry.id, 16), name: cleanText(entry.name, 18), at: bounded(entry.at, 1, 1e14, 0), maxAgeS: bounded(entry.maxAgeS, 60, 30 * 86_400, 3600) };
  }).filter((source) => source.id && source.name);
}

function parseLocal(value: unknown): WallLocal | null {
  const record = asRecord(value);
  const place = cleanText(record.place, 24);
  const warnings: WallWarning[] = [];
  for (const raw of asArray(record.warnings).slice(0, 4)) {
    const entry = asRecord(raw);
    const headline = cleanText(entry.headline, 80);
    const severity = SEVERITIES.find((candidate) => candidate === entry.severity) ?? 'minor';
    const from = typeof entry.from === 'number' ? entry.from : 0;
    const until = typeof entry.until === 'number' ? entry.until : 0;
    if (headline) warnings.push({ headline, severity, from, until });
  }
  // Longer than the page shows: it cuts at a clause, and needs the words to do that.
  const homelab = asArray(record.homelab).map((line) => cleanText(line, 160)).filter(Boolean).slice(0, 3);
  const homelabOpen = Math.round(bounded(record.homelabOpen, 0, 1000, 0));
  return place || warnings.length > 0 || homelab.length > 0 || homelabOpen > 0 ? { place, warnings, homelab, homelabOpen } : null;
}

function parseReport(body: unknown): SiteReport | null {
  const record = asRecord(body);
  const agents: SiteReport['agents'] = {};
  for (const [id] of AGENTS) {
    const entry = asRecord(asRecord(record.agents)[id]);
    const state = STATES.find((candidate) => candidate === entry.state);
    if (state) agents[id] = { state, detail: cleanText(entry.detail, 28) };
  }
  const containers: SiteReport['containers'] = {};
  for (const [id, value] of Object.entries(asRecord(record.containers))) {
    if (/^\w{1,8}$/.test(id) && typeof value === 'string' && /^\d{1,4}\/\d{1,4}$/.test(value)) containers[id] = value;
  }
  const local = parseLocal(record.local);
  const metrics = parseMetrics(record.metrics);
  const incidents = parseIncidents(record.incidents);
  if (Object.keys(agents).length === 0 && Object.keys(containers).length === 0 && !local && metrics.length === 0) return null;
  const containersAgeS = typeof record.containersAgeS === 'number' && record.containersAgeS >= 0 ? record.containersAgeS : 0;
  const now = Date.now();
  return { receivedAt: now, agents, containers, containersAt: now - containersAgeS * 1000, local, metrics, incidents, energy: parseEnergy(record.energy), flow: parseFlow(record.flow), agenda: parseAgenda(record.agenda), defense: parseDefense(record.defense), weather: parseWeather(record.weather), dns: parseDns(record.dns), lab: parseLab(record.lab), net: parseNet(record.net), cluster: parseCluster(record.cluster), personal: parsePersonal(record.personal), limits: parseLimits(record.limits), forge: parseCube(record.forge), house: parseHouse(record.house), haUpdates: parseUpdateRun(record.haUpdates), sources: parseSources(record.sources) };
}

// How long sections of an earlier report may stand in for missing ones.
const HOLD_MS = 15 * 60_000;

async function ingest(req: Request): Promise<Response> {
  const expected = process.env.LZ_INGEST_TOKEN ?? '';
  if (!expected) return json({ error: 'ingest_disabled' }, 503);
  if (!sameToken(req.headers.get('X-Lagezentrum-Token') ?? '', expected)) return json({ error: 'forbidden' }, 403);
  let body: unknown;
  try {
    const text = await req.text();
    // The report carries a day of power readings, the firewall count and two days of weather by now.
    if (text.length > 48_000) return json({ error: 'too_large' }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  const record = asRecord(body);
  if (Array.isArray(record.known) || Array.isArray(record.forget)) return markKnown(record);
  if (record.personal === 'hide' || record.personal === 'show') return setPersonal(record.personal === 'hide');
  const report = parseReport(body);
  if (!report) return json({ error: 'empty_report' }, 400);
  // Home Assistant did not answer the reporter for a run or two (a restart): the house and the power keep what the
  // report before said, marked with when that was read, instead of turning into dashes.
  const previous = await readReport().catch(() => null);
  for (const key of ['house', 'flow', 'energy'] as const) {
    const readAt = previous?.heldAt?.[key] ?? previous?.receivedAt ?? 0;
    if (report[key] === null && previous && previous[key] !== null && report.receivedAt - readAt < HOLD_MS) {
      (report as unknown as Record<string, unknown>)[key] = previous[key];
      report.heldAt = { ...report.heldAt, [key]: readAt };
    }
  }
  try {
    await redis(['SET', REPORT_KEY, JSON.stringify(report), 'EX', String(REPORT_KEEP_S)]);
  } catch {
    return json({ error: 'store_unavailable' }, 503);
  }
  reportCache = { at: Date.now(), report };
  return json({ ok: true, agents: Object.keys(report.agents).length, containers: Object.keys(report.containers).length });
}

// ── Status ──────────────────────────────────────────────────────────────────

function serverItem(target: ServerTarget, up: boolean | undefined, report: SiteReport | null, now: number): WallStatusItem {
  const { name } = target;
  const tag = `.${target.id}`;
  if (up === undefined) return { id: target.id, name, state: 'unknown', detail: 'unbekannt' };
  if (!up) return { id: target.id, name, state: 'down', detail: `${tag} · offline` };
  const counts = report && now - report.containersAt < CONTAINERS_FRESH_MS ? report.containers[target.id] : undefined;
  if (!counts) return { id: target.id, name, state: 'ok', detail: `${tag} · online` };
  const [running, wanted] = counts.split('/').map(Number);
  const complete = running !== undefined && wanted !== undefined && running >= wanted;
  // Running and wanted containers, as Atlas' container watcher counted them.
  return { id: target.id, name, state: complete ? 'ok' : 'warn', detail: `${tag} · ${counts}` };
}

// ── Incidents ───────────────────────────────────────────────────────────────

const memory: IncidentMemory = { firstSeen: new Map(), raisedAt: new Map(), known: new Map() };
const MEMORY_KEY = 'lz:wall:incidents:v1';
const MEMORY_KEEP_S = 30 * 24 * 3600;
let memoryLoaded: Promise<void> | null = null;
// What the sources named at the last look, for marking one of them as known.
let lastFound: FoundIncident[] = [];

/** Times and marks survive a restart of the app: a deploy neither raises open incidents anew nor forgets what is known. */
function loadMemory(): Promise<void> {
  memoryLoaded ??= (async () => {
    try {
      const raw = await redis(['GET', MEMORY_KEY]);
      if (typeof raw !== 'string') return;
      const stored = asRecord(JSON.parse(raw));
      for (const [key, at] of Object.entries(asRecord(stored.raised))) {
        if (typeof at === 'number' && !memory.raisedAt.has(key)) memory.raisedAt.set(key, at);
      }
      for (const [id, signature] of Object.entries(asRecord(stored.known))) {
        if (typeof signature === 'string' && !memory.known.has(id)) memory.known.set(id, signature);
      }
    } catch {
      // Without the store, open incidents count as new and marks are gone: louder, never quieter.
    }
  })();
  return memoryLoaded;
}

async function saveMemory(): Promise<void> {
  const stored = { raised: Object.fromEntries(memory.raisedAt), known: Object.fromEntries(memory.known) };
  await redis(['SET', MEMORY_KEY, JSON.stringify(stored), 'EX', String(MEMORY_KEEP_S)]);
}

/**
 * What is wrong right now, from what this route knows itself (hosts it cannot
 * reach, containers the watcher misses, agents reported down) plus what the
 * homelab reports. An incident disappears as soon as its source stops naming it.
 */
function incidents(servers: WallStatusItem[], agents: WallStatusItem[], report: SiteReport | null, fresh: boolean, now: number): Settled {
  const found: FoundIncident[] = [];
  for (const server of servers) {
    if (server.state === 'down') {
      found.push({ id: `server-${server.id}`, title: `${server.name} ist nicht erreichbar`, detail: `Unraid .${server.id} antwortet auf keinem Port`, severity: 'crit', owner: '', since: 0 });
    } else if (server.state === 'warn') {
      found.push({ id: `containers-${server.id}`, title: `${server.name}: Container fehlen`, detail: `laufend/erwartet ${server.detail.split('· ')[1] ?? ''}`, severity: 'warn', owner: 'ATLAS · Container-Wächter', since: 0 });
    }
  }
  for (const agent of agents) {
    if (agent.state === 'down') found.push({ id: `agent-${agent.id}`, title: `${agent.name}: ${agent.detail}`, detail: 'Agent nicht arbeitsfähig', severity: 'crit', owner: '', since: 0 });
  }
  if (fresh && report) found.push(...report.incidents);
  lastFound = found;
  const settled = settleIncidents(found, memory, now, fresh && report !== null);
  if (settled.changed) void saveMemory().catch(() => undefined);
  return settled;
}

/**
 * `{"known":["zfs-10-big"]}` hides those incidents until their text or
 * severity changes; `{"forget":[…]}` shows them again.
 */
async function markKnown(record: Record<string, unknown>): Promise<Response> {
  await status();
  const ids = (value: unknown): string[] => asArray(value).filter((id): id is string => typeof id === 'string').slice(0, 16);
  const missing: string[] = [];
  for (const id of ids(record.known)) {
    const incident = lastFound.find((candidate) => candidate.id === id);
    if (incident) memory.known.set(id, incidentSignature(incident));
    else missing.push(id);
  }
  for (const id of ids(record.forget)) memory.known.delete(id);
  try {
    await saveMemory();
  } catch {
    return json({ error: 'store_unavailable' }, 503);
  }
  return json({ ok: true, known: [...memory.known.keys()], missing });
}

// Whether the personal part (dates, tasks, the watch, waiting orders) is switched off, for a recording in the studio.
const PERSONAL_KEY = 'lz:wall:personal:v1';
let personalHidden: boolean | null = null;

async function isPersonalHidden(): Promise<boolean> {
  if (personalHidden === null) {
    try {
      personalHidden = (await redis(['GET', PERSONAL_KEY])) === 'hide';
    } catch {
      // Without the store the default holds: shown.
      personalHidden = false;
    }
  }
  return personalHidden;
}

/** `{"personal":"hide"}` takes dates, tasks and the watch's figures off the wall until `{"personal":"show"}`. */
async function setPersonal(hide: boolean): Promise<Response> {
  try {
    await redis(['SET', PERSONAL_KEY, hide ? 'hide' : 'show']);
  } catch {
    return json({ error: 'store_unavailable' }, 503);
  }
  personalHidden = hide;
  return json({ ok: true, personal: hide ? 'hide' : 'show' });
}

async function status(): Promise<WallStatus> {
  const now = Date.now();
  const targets = serverTargets();
  const [up, report] = await Promise.all([
    probeServers(targets).catch(() => new Map<string, boolean>()),
    readReport(),
    loadMemory(),
  ]);
  const agentsFresh = report !== null && now - report.receivedAt < AGENTS_FRESH_MS;
  const agents = AGENTS.map(([id, name]): WallStatusItem => {
    const entry = agentsFresh ? report.agents[id] : undefined;
    return entry
      ? { id, name, state: entry.state, detail: entry.detail }
      : { id, name, state: 'unknown', detail: 'unbekannt' };
  });
  const servers = targets.map((target) => serverItem(target, up.get(target.id), report, now));
  const localFresh = report !== null && now - report.receivedAt < LOCAL_FRESH_MS;
  const settled = incidents(servers, agents, report, agentsFresh, now);
  const hidden = await isPersonalHidden();
  const base = {
    generatedAt: now,
    reportedAt: report?.receivedAt ?? 0,
    agents,
    servers,
    metrics: localFresh ? report.metrics ?? [] : [],
    incidents: settled.listed,
    known: settled.hidden.map((incident) => ({ id: incident.id, title: incident.title })),
    local: localFresh ? report.local ?? null : null,
    energy: localFresh ? report.energy ?? null : null,
    flow: localFresh ? report.flow ?? null : null,
    agenda: localFresh ? report.agenda ?? null : null,
    defense: localFresh ? report.defense ?? null : null,
    weather: localFresh ? report.weather ?? null : null,
    dns: localFresh ? report.dns ?? null : null,
    lab: localFresh ? report.lab ?? null : null,
    net: localFresh ? report.net ?? null : null,
    cluster: localFresh ? report.cluster ?? null : null,
    personal: localFresh && !hidden ? report.personal ?? null : null,
    personalHidden: hidden,
    limits: localFresh ? report.limits ?? null : null,
    forge: localFresh ? report.forge ?? null : null,
    house: localFresh ? report.house ?? null : null,
    held: localFresh ? report.heldAt ?? {} : {},
    haUpdates: localFresh ? report.haUpdates ?? null : null,
    // A report stored before this field existed has none.
    sources: localFresh ? report.sources ?? [] : [],
    containersAgeS: report ? Math.max(0, Math.round((now - report.containersAt) / 1000)) : -1,
  };
  return { ...base, actions: actionItems(base, now) };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'POST') return ingest(req);
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  return json(await status());
}
