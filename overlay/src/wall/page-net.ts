/**
 * The network as it is wired: the two lines in as bands (as wide as what they
 * carry), the firewall in the middle, the switches, and behind them the
 * wireless nodes. Below: a day of each line, the name service, what the
 * firewall turned away, and what it sees in the LAN.
 *
 * Which switch a wireless node hangs on is not known to the homelab, so they
 * share one trunk behind both. From the name service only totals are shown,
 * never which device asked.
 */

import type { WallDefense, WallDns, WallMetric, WallNet, WallStatus, WallStatusState } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { el, formatNumber } from './format';
import { drawn, fact, field, rise, svgText } from './parts';
import { CALM_GRID_MS, group, spanOf, type StatusPage } from './times';
import { onChange, svg } from './ui';

const FW: readonly [number, number] = [322, 158];
const FW_R = 60;
// What kind of line each one is.
const LINE_KIND: Record<string, string> = { OPT1: 'KABEL', OPT2: 'DSL' };
const WAN_TOP = [34, 196];
const SWITCH_TOP = [44, 206];
const NODE_TOP = [14, 116, 218];
const BUS_X = 632;

function ribbon(x0: number, y0: number, x1: number, y1: number, width: number, color: string, order: number): SVGElement[] {
  const mid = (x0 + x1) / 2;
  const d = `M${x0} ${y0}C${mid} ${y0} ${mid} ${y1} ${x1} ${y1}`;
  return [
    svg('path', { d, fill: 'none', stroke: color, 'stroke-width': width.toFixed(1), opacity: 0.22 }),
    drawn(svg('path', { d, fill: 'none', stroke: color, 'stroke-width': Math.max(1.5, width / 4).toFixed(1) }), 400, order),
  ];
}

function megabits(value: number): string {
  return formatNumber(value, value < 10 ? 1 : 0);
}

const STATE_COLOR: Record<WallStatusState, string> = { ok: '#45e594', busy: '#45e594', idle: '#45e594', warn: '#ffb648', down: '#ff4b5c', unknown: '#3d6276' };

function node(x: number, y: number, width: number, order: number, state: WallStatusState, violet = false): HTMLElement {
  const box = rise(el('div', 'lz-nd'), order);
  box.style.cssText = `left:${x}px;top:${y}px;width:${width}px;`;
  box.dataset.state = state;
  if (violet) box.classList.add('violet');
  return box;
}

/** A small course without axes; a stretch without measurements stays empty. */
function spark(values: number[], width: number, height: number): SVGSVGElement {
  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'lz-nz-spark', preserveAspectRatio: 'none' });
  const known = values.filter((value) => value >= 0);
  if (known.length < 2) return chart;
  const top = Math.max(1, ...known);
  const step = width / (values.length - 1);
  let run: string[] = [];
  let start = 0;
  const flush = (end: number): void => {
    if (run.length >= 2) {
      chart.append(
        svg('polygon', { points: `${(start * step).toFixed(1)},${height} ${run.join(' ')} ${(end * step).toFixed(1)},${height}`, fill: '#62d9ff', opacity: 0.16 }),
        svg('polyline', { points: run.join(' '), fill: 'none', stroke: '#62d9ff', 'stroke-width': 1.8, 'vector-effect': 'non-scaling-stroke' }),
      );
    }
    run = [];
  };
  values.forEach((value, index) => {
    if (value < 0) {
      flush(index - 1);
      return;
    }
    if (run.length === 0) start = index;
    run.push(`${(index * step).toFixed(1)},${(height - 2 - ((height - 6) * value) / top).toFixed(1)}`);
  });
  flush(values.length - 1);
  return chart;
}

function big(value: string, label: string): HTMLElement {
  const box = el('div', 'lz-bign');
  box.append(el('b', '', value), el('span', '', label));
  return box;
}

/** A host name cut after a whole label ("device-log-eu" of "device-log-eu.eu-central-1.log.…"), so it never ends in the middle of a word. */
function hostShort(name: string, max: number): string {
  if (name.length <= max) return name;
  const labels = name.split('.');
  let out = labels[0] ?? name;
  for (const label of labels.slice(1)) {
    if (out.length + 1 + label.length > max) break;
    out += `.${label}`;
  }
  // A first label longer than the room: its parts between hyphens, as many as fit.
  if (out.length > max) out = out.slice(0, max + 1).split('-').slice(0, -1).join('-') || out.slice(0, max);
  return out;
}

/** What this page shows of the firewall's catch: the hour's count, the addresses, how many countries and which leads. */
interface Catch { lastHour: number; sources: number; countries: number; lead: WallDefense['countries'][number] | null; today: number; banned: number }
interface State { items: WallMetric[]; net: WallNet | null; dns: Pick<WallDns, 'queries' | 'blocked' | 'avgMs'> & { hour: number; top: string } | null; defense: Catch | null }

export function netPage(seconds: number): StatusPage {
  const element = el('div', 'lz-nz');
  let filled = false;
  let attention = false;

  const render = onChange<State>(({ items, net, dns, defense }) => {
    filled = items.length > 0 || net !== null;
    const metric = (label: string): WallMetric | undefined => items.find((entry) => entry.label.startsWith(label));
    const uptime = (name: string): string => {
      const hours = net?.uptimes.find((entry) => entry.name === name)?.hours;
      return hours === undefined ? '' : `seit ${spanOf(hours * 3600)}`;
    };
    const well = items.filter((item) => item.state !== 'down' && item.state !== 'warn' && item.state !== 'unknown').length;
    attention = well < items.length;

    // ── The picture.
    const top = rise(el('div', 'lz-nz-top'), 0);
    const chart = svg('svg', { viewBox: '0 0 802 320' });
    const lines = net?.lines ?? [];
    lines.slice(0, 2).forEach((line, index) => {
      // Square root: a line that carries ten times as much is three times as wide, and a quiet one stays visible.
      const width = line.downMbit >= 0 ? Math.min(30, 4 + Math.sqrt(line.downMbit) * 3) : 4;
      chart.append(...ribbon(182, (WAN_TOP[index] ?? 34) + 38, FW[0] - FW_R, FW[1] + (index === 0 ? -16 : 16), width, '#62d9ff', 2 + index));
    });
    const switches = (net?.switches ?? []).slice(0, 2);
    switches.forEach((_, index) => {
      const y = (SWITCH_TOP[index] ?? 44) + 26;
      chart.append(
        ...ribbon(FW[0] + FW_R, FW[1] + (index === 0 ? -16 : 16), 468, y, 12, '#62d9ff', 4 + index),
        svg('path', { d: `M612 ${y}H${BUS_X}`, fill: 'none', stroke: '#b79bff', 'stroke-width': 5, opacity: 0.22 }),
        svg('path', { d: `M612 ${y}H${BUS_X}`, fill: 'none', stroke: '#b79bff', 'stroke-width': 1.5 }),
      );
    });
    const wireless = ['ASUS Main', 'ASUS AXE11000', 'ASUS TUF-AX6000'].map((name) => ({ name, item: metric(name) })).filter((entry) => entry.item);
    if (wireless.length > 0) {
      const first = (NODE_TOP[0] ?? 14) + 26;
      const last = (NODE_TOP[wireless.length - 1] ?? 218) + 26;
      chart.append(
        svg('path', { d: `M${BUS_X} ${first}V${last}`, fill: 'none', stroke: '#b79bff', 'stroke-width': 5, opacity: 0.22 }),
        drawn(svg('path', { d: `M${BUS_X} ${first}V${last}`, fill: 'none', stroke: '#b79bff', 'stroke-width': 1.5 }), 260, 6),
      );
      wireless.forEach((_, index) => {
        const y = (NODE_TOP[index] ?? 14) + 26;
        chart.append(svg('path', { d: `M${BUS_X} ${y}H652`, fill: 'none', stroke: '#b79bff', 'stroke-width': 1.5 }));
      });
    }
    // The firewall: everything passes through it.
    const firewall = metric('OPNsense');
    const fwColor = STATE_COLOR[firewall?.state ?? 'unknown'];
    const fwUp = uptime('OPNsense');
    chart.append(
      svg('circle', { cx: FW[0], cy: FW[1], r: FW_R + 18, fill: 'none', stroke: '#1f5670', 'stroke-dasharray': '2 6' }),
      svg('circle', { cx: FW[0], cy: FW[1], r: FW_R, fill: '#06131b', stroke: fwColor, 'stroke-width': 2 }),
      svg('circle', { cx: FW[0], cy: FW[1], r: FW_R - 9, fill: 'none', stroke: '#143445', 'stroke-width': 5, opacity: 0.6 }),
      svgText('FIREWALL', FW[0], FW[1] - 14, 'lz-nz-fw-l'),
      svgText('OPNSENSE', FW[0], FW[1] + 12, 'lz-nz-fw-n'),
      svgText([firewall?.value ?? 'unbekannt', fwUp.replace('seit', 'läuft')].filter(Boolean).join(' · '), FW[0], FW[1] + 30, 'lz-nz-fw-x'),
    );
    top.append(chart);

    lines.slice(0, 2).forEach((line, index) => {
      const item = metric(`WAN ${line.name}`);
      const box = node(0, WAN_TOP[index] ?? 34, 182, index, item?.state ?? 'unknown');
      const head = el('b', '', `WAN ${line.name}`);
      head.append(el('span', '', LINE_KIND[line.name] ?? ''));
      const rate = el('em', '', line.downMbit >= 0 ? `↓ ${megabits(line.downMbit)} ` : '—');
      if (line.upMbit >= 0) rate.append(el('i', '', `↑ ${megabits(line.upMbit)} Mbit/s`));
      box.append(head, rate, el('u', '', line.delayMs >= 0 ? `${formatNumber(line.delayMs, 0)} ms · ${formatNumber(Math.max(0, line.lossPct), 0)} % Verlust` : item?.value ?? 'unbekannt'));
      top.append(box);
    });
    switches.forEach((entry, index) => {
      const item = metric(entry.name);
      const box = node(468, SWITCH_TOP[index] ?? 44, 144, index + 4, item?.state ?? 'unknown');
      box.append(el('b', '', entry.name.replace(/^MikroTik /, '').toUpperCase()), el('u', '', `${entry.portsUp} von ${entry.ports} Ports`));
      top.append(box);
    });
    wireless.forEach(({ name, item }, index) => {
      const box = node(652, NODE_TOP[index] ?? 14, 150, index + 6, item?.state ?? 'unknown', true);
      const load = item && item.value.startsWith('CPU') ? item.value : '';
      box.append(el('b', '', name.replace(/^ASUS (?!Main)/, '').toUpperCase()), el('u', '', [load, uptime(name)].filter(Boolean).join(' · ') || (item?.value ?? '')));
      top.append(box);
    });
    const summary = el('div', 'lz-nz-sum');
    summary.dataset.state = well === items.length ? 'ok' : 'warn';
    summary.append(el('b', '', `${well}/${items.length}`), el('span', '', well === items.length ? 'NETZKNOTEN IN ORDNUNG' : 'NETZKNOTEN IN ORDNUNG · REST SIEHE RECHTS'));
    if (items.length > 0) top.append(summary);

    // ── Below.
    const low = el('div', 'lz-nz-low');
    const wan = field('LEITUNGEN', '', 'fill');
    wan.note('24 STUNDEN');
    for (const line of lines.slice(0, 2)) {
      const row = el('div', 'lz-nz-line');
      const head = el('div');
      head.append(el('b', '', `WAN ${line.name}`), el('em', '', line.downMbit >= 0 ? `↓ ${megabits(line.downMbit)} Mbit/s` : ''));
      const known = (line.history ?? []).filter((value) => value >= 0);
      // Half hours of a day; while fewer than four are measured there is no course to draw.
      row.append(head, known.length >= 4 ? spark(line.history, 150, 44) : el('span', '', 'VERLAUF WIRD GESAMMELT'));
      wan.body.append(row);
    }
    const cable = net?.cable;
    if (cable && cable.channels > 0) {
      const locked = cable.locked >= cable.channels;
      wan.body.append(fact('KABELANSCHLUSS', `${cable.locked}/${cable.channels} Kanäle · SNR ${formatNumber(cable.snrMin, 1)} dB`, locked ? '' : 'warn'));
    }
    if (lines.length === 0) wan.body.append(el('div', 'lz-none', 'KEINE ANGABE'));

    const names = field('DNS', 'violet', 'fill');
    names.note('ADGUARD');
    if (dns) {
      names.body.append(
        big(formatNumber(dns.hour / 60, 0), 'ANFRAGEN JE MINUTE'),
        fact('GEBLOCKT · 24 H', `${formatNumber(dns.blocked, 0)}${dns.queries > 0 ? ` · ${formatNumber((dns.blocked / dns.queries) * 100, 0)} %` : ''}`),
        fact('ANTWORTZEIT', `${formatNumber(dns.avgMs, 1)} ms`),
      );
      // The name asked for most often among the blocked: a tracker, or a device that keeps asking for what is not there.
      if (dns.top) names.body.append(fact('AM HÄUFIGSTEN GEBLOCKT', hostShort(dns.top, 28)));
    } else {
      names.body.append(el('div', 'lz-none', 'KEINE ANGABE'));
    }

    const guard = field('ABWEHR', 'red', 'fill');
    guard.note('LETZTE STUNDE');
    if (defense) {
      guard.body.append(big(formatNumber(defense.lastHour, 0), 'VERSUCHE ABGEWIESEN'), fact('ADRESSEN', formatNumber(defense.sources, 0)));
      if (defense.lead) guard.body.append(fact('LÄNDER', `${defense.countries} · vorn ${defense.lead.code} ${formatNumber(defense.lead.count, 0)}`));
      if (defense.today >= 0) guard.body.append(fact('SEIT MITTERNACHT', `${formatNumber(defense.today, 0)}${defense.banned > 0 ? ` · ${defense.banned} von CrowdSec gesperrt` : ''}`));
    } else {
      guard.body.append(el('div', 'lz-none', 'KEINE ANGABE'));
    }

    const lan = field('GERÄTE', '', 'fill');
    lan.note('IM LAN');
    if (net && net.devices >= 0) lan.body.append(big(formatNumber(net.devices, 0), 'VON DER FIREWALL GESEHEN'));
    // Which piece of network gear started last: a restart nobody ordered shows here first.
    const youngest = [...(net?.uptimes ?? [])].sort((a, b) => a.hours - b.hours)[0];
    if (youngest) lan.body.append(fact('JÜNGSTER NEUSTART', `${youngest.name.replace(/^(ASUS|MikroTik) /, '')} · vor ${spanOf(youngest.hours * 3600)}`, youngest.hours < 2 ? 'warn' : ''));
    const ports = switches.reduce((sum, entry) => sum + entry.portsUp, 0);
    if (switches.length > 0) lan.body.append(fact('PORTS BELEGT', `${ports} von ${switches.reduce((sum, entry) => sum + entry.ports, 0)}`));
    // And which has run longest without one.
    const oldest = [...(net?.uptimes ?? [])].sort((a, b) => b.hours - a.hours)[0];
    if (oldest && oldest !== youngest) lan.body.append(fact('LÄNGSTE LAUFZEIT', `${oldest.name.replace(/^(ASUS|MikroTik) /, '')} · ${spanOf(oldest.hours * 3600)}`));
    if (lan.body.childElementCount === 0) lan.body.append(el('div', 'lz-none', 'KEINE ANGABE'));

    low.append(rise(wan.root, 8), rise(names.root, 9), rise(guard.root, 10), rise(lan.root, 11));
    element.replaceChildren(top, low);
    alignToBeat(element, CALM_GRID_MS);
  });

  return {
    element,
    seconds,
    dwell: () => (attention ? seconds * 1.5 : seconds),
    title: 'NETZ',
    subtitle: () => 'LEITUNGEN · FIREWALL · SWITCHES · WLAN',
    isEmpty: () => !filled,
    shown: () => alignToBeat(element, CALM_GRID_MS),
    update: (status: WallStatus) => {
      const { dns, defense } = status;
      render({
        items: group(status.metrics, 'NETZ'),
        net: status.net,
        // The last whole hour; the running one is not over yet.
        dns: dns ? { queries: dns.queries, blocked: dns.blocked, avgMs: dns.avgMs, hour: dns.series.length >= 2 ? dns.series[dns.series.length - 2] ?? 0 : dns.queries / 24, top: dns.topBlocked[0]?.name ?? '' } : null,
        defense: defense ? { lastHour: defense.lastHour, sources: defense.sources, countries: defense.countries.length, lead: defense.countries[0] ?? null, today: defense.today, banned: defense.crowdsecCount } : null,
      });
    },
  };
}
