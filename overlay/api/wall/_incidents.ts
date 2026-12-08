/**
 * Which incidents the wall shows, and how loudly.
 *
 * Three things were learned on the first evening (7 December 2026):
 * - Only a real outage may take the screens. A warning is a note in the title bar.
 * - A fault that waits for a spare part stays open for days. It holds the
 *   screens while it is fresh, then steps back to a reminder.
 * - Some states are known and wanted ("pool degraded until I plug the disk
 *   in"). Marked as known, an incident is not shown at all until its text or
 *   severity changes: a second disk failing must come through.
 */

import type { WallIncident } from '../../shared/wall-frame';

/** An incident as its source names it; `since` 0 lets the wall count from first sight. */
export type FoundIncident = Omit<WallIncident, 'acute'>;

export interface IncidentMemory {
  /** id -> when the wall first saw it. */
  firstSeen: Map<string, number>;
  /** id|severity -> when it was first seen at that severity; an escalation counts as new. */
  raisedAt: Map<string, number>;
  /** id -> the signature it had when someone marked it as known. */
  known: Map<string, string>;
}

export const ACUTE_MS = 10 * 60_000;

/** What has to stay the same for a known incident to stay hidden. */
export function incidentSignature(incident: Pick<WallIncident, 'severity' | 'title' | 'detail'>): string {
  return `${incident.severity}|${incident.title}|${incident.detail}`;
}

export interface Settled {
  /** What the wall shows, outages first. */
  listed: WallIncident[];
  /** Present but marked as known. */
  hidden: FoundIncident[];
  /** The memory changed and wants saving. */
  changed: boolean;
}

/**
 * Applies the memory to what the sources name right now. `complete` says that
 * `found` is the whole picture; with a source missing, marks for incidents that
 * are not named are kept, or a pause of the reporter would un-mark them.
 */
export function settleIncidents(found: FoundIncident[], memory: IncidentMemory, now: number, complete: boolean): Settled {
  let changed = false;
  const present = new Set(found.map((incident) => incident.id));
  for (const id of memory.firstSeen.keys()) {
    if (!present.has(id)) memory.firstSeen.delete(id);
  }
  if (complete) {
    for (const id of memory.known.keys()) {
      // Gone means repaired: the next time it appears it is news again.
      if (!present.has(id)) changed = memory.known.delete(id) || changed;
    }
  }

  const hidden: FoundIncident[] = [];
  const shown = found.filter((incident) => {
    if (memory.known.get(incident.id) !== incidentSignature(incident)) return true;
    hidden.push(incident);
    return false;
  });

  const raisedKeys = new Set(shown.map((incident) => `${incident.id}|${incident.severity}`));
  for (const key of memory.raisedAt.keys()) {
    if (!raisedKeys.has(key)) changed = memory.raisedAt.delete(key) || changed;
  }
  const listed = shown.map((incident): WallIncident => {
    const since = incident.since || memory.firstSeen.get(incident.id) || now;
    memory.firstSeen.set(incident.id, since);
    const key = `${incident.id}|${incident.severity}`;
    const raised = memory.raisedAt.get(key) ?? now;
    if (!memory.raisedAt.has(key)) {
      memory.raisedAt.set(key, raised);
      changed = true;
    }
    // Fresh, or an outage nobody has taken: nothing else on the screens.
    const acute = incident.severity === 'crit' && (now - raised < ACUTE_MS || !incident.owner);
    return { ...incident, since, acute };
  }).sort((a, b) => (a.severity === b.severity ? a.since - b.since : a.severity === 'crit' ? -1 : 1));
  return { listed, hidden, changed };
}
