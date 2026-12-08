/**
 * The machines of the homelab as a rack: one unit per server with a lamp for
 * every container that should run, how long it has been up, and a tube per
 * volume. The VM the agents live on stands beside them with its processor and
 * memory, because that is where the reporter runs and can measure them.
 * Under the rack: backups as a track of their age against the age their own
 * check tolerates, what the space goes to, and when all this was last looked at.
 *
 * Only what can go wrong on its own is here: a container stops, a volume
 * fills up, a backup falls behind, a disk reports errors. Processor and
 * memory of the four Unraid servers have no source in the homelab and are
 * therefore not drawn.
 */

import type { WallHouse, WallLab, WallStatus, WallStatusItem, WallStatusState } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { clip, el, formatBytes, formatNumber } from './format';
import { fact, field, fuse, miniArc, rise } from './parts';
import { CALM_GRID_MS, DAY_MS, dayTime, spanOf, type StatusPage } from './times';
import { onChange } from './ui';

type Volume = WallLab['volumes'][number];

/** "/mnt/disk1" -> "DISK1", "Pool tank" -> "TANK" */
function volumeName(name: string): string {
  if (name === '/') return 'SYSTEM';
  if (name === '/var/lib/docker') return 'DOCKER';
  return clip(name.replace(/^\/mnt\//, '').replace(/^Pool /, '').toUpperCase(), 8);
}

/** Where a volume is heading, when that is a reason to look: "VOLL IN 35 T". */
function fillsUp(volume: Volume): { text: string; state: WallStatusState } | null {
  if (volume.trendDays === 0 || volume.fullDays < 0 || volume.fullDays > 90) return null;
  const days = Math.round(volume.fullDays);
  return { text: `VOLL IN ${days} T`, state: days <= 14 ? 'down' : 'warn' };
}

function tube(volume: Volume, order: number): HTMLElement {
  const bay = el('div', 'lz-bay');
  const glass = el('div', 'lz-tube');
  const level = el('i', 'lz-growy');
  level.style.setProperty('--f', (Math.min(100, Math.max(0, volume.pct)) / 100).toFixed(3));
  level.style.setProperty('--i', String(order));
  glass.dataset.state = volume.pct >= 95 ? 'down' : volume.pct >= 75 ? 'warn' : 'ok';
  glass.append(level, el('b', '', String(Math.round(volume.pct))));
  bay.append(glass, el('span', '', volumeName(volume.name)), el('em', '', volume.freeBytes >= 0 ? formatBytes(volume.freeBytes) : ''));
  const heading = fillsUp(volume);
  if (heading) {
    const note = el('u', '', heading.text);
    note.dataset.state = heading.state;
    bay.append(note);
  }
  return bay;
}

/** A small label with its value at the other end, inside a rack unit. */
function line(label: string, value: string, state = ''): HTMLElement {
  const row = el('div', 'lz-unit-line');
  const figure = el('b', '', value);
  if (state) figure.dataset.state = state;
  row.append(el('span', '', label), figure);
  return row;
}

const LAMPS_PER_ROW = 9;

/** One lamp per container that should run; those that do not are yellow and at the end. */
function lamps(running: number, wanted: number): HTMLElement {
  const box = el('div', 'lz-leds');
  const places = Math.ceil(Math.max(wanted, 1) / LAMPS_PER_ROW) * LAMPS_PER_ROW;
  for (let index = 0; index < places; index += 1) {
    const lamp = el('i');
    if (index >= wanted) lamp.className = 'none';
    else if (index >= running) lamp.className = 'off';
    box.append(lamp);
  }
  return box;
}

interface State {
  servers: WallStatusItem[];
  lab: WallLab | null;
  house: WallHouse | null;
  containersAgeS: number;
}

// As many tubes as stand side by side in a unit.
const BAYS = 3;
const BACKUP_NAME: Record<string, string> = { 'Restore-Probe': 'RÜCKSPIELPROBE' };

export function serversPage(seconds: number): StatusPage {
  const element = el('div', 'lz-srv');
  let filled = false;
  let attention = false;

  const render = onChange<State>(({ servers, lab, house, containersAgeS }) => {
    filled = lab !== null || servers.some((server) => server.state !== 'unknown');
    attention = false;
    const volumesOf = (host: string): Volume[] => (lab?.volumes ?? []).filter((volume) => volume.host === host).slice(0, BAYS);
    // Storage is read once a day, with the homelab's morning report: the tubes say from when they are.
    const filledAt = lab && lab.reportedAt > 0 ? `FÜLLSTAND ${dayTime(lab.reportedAt)}` : '';

    // ── The rack.
    const rack = el('div', 'lz-srv-rack');
    servers.forEach((server, index) => {
      const unit = field('', '', 'lz-unit');
      const head = el('h2', '', server.name);
      head.dataset.state = server.state;
      head.append(el('span', '', `.${server.id}`));
      if (server.state !== 'ok') attention = true;
      // A report stored before the servers were part of it has no list of them.
      const host = (lab?.hosts ?? []).find((entry) => entry.id === server.id);
      const up = el('div', 'lz-unit-up', server.state === 'down' ? 'NICHT ERREICHBAR' : host && host.uptimeS >= 0 ? `LÄUFT ${spanOf(host.uptimeS).toUpperCase()}` : server.state === 'unknown' ? 'UNBEKANNT' : 'ERREICHBAR');
      if (server.state === 'down') up.dataset.state = 'down';
      unit.body.append(head, up);

      const counts = /(\d+)\/(\d+)/.exec(server.detail);
      if (counts) {
        const [running, wanted] = [Number(counts[1]), Number(counts[2])];
        unit.body.append(lamps(running, wanted), line('CONTAINER', `${running}/${wanted}`, running < wanted ? 'warn' : ''));
        // Which ones stand, by name: the watcher knows.
        for (const name of host?.stopped ?? []) unit.body.append(line('STEHT', clip(name, 16), 'warn'));
      }
      // Home Assistant lives on this one.
      if (server.id === '11' && house) {
        if (house.core) unit.body.append(line('HOME ASSISTANT', house.core));
        if (house.entities > 0) unit.body.append(line('ENTITÄTEN', formatNumber(house.entities, 0)));
        if (house.updates > 0) unit.body.append(line('UPDATES', `${house.updates} OFFEN`, 'warn'));
      }
      const bays = el('div', 'lz-bays');
      bays.append(...volumesOf(server.id).map((volume) => tube(volume, index)));
      unit.body.append(bays);
      if (bays.childElementCount > 0 && filledAt) unit.body.append(el('div', 'lz-bays-at', filledAt));
      rack.append(rise(unit.root, index * 2));
    });

    // The VM: measured where the reporter runs.
    const vm = lab?.vm ?? null;
    if (vm) {
      const unit = field('', '', 'lz-unit');
      const head = el('h2', '', 'ATLAS-VM');
      head.dataset.state = 'ok';
      head.append(el('span', '', 'VM'));
      unit.body.append(head, el('div', 'lz-unit-up', typeof vm.uptimeS === 'number' && vm.uptimeS >= 0 ? `LÄUFT ${spanOf(vm.uptimeS).toUpperCase()}` : 'ERREICHBAR'));
      const used = vm.memBytes > 0 && vm.memFreeBytes >= 0 ? (1 - vm.memFreeBytes / vm.memBytes) * 100 : -1;
      const arcs = el('div', 'lz-unit-arcs');
      if (typeof vm.cpuPct === 'number' && vm.cpuPct >= 0) arcs.append(miniArc(vm.cpuPct, '% CPU', '#62d9ff'));
      if (used >= 0) arcs.append(miniArc(used, '% RAM', '#b79bff'));
      if (arcs.childElementCount > 0) unit.body.append(arcs);
      if (vm.memFreeBytes >= 0) unit.body.append(line('RAM FREI', formatBytes(vm.memFreeBytes), used > 90 ? 'warn' : ''));
      if (vm.swapBytes > 0 && vm.swapUsedBytes >= 0) {
        const swapped = (vm.swapUsedBytes / vm.swapBytes) * 100;
        unit.body.append(line('AUSGELAGERT', `${formatNumber(swapped, 0)} %`, swapped > 70 ? 'warn' : ''));
      }
      // The kernel had to end a process for lack of memory: worth a line for a day, not for as long as the VM runs.
      if (typeof vm.oomAt === 'number' && vm.oomAt > 0 && Date.now() - vm.oomAt < DAY_MS) {
        attention = true;
        unit.body.append(line('SPEICHERNOT', dayTime(vm.oomAt), 'warn'));
      }
      if (lab?.jobs) unit.body.append(line('AUTOMATIONEN', String(lab.jobs.total)));
      const bays = el('div', 'lz-bays');
      bays.append(...volumesOf('vm').map((volume) => tube(volume, servers.length)));
      unit.body.append(bays);
      if (bays.childElementCount > 0 && filledAt) unit.body.append(el('div', 'lz-bays-at', filledAt));
      rack.append(rise(unit.root, servers.length * 2));
    }
    rack.style.setProperty('--units', String(rack.childElementCount));
    if ((lab?.volumes ?? []).some((volume) => volume.pct >= 85 || fillsUp(volume))) attention = true;
    if ((lab?.hosts ?? []).some((host) => host.stopped.length > 0)) attention = true;

    // ── Under the rack.
    const low = el('div', 'lz-srv-low');

    const backups = field('SICHERUNGEN', 'green');
    const late = (lab?.backups ?? []).filter((backup) => backup.ageHours > backup.limitHours).length;
    if (late > 0) attention = true;
    backups.tone(late > 0 ? 'amber' : 'green');
    backups.note(`ALTER GEGEN HÖCHSTALTER · ${late === 0 ? 'ALLE IM RAHMEN' : late === 1 ? '1 ÜBERFÄLLIG' : `${late} ÜBERFÄLLIG`}`);
    backups.body.append(...((lab?.backups ?? []).length > 0
      ? (lab?.backups ?? []).slice(0, 5).map((backup, index) => {
        const row = el('div', 'lz-bkp');
        const over = backup.ageHours > backup.limitHours;
        row.dataset.state = over ? 'warn' : 'ok';
        // The lane is the age the check tolerates, the red mark its end; the bar is how much of it is used up.
        const lane = el('div', 'lz-lane');
        const bar = el('i', 'lz-growx');
        bar.style.setProperty('--f', Math.min(1, Math.max(0.02, backup.ageHours / backup.limitHours)).toFixed(3));
        bar.style.setProperty('--i', String(index + 6));
        lane.append(bar, el('u'));
        const age = el('em', '', over ? 'überfällig' : `vor ${spanOf(backup.ageHours * 3600)}`);
        age.append(el('span', '', `MAX ${spanOf(backup.limitHours * 3600).toUpperCase()}`));
        row.append(el('b', '', BACKUP_NAME[backup.name] ?? clip(backup.name.toUpperCase(), 14)), lane, age);
        return row;
      })
      : [el('div', 'lz-none', 'KEINE ANGABE')]));

    const data = field('GRÖSSTE BESTÄNDE', 'violet', 'fill');
    data.note(lab && lab.reportedAt > 0 ? `ZFS · ${dayTime(lab.reportedAt)}` : 'ZFS');
    const largest = Math.max(1, ...(lab?.datasets ?? []).map((entry) => entry.bytes));
    data.body.append(...((lab?.datasets ?? []).length > 0
      ? (lab?.datasets ?? []).slice(0, 6).map((entry, index) => {
        const row = el('div', 'lz-dset');
        // Names as their owner wrote them, minus the underscores and a leading article: the line has room for one word.
        row.append(el('span', '', clip(entry.pool.toUpperCase(), 5)), el('b', '', clip(entry.name.replace(/_/g, ' ').replace(/^(das|der|die)\s+/i, '').toUpperCase(), 14)), el('em', '', formatBytes(entry.bytes)), fuse(entry.bytes / largest, index + 8));
        return row;
      })
      : [el('div', 'lz-none', 'KEINE ANGABE')]));

    const ops = field('BETRIEB', 'amber', 'fill');
    if (lab?.disks) {
      if (lab.disks.flagged > 0) attention = true;
      ops.body.append(fact('PLATTEN (SMART)', lab.disks.flagged > 0 ? `${lab.disks.flagged} AUFFÄLLIG` : `${lab.disks.ok} OHNE BEFUND`, lab.disks.flagged > 0 ? 'warn' : 'ok'));
    }
    if (lab?.jobs) {
      const failing = lab.jobs.failing.length;
      if (failing > 0) attention = true;
      ops.body.append(fact('AUTOMATIONEN', failing === 0 ? `${lab.jobs.total} · KEIN FEHLER` : `${failing} MIT FEHLERN`, failing > 0 ? 'warn' : 'ok'));
    }
    // How fresh all of this is: the containers are counted every few minutes, storage and disks once a day.
    if (containersAgeS >= 0) ops.body.append(fact('CONTAINER GEZÄHLT', `vor ${spanOf(Math.max(60, containersAgeS))}`, containersAgeS > 900 ? 'warn' : ''));
    if (lab && lab.reportedAt > 0) ops.body.append(fact('LAGEBERICHT', dayTime(lab.reportedAt)));

    low.append(rise(backups.root, 10), rise(data.root, 11), rise(ops.root, 12));
    element.replaceChildren(rack, low);
    alignToBeat(element, CALM_GRID_MS);
  });

  return {
    element,
    seconds,
    dwell: () => (attention ? seconds * 1.5 : seconds),
    title: 'SERVER',
    subtitle: () => 'RECHNER · SPEICHER · SICHERUNGEN',
    isEmpty: () => !filled,
    shown: () => alignToBeat(element, CALM_GRID_MS),
    update: (status: WallStatus) => render({ servers: status.servers, lab: status.lab, house: status.house, containersAgeS: status.containersAgeS }),
  };
}
