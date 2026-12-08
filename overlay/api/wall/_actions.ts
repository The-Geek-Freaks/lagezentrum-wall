/**
 * The list on the right of the third screen, in three kinds:
 *
 * - `you` ("Du bist dran"): only what the owner himself has to do or answer.
 *   The count and the red frame are about these alone.
 * - `note` ("Beachten"): nobody has to act, but it is worth knowing. It ends
 *   with its source: a warning runs out, a window is shut.
 * - `atlas` ("Atlas kümmert sich"): what lies with the homelab's agent, and
 *   what he has to judge before anybody is asked to do anything.
 *
 * Learned on 8 December 2026: the list named an overdue deadline that Atlas
 * had long taken care of, and containers that had merely been restarted. So
 * every entry has a defined way to disappear, and nothing is "yours" before
 * somebody has looked at it. A source that has not delivered for longer than
 * its own rhythm allows drops out and is named as silent instead.
 *
 * Kept apart from the route so the rules can be tested: tests/wall-actions.test.mts.
 */

import { BINS_GONE_HOUR, BINS_OUT_HOUR, type WallAction, type WallActionKind, type WallArea, type WallStatus, type WallWarning } from '../../shared/wall-frame';

type Source = Omit<WallStatus, 'actions'>;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A title is one line on the wall. */
export const TITLE_MAX = 24;
/** A deadline is the owner's from this many days ahead. */
const DEADLINE_AHEAD_DAYS = 3;
/** A hint (containers missing after a restart) counts once it has stood this long; an outage counts at once. */
export const SETTLE_MS = 5 * 60_000;
/** The reporter sends every two minutes. */
const REPORT_LATE_MS = 6 * 60_000;
/** The week's quota is worth a line from here on; below, the page about the agents shows it. */
const QUOTA_NOTE_PCT = 90;
/** Below this the first storage unit feeds less into the house than it may. */
const FEED_FULL_W = 800;
// Below this it freezes or nearly does: an open window is then the owner's to shut.
const FROST_C = 3;
/** A battery that has been empty for longer than this is a device nobody uses, not news; a window "open" for longer is a broken contact. */
export const FLAT_NEWS_MS = 14 * DAY_MS;
export const OPEN_NEWS_MS = DAY_MS;
const OPEN_MIN_MS = 30 * 60_000;
const MAX_OF_KIND: Record<WallActionKind, number> = { you: 6, note: 5, atlas: 7 };

const berlinHour = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: 'numeric', hourCycle: 'h23' });
const berlinDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
const berlinClock = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
const berlinWeekday = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short' });
const shortDate = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit' });

function dayOf(date: string): number {
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
}

function daysUntil(date: string, now: number): number {
  return Math.round((dayOf(date) - dayOf(berlinDate.format(new Date(now)))) / DAY_MS);
}

/** The moment a clock in Germany shows `hour` on that day. */
function berlinAt(date: string, hour: number): number {
  const guess = dayOf(date) + hour * HOUR_MS;
  let ahead = Number(berlinHour.format(new Date(guess)).replace(/\D/g, '')) - hour;
  if (ahead < -12) ahead += 24;
  return guess - ahead * HOUR_MS;
}

/** A moment as the wall writes it: "12:00" today, "MO 16:32" within a week, "30.11." beyond. */
function stamp(at: number, now: number): string {
  const date = berlinDate.format(new Date(at));
  const days = daysUntil(date, now);
  const time = berlinClock.format(new Date(at));
  if (days === 0) return time;
  if (Math.abs(days) < 7) return `${berlinWeekday.format(new Date(at)).replace('.', '').toUpperCase()} ${time}`;
  return `${date.slice(8, 10)}.${date.slice(5, 7)}.`;
}

/** "2026-12-07" -> "MO 07.12." */
function dayLabel(date: string): string {
  return shortDate.format(new Date(`${date}T00:00:00Z`)).replace('.,', '').replace(',', '').toUpperCase();
}

/** "2 T 9 h", "5 h", "40 min" */
function span(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 90) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} T ${hours % 24} h`;
}

function bytes(value: number): string {
  const [size, unit] = value >= 1e12 ? [1e12, 'TB'] : [1e9, 'GB'];
  const figure = value / size;
  return `${figure >= 100 ? Math.round(figure) : figure.toFixed(1).replace('.', ',')} ${unit}`;
}

/** Cut at a word, without dots: what does not fit is left out. */
function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const head = clean.slice(0, max + 1);
  const space = head.lastIndexOf(' ');
  return (space > max * 0.5 ? head.slice(0, space) : clean.slice(0, max)).replace(/[\s,;:·(–—-]+$/, '');
}

const SMALL_WORDS = new Set(['für', 'und', 'oder', 'bei', 'auf', 'in', 'im', 'an', 'am', 'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen',
  'mit', 'von', 'vom', 'zu', 'zum', 'zur', 'über', 'unter', 'nach', 'vor', 'aus', 'als', 'ist', 'sind', 'damit', 'dass']);

/** One line of capitals, 24 characters at most, that does not end on a small word. */
export function shortTitle(text: string): string {
  const whole = text.toLocaleUpperCase('de-DE').replace(/\s+/g, ' ').trim();
  if (whole.length <= TITLE_MAX) return whole;
  const words = clip(whole, TITLE_MAX).split(' ');
  while (words.length > 1 && SMALL_WORDS.has((words[words.length - 1] ?? '').toLocaleLowerCase('de-DE'))) words.pop();
  return words.join(' ').replace(/[\s,;:·(–—-]+$/, '');
}

/** What an order is about, in a few words: its first clause, cut at a word. "Dachrinne reinigen lassen, bevor es friert" -> "Dachrinne reinigen lassen" */
function gist(text: string, max: number): string {
  const clause = /^(.{12,}?)(?:[,;:(]| [–—-] )/.exec(text)?.[1] ?? text;
  const words = clip(clause, max).split(' ');
  while (words.length > 1 && SMALL_WORDS.has((words[words.length - 1] ?? '').toLocaleLowerCase('de-DE'))) words.pop();
  return words.join(' ');
}

/** "Papiertonne" and "Biotonne" -> "Papier und Bio rausstellen" */
function bins(names: string[]): string {
  const short = names.map((name) => name.replace(/tonne$/, ''));
  const list = short.length > 1 ? `${short.slice(0, -1).join(', ')} und ${short[short.length - 1]}` : short[0] ?? '';
  return `${list} rausstellen`;
}

/** What a deadline is about, from the name Paperless gave the letter. */
function deadline(title: string): string {
  return title.replace(/^Fristbenachrichtigung\s+/i, '').replace(/\s+am\s+\d{1,2}\.\d{1,2}\.\d{2,4}\s*$/, '').replace(/\s+-\s+/, ': ');
}

const FILLER = new Set(['frist', 'fristen', 'rechnung', 'mahnung', 'zahlung', 'zahlungserinnerung', 'erinnerung', 'medien', 'fällig', 'bescheid',
  'schreiben', 'letzte', 'erledigen', 'anderen', 'bitte', 'heute', 'morgen']);

/** The words that say what a text is about: long enough, and not the ones every letter and every order has. */
function keywords(text: string): string[] {
  return text.toLocaleLowerCase('de-DE').split(/[^a-zäöüß0-9]+/).filter((word) => word.length >= 5 && !FILLER.has(word));
}

/** Which page an incident belongs to, from the id its source gave it. */
function incidentArea(id: string): WallArea {
  if (id.startsWith('agent-') || id.startsWith('forge')) return 'agents';
  if (/^(net|wan|snmp|switch|wifi|dns|gateway)/.test(id)) return 'net';
  return 'servers';
}

/** "DELTA ist nicht erreichbar" -> "DELTA UNERREICHBAR", "ALPHA: Container fehlen" -> "CONTAINER · ALPHA" */
function incidentTitle(title: string): string {
  const containers = /^(.+): Container fehlen$/i.exec(title);
  if (containers) return shortTitle(`Container · ${containers[1]}`);
  return shortTitle(title.replace(/\s+ist nicht erreichbar$/i, ' unerreichbar'));
}

const ADJECTIVE = /^(LEICHT|STARK|SCHWER|MARKANT|STRENG|EXTREM|HEFTIG|ERGIEBIG|VERBREITET|ANHALTEND|ORKANARTIG)(E[MNRS]?)?$/i;
const SEVERITY_RANK: Record<string, number> = { extreme: 0, severe: 1, moderate: 2, minor: 3 };

interface Named { warning: WallWarning; name: string; storm: boolean; advance: boolean }

/** "Amtliche UNWETTERWARNUNG vor GLATTEIS" -> GLATTEIS, a storm warning; "Amtliche WARNUNG vor LEICHTEM SCHNEEFALL" -> SCHNEEFALL */
function named(warning: WallWarning): Named {
  const text = warning.headline.replace(/^Amtliche\s+/i, '').trim();
  const words = (/\bvor\s+(.+)$/i.exec(text)?.[1] ?? text).trim().split(/\s+/);
  while (words.length > 1 && ADJECTIVE.test(words[0] ?? '')) words.shift();
  return { warning, name: words.join(' ').toLocaleUpperCase('de-DE'), storm: /UNWETTER/i.test(text), advance: /^VORAB/i.test(text) };
}

function sentenceCase(text: string): string {
  return text.charAt(0) + text.slice(1).toLocaleLowerCase('de-DE');
}

interface Check { label: string; ok: number; of: number }

/** "Is everything running", as counts. Only what was reported is counted. */
function running(status: Source): Check[] {
  const out: Check[] = [];
  const servers = status.servers.filter((server) => server.state !== 'unknown');
  if (servers.length > 0) out.push({ label: 'Server', ok: servers.filter((server) => server.state !== 'down').length, of: servers.length });
  const counts = status.servers.map((server) => /(\d+)\/(\d+)/.exec(server.detail)).filter((found): found is RegExpExecArray => found !== null);
  if (counts.length > 0) out.push({ label: 'Container', ok: counts.reduce((sum, found) => sum + Number(found[1]), 0), of: counts.reduce((sum, found) => sum + Number(found[2]), 0) });
  return out;
}

const KIND_RANK: Record<WallActionKind, number> = { you: 0, note: 1, atlas: 2 };
// Within a kind: what is wrong first, then the line that says nothing is, then what merely runs.
const LEVEL_RANK = { crit: 0, warn: 1, ok: 2, info: 3 } as const;

export function actionItems(status: Source, now: number): WallAction[] {
  // Without a report nobody knows whether anything is open: the wall says "unbekannt" instead of a list.
  if (status.reportedAt <= 0) return [];
  const out: WallAction[] = [];
  const add = (entry: Omit<WallAction, 'since' | 'until'> & { since?: number; until?: number }): void => {
    out.push({ ...entry, title: shortTitle(entry.title), since: entry.since ?? 0, until: entry.until ?? 0 });
  };
  const serverName = (host: string): string => (host === 'vm' ? 'Atlas-VM' : status.servers.find((server) => server.id === host)?.name ?? `.${host}`);

  if (now - status.reportedAt > REPORT_LATE_MS) {
    add({ id: 'reporter', kind: 'atlas', level: 'warn', title: 'Melder still', detail: `letzte Meldung ${stamp(status.reportedAt, now)} · Stand der Liste ist alt`, source: 'QUELLE', area: 'agents', since: status.reportedAt });
  }
  // A source that is older than its own rhythm allows has nothing to say; it is named as silent instead.
  const silent = new Set<string>();
  for (const source of status.sources) {
    if (source.at > 0 && now - source.at <= source.maxAgeS * 1000) continue;
    silent.add(source.id);
    add({ id: `source-${source.id}`, kind: 'atlas', level: 'warn', title: `Quelle ${source.name}`, detail: source.at > 0 ? `liefert nicht · zuletzt ${stamp(source.at, now)}` : 'liefert nicht · nicht lesbar', source: 'MELDER', area: 'agents', since: source.at });
  }

  // ── Servers, containers, services: nothing is the owner's before Atlas has judged it.
  // Unless Atlas himself is down: then nobody looks, and that is the owner's to know.
  const atlasDown = status.agents.find((agent) => agent.id === 'atlas')?.state === 'down';
  let inCheck = 0;
  for (const incident of status.incidents) {
    const [who = '', verdict = ''] = incident.owner.split(' · ').map((part) => part.trim());
    const area = incidentArea(incident.id);
    if (/wartet auf sam/i.test(verdict)) {
      add({ id: `incident-${incident.id}`, kind: 'you', level: 'crit', title: incidentTitle(incident.title), detail: incident.detail || 'Atlas wartet auf dich', source: `SEIT ${stamp(incident.since, now)}`, area, since: incident.since });
      continue;
    }
    // Containers that are missing right after a restart are back at the watcher's next count.
    if (incident.severity === 'warn' && now - incident.since < SETTLE_MS) continue;
    inCheck += 1;
    // "Atlas · Container-Wächter" names a watcher, "Atlas · behebt" a verdict.
    const judged = /^(untersucht|behebt)$/i.test(verdict);
    if (!judged && atlasDown) {
      add({ id: `incident-${incident.id}`, kind: 'you', level: 'crit', title: incidentTitle(incident.title), detail: `Atlas ist aus, niemand prüft${incident.detail ? ` · ${incident.detail}` : ''}`, source: `SEIT ${stamp(incident.since, now)}`, area, since: incident.since });
      continue;
    }
    const doing = judged ? `${who} ${verdict.toLowerCase()}` : 'Atlas prüft';
    add({ id: `incident-${incident.id}`, kind: 'atlas', level: incident.severity, title: incidentTitle(incident.title), detail: `${doing} seit ${span(now - incident.since)}${incident.detail ? ` · ${incident.detail}` : ''}`, source: judged ? who.toUpperCase() : 'IN PRÜFUNG', area, since: incident.since });
  }

  const lab = status.lab;
  for (const backup of lab?.backups ?? []) {
    if (backup.ageHours <= backup.limitHours) continue;
    inCheck += 1;
    add({ id: `backup-${backup.name}`, kind: 'atlas', level: 'warn', title: `Sicherung ${backup.name}`, detail: `überfällig · zuletzt vor ${span(backup.ageHours * HOUR_MS)} · erlaubt ${span(backup.limitHours * HOUR_MS)}`, source: 'HOMELAB', area: 'servers', since: now - backup.ageHours * HOUR_MS });
  }
  for (const job of lab?.jobs?.failing ?? []) {
    add({ id: `job-${job.name}`, kind: 'atlas', level: 'warn', title: job.name, detail: `Automation ${job.errors}-mal in Folge fehlgeschlagen`, source: 'CRON', area: 'agents' });
  }
  for (const service of status.cluster?.short ?? []) {
    add({ id: `short-${service.name}`, kind: 'atlas', level: 'warn', title: `Cluster · ${service.name}`, detail: `läuft ${service.running} von ${service.wanted}`, source: 'CLUSTER', area: 'agents' });
  }

  // A volume that is full within two weeks is the owner's; the rest stands on the page about the servers.
  for (const volume of lab?.volumes ?? []) {
    const name = `${serverName(volume.host)} · ${volume.name === '/' ? 'System' : volume.name.replace(/^\/mnt\//, '').replace(/^\/var\/lib\//, '')}`;
    const free = volume.freeBytes >= 0 ? ` · ${bytes(volume.freeBytes)} frei` : '';
    const soon = volume.trendDays > 0 && volume.fullDays >= 0 && volume.fullDays <= 14;
    if (volume.pct >= 95) add({ id: `full-${name}`, kind: 'you', level: 'crit', title: name, detail: `zu ${Math.round(volume.pct)} % voll${free}`, source: 'SPEICHER', area: 'servers' });
    else if (soon) add({ id: `full-${name}`, kind: 'you', level: 'crit', title: name, detail: `voll in ${Math.round(volume.fullDays)} Tagen${free}`, source: 'SPEICHER', area: 'servers', until: now + volume.fullDays * DAY_MS });
  }
  if (lab?.disks && lab.disks.flagged > 0) {
    add({ id: 'smart', kind: 'note', level: 'warn', title: 'SMART-Befund', detail: `${lab.disks.flagged} von ${lab.disks.ok + lab.disks.flagged} Platten auffällig`, source: 'HOMELAB', area: 'servers', since: lab.reportedAt });
  }

  // ── The week's quota: from 90 per cent on.
  const limits = status.limits;
  if (limits && !silent.has('limits') && limits.sevenDayPct >= QUOTA_NOTE_PCT) {
    const left = limits.sevenDayResetsAt - now;
    add({ id: 'limit-week', kind: 'note', level: 'warn', title: `Claude-Limit ${Math.round(limits.sevenDayPct)} %`, detail: left > 0 ? `Woche · neu ${stamp(limits.sevenDayResetsAt, now)} · noch ${span(left)}` : 'Woche · Erneuerung unbekannt', source: 'ATLAS', area: 'agents', until: left > 0 ? limits.sevenDayResetsAt : 0 });
  }

  // ── Weather warnings: one entry, the most severe first; it ends with the warning.
  if (!silent.has('warnings')) {
    const live = (status.local?.warnings ?? [])
      .filter((warning) => warning.from < now + 6 * HOUR_MS && !(warning.until > 0 && warning.until < now))
      .map(named)
      .sort((a, b) => Number(a.advance) - Number(b.advance) || (SEVERITY_RANK[a.warning.severity] ?? 3) - (SEVERITY_RANK[b.warning.severity] ?? 3) || a.warning.from - b.warning.from);
    // An announcement of what a warning already says is no second line.
    const list = live.filter((entry, index) => live.findIndex((other) => other.name === entry.name) === index);
    const [first, second] = list;
    if (first) {
      const { warning } = first;
      const until = warning.until > 0 ? `bis ${stamp(warning.until, now)}` : '';
      let detail = warning.from > now ? `ab ${stamp(warning.from, now)}${until ? ` ${until}` : ''}` : until || 'gilt jetzt';
      if (second) detail += second.warning.until > warning.until && warning.until > 0 ? `, danach ${sentenceCase(second.name)} bis ${stamp(second.warning.until, now)}` : `, dazu ${sentenceCase(second.name)}`;
      const minor = (SEVERITY_RANK[warning.severity] ?? 3) >= 3;
      add({ id: 'weather', kind: 'note', level: minor ? 'info' : 'warn', title: `${first.name}${first.advance ? ' · VORAB' : first.storm ? ' · UNWETTER' : ''}`, detail, source: 'DWD', area: 'day', since: warning.from, until: Math.max(...list.map((entry) => entry.warning.until)) });
    }
  }

  // ── Bins: from the evening before until they are fetched.
  for (const pickup of status.agenda?.waste ?? []) {
    const gone = berlinAt(pickup.date, BINS_GONE_HOUR);
    if (now < gone - (24 - BINS_OUT_HOUR + BINS_GONE_HOUR) * HOUR_MS || now >= gone) continue;
    add({ id: `bins-${pickup.date}`, kind: 'you', level: 'warn', title: daysUntil(pickup.date, now) === 0 ? 'Müll heute' : 'Müll morgen', detail: bins(pickup.bins), source: `BIS ${stamp(gone, now)}`, area: 'day', until: gone });
  }

  // ── Orders: the owner's only where the book says that it waits for him.
  const orders = silent.has('orders') ? [] : status.personal?.orders ?? [];
  const asked = orders.filter((order) => order.waiting);
  const withAtlas = orders.filter((order) => !order.waiting);
  for (const order of asked.slice(0, 3)) {
    add({ id: `order-${order.openedAt}`, kind: 'you', level: 'crit', title: order.text, detail: 'Atlas wartet auf deine Antwort', source: `SEIT ${stamp(order.openedAt, now)}`, area: 'agents', since: order.openedAt });
  }
  const open = Math.max(withAtlas.length, (status.personal?.orderCount ?? 0) - asked.length);
  if (!silent.has('orders') && status.personal && open > 0) {
    const newest = [...withAtlas].sort((a, b) => b.openedAt - a.openedAt).slice(0, 2);
    add({ id: 'orders', kind: 'atlas', level: 'info', title: open === 1 ? '1 Auftrag offen' : `${open} Aufträge offen`, detail: newest.length > 0 ? `neu: ${newest.map((order) => gist(order.text, 30)).join(' · ')}` : 'im Auftragsbuch', source: 'AUFTRAGSBUCH', area: 'agents', since: newest[0]?.openedAt ?? 0 });
  }

  // ── Deadlines: only what the watch still calls open, and the owner's only while no order runs for it.
  const seen = new Set<string>();
  for (const entry of silent.has('deadlines') ? [] : status.agenda?.deadlines ?? []) {
    const days = daysUntil(entry.date, now);
    const about = deadline(entry.title);
    const key = `${entry.date}-${about.slice(0, 24)}`;
    if (days > DEADLINE_AHEAD_DAYS || seen.has(key)) continue;
    seen.add(key);
    const words = keywords(about);
    const order = withAtlas.find((candidate) => keywords(candidate.text).some((word) => words.includes(word)));
    const due = dayOf(entry.date) + DAY_MS;
    if (order) {
      add({ id: `due-${key}`, kind: 'atlas', level: 'info', title: `Frist · ${about}`, detail: `Auftrag läuft: ${clip(order.text, 44)} · fällig ${dayLabel(entry.date)}`, source: 'AUFTRAGSBUCH', area: 'day', since: order.openedAt, until: due });
    } else {
      add({ id: `due-${key}`, kind: 'you', level: days <= 0 ? 'crit' : 'warn', title: days < 0 ? 'Frist überfällig' : days === 0 ? 'Frist heute' : days === 1 ? 'Frist morgen' : `Frist in ${days} Tagen`, detail: `${about}${days < 0 ? ` · seit ${dayLabel(entry.date)}` : days > 0 ? ` · ${dayLabel(entry.date)}` : ''}`, source: 'PAPERLESS', area: 'day', since: days < 0 ? dayOf(entry.date) : 0, until: due });
    }
  }

  // ── Updates of Home Assistant: Atlas installs them; the owner's only where that failed or waits for his word.
  const run = silent.has('updates') ? null : status.haUpdates;
  const stuck = [...(run?.problems ?? []), ...(run?.waiting ?? [])];
  if (run && stuck[0]) {
    add({ id: 'updates-stuck', kind: 'you', level: 'crit', title: run.problems.length > 0 ? 'HA-Update gescheitert' : 'HA-Update wartet', detail: `${clip(stuck[0], 70)}${stuck.length > 1 ? ` · und ${stuck.length - 1} weitere` : ''}`, source: `SEIT ${stamp(run.at, now)}`, area: 'house', since: run.at });
  }
  const updates = status.house?.updates ?? 0;
  if (updates > 0) {
    const next = run && run.nextAt > now ? `nächster Lauf ${stamp(run.nextAt, now)}` : 'Atlas spielt sie ein';
    add({ id: 'updates', kind: 'atlas', level: 'info', title: updates === 1 ? '1 HA-Update' : `${updates} HA-Updates`, detail: `${next}${run && run.held > 0 ? ` · ${run.held} zurückgestellt` : ''}`, source: 'AUTOMATISCH', area: 'house', since: run?.at ?? 0, until: run && run.nextAt > now ? run.nextAt : 0 });
  }

  // ── The house: three chores, each only while it is news and each with its own end.
  const house = status.house;
  // A battery to change: one that fell below the mark within the last two weeks. Weak for longer is a state of the house.
  const flat = (house?.batteries ?? []).filter((entry) => entry.since > 0 && now - entry.since < FLAT_NEWS_MS).map((entry) => entry.name);
  if (flat.length > 0) {
    add({ id: 'batteries', kind: 'you', level: 'warn', title: flat.length === 1 ? 'Batterie tauschen' : `${flat.length} Batterien tauschen`, detail: flat.slice(0, 3).join(', ') + (flat.length > 3 ? ` und ${flat.length - 3} weitere` : ''), source: 'HA', area: 'house' });
  }
  // Air: only once it has been thick for ten minutes running (the reporter keeps the readings); it ends the same way.
  if (house?.airHigh) {
    // Worth knowing, not an order: the sensor freezes for hours and then jumps (33 to 896 on 7 and 8 December 2026).
    add({ id: 'air', kind: 'note', level: 'warn', title: 'Lüften: Studio', detail: `Feinstaub im Mittel ${Math.round(house.pmMean ?? house.pm)} µg/m³`, source: 'HA', area: 'house' });
  }
  // A window to shut: open for more than half an hour and less than a day, while it freezes outside. Open for longer is a contact to look at.
  const outside = status.weather?.temp;
  const windows = (house?.contacts ?? []).filter((contact) => contact.kind === 'window' && contact.open && contact.since > 0 && now - contact.since > OPEN_MIN_MS && now - contact.since < OPEN_NEWS_MS);
  if (windows.length > 0 && outside !== undefined && outside < FROST_C) {
    const first = Math.min(...windows.map((contact) => contact.since));
    add({ id: 'windows', kind: 'you', level: 'warn', title: windows.length === 1 ? 'Fenster schließen' : `${windows.length} Fenster schließen`, detail: `${windows.slice(0, 2).map((contact) => contact.name).join(', ')} · draußen ${Math.round(outside)} °C`, source: `SEIT ${stamp(first, now)}`, area: 'house', since: first });
  }

  // ── Power: a solar device that does not answer, and an output held below what is allowed.
  const flow = status.flow;
  const offline = flow?.offline ?? [];
  if (offline.length > 0) {
    add({ id: 'solar-offline', kind: 'note', level: 'warn', title: offline.length === 1 ? 'Solargerät stumm' : `${offline.length} Solargeräte stumm`, detail: `${offline.slice(0, 3).join(', ')} · nicht erreichbar`, source: 'HA', area: 'energy' });
  }
  if (flow && flow.limitW >= 0 && flow.limitW < FEED_FULL_W) {
    add({ id: 'feed-limit', kind: 'note', level: 'info', title: `Abgabe bis ${Math.round(flow.limitW)} W`, detail: `Speicher unter ${FEED_FULL_W} W · ${flow.trimming ? 'Nachführung folgt dem Zähler' : 'Nachführung aus'}`, source: 'HA', area: 'energy' });
  }

  // ── And when nothing is being looked at: say so, with the counts that carry it.
  if (inCheck === 0 && now - status.reportedAt <= REPORT_LATE_MS) {
    const checks = running(status);
    if (checks.length > 0) {
      const full = checks.every((check) => check.ok >= check.of);
      add({ id: 'calm', kind: 'atlas', level: full ? 'ok' : 'info', title: full ? 'Nichts in Prüfung' : 'Noch kein Befund', detail: checks.map((check) => `${check.label} ${check.ok}/${check.of}`).join(' · ') + (status.known.length > 0 ? ` · ${status.known.length} bekannt` : ''), source: '', area: 'servers', since: status.reportedAt });
    }
  }

  const ids = new Set<string>();
  const taken: Record<WallActionKind, number> = { you: 0, note: 0, atlas: 0 };
  return out
    .filter((item) => !ids.has(item.id) && ids.add(item.id))
    .map((item, index) => ({ item, index }))
    .sort((a, b) => KIND_RANK[a.item.kind] - KIND_RANK[b.item.kind] || LEVEL_RANK[a.item.level] - LEVEL_RANK[b.item.level] || a.index - b.index)
    .map(({ item }) => item)
    .filter((item) => (taken[item.kind] += 1) <= MAX_OF_KIND[item.kind]);
}
