// Lagezentrum fork: the list on the right of the third screen, in three kinds. All figures and names here are invented.
// Run: node --import tsx --test tests/wall-actions.test.mts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { actionItems, shortTitle, TITLE_MAX } from '../api/wall/_actions.ts';
import type { WallAction, WallStatus } from '../shared/wall-frame.ts';

// Tuesday 8 December 2026, 08:00 in Germany.
const now = Date.UTC(2026, 11, 8, 7, 0, 0);
const MINUTE = 60_000;
const HOUR = 3_600_000;

function status(overrides: Partial<WallStatus> = {}): Omit<WallStatus, 'actions'> {
  return {
    generatedAt: now, reportedAt: now, agents: [], servers: [], metrics: [], incidents: [], known: [], local: null, energy: null, flow: null, agenda: null,
    defense: null, weather: null, dns: null, lab: null, net: null, cluster: null, personal: null, personalHidden: false,
    limits: null, forge: null, house: null, haUpdates: null, sources: [], containersAgeS: -1, ...overrides,
  };
}

const quota = { fiveHourPct: 0, fiveHourResetsAt: 0, sevenDayPct: 0, sevenDayResetsAt: 0, measuredAt: 0, creditExpires: '', stage: 'max', available: ['max'], pausedUntil: 0, gptOkAt: 0 };
const house = { updates: 0, core: '', entities: 0, humidity: 40, voc: 100, pm: 5, iaq: 80, fridge: null, freezer: null, bellAt: 0, contacts: [], alarm: '', lights: null, rooms: [], batteries: [] };
const lab = { volumes: [], backups: [], disks: null, vm: null, hosts: [], jobs: null, datasets: [], reportedAt: now };
const servers = [{ id: '10', name: 'ALPHA', state: 'ok' as const, detail: 'läuft · 25/25' }, { id: '13', name: 'DELTA', state: 'ok' as const, detail: 'läuft · 9/9' }];
const personal = { events: [], todos: [], todoCount: 0, body: null, orders: [], orderCount: 0 };
const agenda = { waste: [], deadlines: [], holidays: [], breaks: [] };
const order = (text: string, reason: string, openedAt: number) => ({ text, reason, waiting: reason === 'wartet auf Sam', openedAt });
const incident = (id: string, title: string, severity: 'crit' | 'warn', owner: string, since: number) => ({ id, title, detail: '', severity, owner, since, acute: false });
const row = (item: WallAction | undefined) => [item?.kind, item?.level, item?.title, item?.detail, item?.source];
const by = (items: WallAction[], id: string) => items.find((item) => item.id.startsWith(id));

test('without a report there is no list, and a quiet house has nothing for the owner', () => {
  assert.deepEqual(actionItems(status({ reportedAt: 0 }), now), []);
  const quiet = actionItems(status({
    servers, house,
    lab: { ...lab, volumes: [{ host: '10', name: '/mnt/disk1', pct: 88, freeBytes: 4e11, capBytes: 1e12, perDayBytes: 1e9, trendDays: 5, fullDays: 400 }], backups: [{ name: 'VM', ageHours: 5, limitHours: 36 }] },
    // Four fifths of the week's quota used: that is for the page about the agents, not for the list.
    limits: { ...quota, sevenDayPct: 80, sevenDayResetsAt: now + 57 * HOUR },
  }), now);
  // The one line left says that nothing is being looked at, with the counts that carry it.
  assert.deepEqual(quiet.map(row), [['atlas', 'ok', 'NICHTS IN PRÜFUNG', 'Server 2/2 · Container 34/34', '']]);
});

test('an order is the owner\'s only where the book says that it waits for him', () => {
  const items = actionItems(status({
    personal: {
      ...personal, orderCount: 4,
      orders: [
        order('Kochkurs bei Muster für uns beide anmelden (Di 19.01.)', 'wartet auf Sam', now - 16 * HOUR),
        // Marked as waiting in the book's status, but the reason says that it is a promise of the agent's own.
        order('Drei Punkte aus dem Briefing erledigen', 'nur Zusage', now - 2 * HOUR),
        order('Kommentare ansehen, damit sie zusammengefasst werden können', 'keine Antwort', now - HOUR),
        order('Wochenlauf schlanker machen', 'keine Antwort', now - 30 * HOUR),
      ],
    },
  }), now);
  assert.deepEqual(items.map(row), [
    ['you', 'crit', 'KOCHKURS BEI MUSTER', 'Atlas wartet auf deine Antwort', 'SEIT MO 16:00'],
    ['atlas', 'info', '3 AUFTRÄGE OFFEN', 'neu: Kommentare ansehen · Drei Punkte aus dem Briefing', 'AUFTRAGSBUCH'],
  ]);
  assert.equal(items[0]?.since, now - 16 * HOUR);
});

test('servers and containers are nobody\'s to do before Atlas has judged them', () => {
  const list = (incidents: ReturnType<typeof incident>[], agents: WallStatus['agents'] = []) => actionItems(status({ incidents, agents }), now);
  // Containers missing for two minutes: a restart, not an entry.
  assert.deepEqual(list([incident('containers-13', 'DELTA: Container fehlen', 'warn', 'ATLAS · Container-Wächter', now - 2 * MINUTE)]), []);
  // Still missing after a quarter of an hour: Atlas looks.
  assert.deepEqual(row(list([incident('containers-13', 'DELTA: Container fehlen', 'warn', 'ATLAS · Container-Wächter', now - 15 * MINUTE)])[0]),
    ['atlas', 'warn', 'CONTAINER · DELTA', 'Atlas prüft seit 15 min', 'IN PRÜFUNG']);
  // An outage counts at once, and his verdict is named.
  assert.deepEqual(row(list([incident('server-11', 'BRAVO ist nicht erreichbar', 'crit', 'Atlas · behebt', now - MINUTE)])[0]),
    ['atlas', 'crit', 'BRAVO UNERREICHBAR', 'Atlas behebt seit 1 min', 'ATLAS']);
  // What he cannot do himself is the owner's, with what there is to do.
  const waits = { ...incident('forge-down', 'Forge aus', 'crit', 'Atlas · wartet auf Sam', now - 3 * HOUR), detail: 'nur Power-Button vor Ort' };
  assert.deepEqual(row(list([waits])[0]), ['you', 'crit', 'FORGE AUS', 'nur Power-Button vor Ort', 'SEIT 05:00']);
  // And when Atlas himself is down, nobody looks.
  const down = list([incident('agent-atlas', 'ATLAS: Gateway aus', 'crit', '', now - MINUTE)], [{ id: 'atlas', name: 'ATLAS', state: 'down', detail: 'Gateway aus' }]);
  assert.deepEqual(row(down[0]), ['you', 'crit', 'ATLAS: GATEWAY AUS', 'Atlas ist aus, niemand prüft', 'SEIT 07:59']);
});

test('bins are the owner\'s from six in the evening before until nine on the day', () => {
  const waste = { ...agenda, waste: [{ date: '2026-12-09', bins: ['Papiertonne', 'Biotonne'] }] };
  const at = (hourUtc: number, day = 8) => actionItems(status({ agenda: waste, reportedAt: Date.UTC(2026, 11, day, hourUtc, 0, 0) }), Date.UTC(2026, 11, day, hourUtc, 0, 0));
  assert.deepEqual(at(16), []);
  assert.deepEqual(row(at(17)[0]), ['you', 'warn', 'MÜLL MORGEN', 'Papier und Bio rausstellen', 'BIS MI 09:00']);
  assert.deepEqual(row(at(7, 9)[0]), ['you', 'warn', 'MÜLL HEUTE', 'Papier und Bio rausstellen', 'BIS 09:00']);
  assert.equal(at(7, 9)[0]?.until, Date.UTC(2026, 11, 9, 8, 0, 0));
  // Fetched: gone from the list.
  assert.deepEqual(at(8, 9), []);
});

test('a deadline is the owner\'s while no order runs for it', () => {
  const due = (date: string, title = 'Fristbenachrichtigung Stadtwerke Musterstadt - Abschlag fällig am 08.12.2026') => ({ ...agenda, deadlines: [{ date, title }] });
  assert.deepEqual(actionItems(status({ agenda: due('2026-12-20') }), now), []);
  assert.deepEqual(row(actionItems(status({ agenda: due('2026-12-10') }), now)[0]), ['you', 'warn', 'FRIST IN 2 TAGEN', 'Stadtwerke Musterstadt: Abschlag fällig · DO 10.12.', 'PAPERLESS']);
  assert.deepEqual(row(actionItems(status({ agenda: due('2026-12-08') }), now)[0]), ['you', 'crit', 'FRIST HEUTE', 'Stadtwerke Musterstadt: Abschlag fällig', 'PAPERLESS']);
  const late = actionItems(status({ agenda: due('2026-12-07') }), now)[0];
  assert.deepEqual(row(late), ['you', 'crit', 'FRIST ÜBERFÄLLIG', 'Stadtwerke Musterstadt: Abschlag fällig · seit MO 07.12.', 'PAPERLESS']);
  // The same deadline with an order at Atlas that names it: his, until the watch stops listing it.
  const taken = actionItems(status({
    agenda: due('2026-12-07'),
    personal: { ...personal, orderCount: 1, orders: [order('Abschlag Stadtwerke überweisen und ablegen', 'keine Antwort', now - HOUR)] },
  }), now);
  assert.deepEqual(taken.map((item) => [item.kind, item.title]), [['atlas', '1 AUFTRAG OFFEN'], ['atlas', 'FRIST · STADTWERKE']]);
  assert.match(by(taken, 'due-')?.detail ?? '', /^Auftrag läuft: Abschlag Stadtwerke überweisen und ablegen · fällig MO 07\.12\.$/);
});

test('weather warnings are one note, the most severe first, and it ends with the warning', () => {
  const warning = (headline: string, severity: string, from: number, until: number) => ({ headline, severity, from, until });
  const local = (warnings: ReturnType<typeof warning>[]) => ({ place: 'Musterstadt', warnings, homelab: [], homelabOpen: 0 });
  const items = actionItems(status({
    local: local([
      warning('VORABINFORMATION UNWETTER vor GLATTEIS', 'severe', now - 4 * HOUR, now + 16 * HOUR),
      warning('Amtliche WARNUNG vor MARKANTER GLÄTTE', 'moderate', now + 4 * HOUR, now + 16 * HOUR),
      warning('Amtliche UNWETTERWARNUNG vor GLATTEIS', 'severe', now - HOUR, now + 4 * HOUR),
    ]),
  }), now);
  assert.deepEqual(items.map(row), [['note', 'warn', 'GLATTEIS · UNWETTER', 'bis 12:00, danach Glätte bis MI 00:00', 'DWD']]);
  assert.equal(items[0]?.until, now + 16 * HOUR);
  // Frost alone is worth a blue line, not a yellow one.
  const frost = actionItems(status({ local: local([warning('Amtliche WARNUNG vor FROST', 'minor', now + 2 * HOUR, now + 12 * HOUR)]) }), now);
  assert.deepEqual(frost.map(row), [['note', 'info', 'FROST', 'ab 10:00 bis 20:00', 'DWD']]);
  // A warning that has run out is gone.
  assert.deepEqual(actionItems(status({ local: local([warning('Amtliche WARNUNG vor FROST', 'minor', now - 12 * HOUR, now - HOUR)]) }), now), []);
});

test('the week\'s quota is a note from 90 per cent on, a full volume the owner\'s within two weeks', () => {
  const items = actionItems(status({
    servers,
    limits: { ...quota, sevenDayPct: 92, sevenDayResetsAt: now + 24 * HOUR },
    lab: {
      ...lab, disks: { ok: 20, flagged: 1, noData: 0 }, jobs: { total: 80, failing: [{ name: 'Mail-Filter für die Familie prüfen', errors: 3 }] },
      volumes: [{ host: 'vm', name: '/', pct: 70, freeBytes: 1e11, capBytes: 5e11, perDayBytes: 1e10, trendDays: 6, fullDays: 10 }, { host: '10', name: '/mnt/disk1', pct: 96, freeBytes: 4e10, capBytes: 1e12, perDayBytes: 0, trendDays: 0, fullDays: -1 }],
      backups: [{ name: 'HA', ageHours: 120, limitHours: 96 }],
    },
  }), now);
  assert.deepEqual(items.map(row), [
    ['you', 'crit', 'ATLAS-VM · SYSTEM', 'voll in 10 Tagen · 100 GB frei', 'SPEICHER'],
    ['you', 'crit', 'ALPHA · DISK1', 'zu 96 % voll · 40,0 GB frei', 'SPEICHER'],
    ['note', 'warn', 'SMART-BEFUND', '1 von 21 Platten auffällig', 'HOMELAB'],
    ['note', 'warn', 'CLAUDE-LIMIT 92 %', 'Woche · neu MI 08:00 · noch 1 T 0 h', 'ATLAS'],
    ['atlas', 'warn', 'SICHERUNG HA', 'überfällig · zuletzt vor 5 T 0 h · erlaubt 4 T 0 h', 'HOMELAB'],
    ['atlas', 'warn', 'MAIL-FILTER', 'Automation 3-mal in Folge fehlgeschlagen', 'CRON'],
  ]);
});

test('updates of Home Assistant are Atlas\' to install, the owner\'s only where that got stuck', () => {
  const run = { at: now - 4 * HOUR, nextAt: now + 20 * HOUR, done: 4, held: 8, problems: [], waiting: [] };
  const fine = actionItems(status({ house: { ...house, updates: 13 }, haUpdates: run }), now);
  assert.deepEqual(fine.map(row), [['atlas', 'info', '13 HA-UPDATES', 'nächster Lauf MI 04:00 · 8 zurückgestellt', 'AUTOMATISCH']]);
  const stuck = actionItems(status({ house: { ...house, updates: 13 }, haUpdates: { ...run, problems: ['Musterkarte v2 -> v3: Neustart ohne Antwort'] } }), now);
  assert.deepEqual(row(stuck[0]), ['you', 'crit', 'HA-UPDATE GESCHEITERT', 'Musterkarte v2 -> v3: Neustart ohne Antwort', 'SEIT 04:00']);
});

test('the house and the power give notes that end by themselves', () => {
  const weather = { place: 'Musterstadt', temp: -3, feels: -6, code: 71, wind: 4, min: -4, max: -1, sunrise: 0, sunset: 0, hourly: [], days: [] };
  const open = {
    ...house, pm: 120,
    // One window opened an hour ago; another has reported open for weeks: a broken contact, not an open window.
    contacts: [{ name: 'Küchenfenster', kind: 'window' as const, open: true, since: now - HOUR }, { name: 'Kellerfenster', kind: 'window' as const, open: true, since: 0 }, { name: 'Haustür', kind: 'door' as const, open: true, since: now - HOUR }],
    // Empty since yesterday, nearly empty, and empty for longer than anyone remembers.
    batteries: [{ name: 'Bewegungsmelder Flur', pct: 0, since: now - 24 * HOUR }, { name: 'Tastenfeld', pct: 4, since: 0 }, { name: 'Altes Tastenfeld', pct: 0, since: 0 }],
  };
  const flow = { gridW: 400, phases: [], gridAt: now, feedInKwh: 1, limitW: 350, trimming: true, feeders: [], known: 2, offline: ['Steckdose Muster'] };
  const items = actionItems(status({ house: { ...open, airHigh: true, pmMean: 120 }, weather, flow }), now);
  assert.deepEqual(items.map(row), [
    ['you', 'warn', 'BATTERIE TAUSCHEN', 'Bewegungsmelder Flur', 'HA'],
    ['you', 'warn', 'FENSTER SCHLIESSEN', 'Küchenfenster · draußen -3 °C', 'SEIT 07:00'],
    ['note', 'warn', 'LÜFTEN: STUDIO', 'Feinstaub im Mittel 120 µg/m³', 'HA'],
    ['note', 'warn', 'SOLARGERÄT STUMM', 'Steckdose Muster · nicht erreichbar', 'HA'],
    ['note', 'info', 'ABGABE BIS 350 W', 'Speicher unter 800 W · Nachführung folgt dem Zähler', 'HA'],
  ]);
  // A reading above the mark for a moment is no entry; nor is a window open for ten minutes, or the same window in summer.
  const calm = { ...open, batteries: [], contacts: [{ name: 'Küchenfenster', kind: 'window' as const, open: true, since: now - 600_000 }] };
  assert.deepEqual(actionItems(status({ house: { ...calm, airHigh: false }, weather, flow: { ...flow, limitW: 800, offline: [] } }), now), []);
  assert.deepEqual(actionItems(status({ house: { ...open, batteries: [] }, weather: { ...weather, temp: 22 }, flow: { ...flow, limitW: 800, offline: [] } }), now), []);
});

test('a source that has gone silent drops out and is named instead', () => {
  const waiting = { ...personal, orderCount: 1, orders: [order('Angebot freigeben', 'wartet auf Sam', now - HOUR)] };
  const sources = [{ id: 'orders', name: 'Auftragsbuch', at: now - 3 * HOUR, maxAgeS: 5400 }, { id: 'limits', name: 'Kontingent', at: now - 10 * MINUTE, maxAgeS: 3600 }];
  const items = actionItems(status({ personal: waiting, sources, limits: { ...quota, sevenDayPct: 95, sevenDayResetsAt: now + HOUR } }), now);
  assert.deepEqual(items.map(row), [
    ['note', 'warn', 'CLAUDE-LIMIT 95 %', 'Woche · neu 09:00 · noch 60 min', 'ATLAS'],
    ['atlas', 'warn', 'QUELLE AUFTRAGSBUCH', 'liefert nicht · zuletzt 05:00', 'MELDER'],
  ]);
  // And a reporter that has stopped altogether says so itself.
  const late = actionItems(status({ reportedAt: now - 20 * MINUTE, servers }), now);
  assert.deepEqual(late.map(row), [['atlas', 'warn', 'MELDER STILL', 'letzte Meldung 07:40 · Stand der Liste ist alt', 'QUELLE']]);
});

test('titles are one line of 24 characters at most, and the kinds keep their order', () => {
  assert.equal(shortTitle('Kochkurs bei Muster für uns beide anmelden'), 'KOCHKURS BEI MUSTER');
  assert.equal(shortTitle('Amtliche Unwetterwarnung vor Glatteis'), 'AMTLICHE UNWETTERWARNUNG');
  assert.equal(shortTitle('Donaudampfschifffahrtsgesellschaftskapitän'), 'DONAUDAMPFSCHIFFFAHRTSGE');
  const busy = actionItems(status({
    servers,
    incidents: [incident('snmp-router-dachgeschoss', 'Router im Dachgeschoss antwortet weder auf SNMP noch auf Ping', 'crit', 'Atlas · untersucht', now - HOUR)],
    personal: { ...personal, orderCount: 2, orders: [order('Sehr langen Auftrag mit vielen Einzelheiten freigeben oder ablehnen', 'wartet auf Sam', now - HOUR), order('Noch einen Auftrag bearbeiten', 'keine Antwort', now)] },
    agenda: { ...agenda, deadlines: [{ date: '2026-12-08', title: 'Fristbenachrichtigung Versicherungsgesellschaft Musterstadt - Beitrag fällig am 08.12.2026' }] },
    house: { ...house, updates: 3, batteries: [{ name: 'Fenstersensor Wohnzimmer links', pct: 1, since: 0 }] },
    limits: { ...quota, sevenDayPct: 93, sevenDayResetsAt: now + HOUR },
  }), now);
  for (const item of busy) assert.ok(item.title.length <= TITLE_MAX && !item.title.includes('\n'), `${item.title} (${item.title.length})`);
  const kinds = busy.map((item) => item.kind);
  assert.deepEqual(kinds, [...kinds].sort((a, b) => ['you', 'note', 'atlas'].indexOf(a) - ['you', 'note', 'atlas'].indexOf(b)));
  assert.deepEqual(new Set(kinds), new Set(['you', 'note', 'atlas']));
});
