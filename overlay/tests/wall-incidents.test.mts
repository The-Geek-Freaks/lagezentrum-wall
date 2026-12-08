// Lagezentrum fork: which incidents the wall shows, and how loudly.
// Run: node --import tsx --test tests/wall-incidents.test.mts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ACUTE_MS, incidentSignature, settleIncidents, type FoundIncident, type IncidentMemory } from '../api/wall/_incidents.ts';

const t0 = Date.UTC(2026, 11, 7, 16, 40, 0);
const MINUTE = 60_000;

function memory(): IncidentMemory {
  return { firstSeen: new Map(), raisedAt: new Map(), known: new Map() };
}

function incident(id: string, severity: FoundIncident['severity'], owner = '', detail = 'detail'): FoundIncident {
  return { id, title: `title of ${id}`, detail, severity, owner, since: 0 };
}

const pool = incident('zfs-10-tank', 'crit', 'Atlas · wartet auf Sam', '2 Platte(n) nicht verfügbar');

test('an outage in someone’s hands holds the screens for ten minutes, then steps back', () => {
  const mem = memory();
  assert.equal(settleIncidents([pool], mem, t0, true).listed[0]?.acute, true);
  assert.equal(settleIncidents([pool], mem, t0 + ACUTE_MS - 1000, true).listed[0]?.acute, true);
  const later = settleIncidents([pool], mem, t0 + ACUTE_MS + 1000, true).listed[0];
  assert.equal(later?.acute, false);
  // It is still listed, and counts from when it was first seen.
  assert.equal(later?.since, t0);
});

test('an outage nobody has taken stays acute', () => {
  const mem = memory();
  const down = incident('server-12', 'crit');
  settleIncidents([down], mem, t0, true);
  assert.equal(settleIncidents([down], mem, t0 + 3 * 60 * MINUTE, true).listed[0]?.acute, true);
  // Someone takes it: it steps back, because its ten minutes are long over.
  assert.equal(settleIncidents([{ ...down, owner: 'Atlas · behebt' }], mem, t0 + 3 * 60 * MINUTE, true).listed[0]?.acute, false);
});

test('a warning is never acute, and an escalation counts as new', () => {
  const mem = memory();
  const blind = incident('snmp-stumm-asus', 'warn', 'Atlas · untersucht');
  assert.equal(settleIncidents([blind], mem, t0, true).listed[0]?.acute, false);
  const escalated = settleIncidents([{ ...blind, severity: 'crit' }], mem, t0 + 60 * MINUTE, true).listed[0];
  assert.equal(escalated?.acute, true);
});

test('outages come first, then by age', () => {
  const mem = memory();
  const listed = settleIncidents([
    { ...incident('a-warn', 'warn'), since: t0 - 5 * MINUTE },
    { ...incident('b-crit', 'crit'), since: t0 - MINUTE },
    { ...incident('c-crit', 'crit'), since: t0 - 9 * MINUTE },
  ], mem, t0, true).listed;
  assert.deepEqual(listed.map((entry) => entry.id), ['c-crit', 'b-crit', 'a-warn']);
});

test('an incident marked as known is not shown until its text or severity changes', () => {
  const mem = memory();
  settleIncidents([pool], mem, t0, true);
  mem.known.set(pool.id, incidentSignature(pool));
  const quiet = settleIncidents([pool], mem, t0 + MINUTE, true);
  assert.equal(quiet.listed.length, 0);
  assert.deepEqual(quiet.hidden.map((entry) => entry.id), ['zfs-10-tank']);

  // A third disk fails: that is news.
  const worse = settleIncidents([{ ...pool, detail: '3 Platte(n) nicht verfügbar' }], mem, t0 + 2 * 24 * 60 * MINUTE, true);
  assert.equal(worse.listed.length, 1);
  assert.equal(worse.listed[0]?.acute, true);
});

test('the known mark goes when the incident is repaired, but not while its source is silent', () => {
  const mem = memory();
  mem.known.set(pool.id, incidentSignature(pool));
  // The reporter pauses: the picture is incomplete, the mark stays.
  assert.equal(settleIncidents([], mem, t0, false).changed, false);
  assert.equal(mem.known.has(pool.id), true);
  // The reporter is back and no longer names it: repaired, the mark goes.
  assert.equal(settleIncidents([], mem, t0 + MINUTE, true).changed, true);
  assert.equal(mem.known.has(pool.id), false);
  // The same fault another day shows again.
  assert.equal(settleIncidents([pool], mem, t0 + 24 * 60 * MINUTE, true).listed.length, 1);
});
