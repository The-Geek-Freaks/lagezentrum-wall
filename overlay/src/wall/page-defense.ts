/**
 * What the firewall turns away. The instrument is a clock of twenty-four
 * hours: one ray per hour of the day, as long as the attempts of that hour,
 * the running hour in white; in its middle the count of the last hour.
 * Beside it the ports they tried, the last addresses, and what CrowdSec
 * flagged.
 *
 * Between two reports the list shows the last attempts one after another, so
 * it moves although the data comes every two minutes; it is a sample.
 */

import type { WallDefense } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { el, formatNumber } from './format';
import { barRow, field, fitChildren, rise, svgText } from './parts';
import { CALM_GRID_MS, hourOfDay, type StatusPage } from './times';
import { onChange, onFonts, setFigure, svg } from './ui';

const SERVICE: Record<number, string> = {
  21: 'FTP', 22: 'SSH', 23: 'TELNET', 25: 'SMTP', 53: 'DNS', 80: 'HTTP', 123: 'NTP', 161: 'SNMP', 443: 'HTTPS', 445: 'SMB',
  1433: 'MSSQL', 2049: 'NFS', 2222: 'SSH', 3306: 'MYSQL', 3389: 'RDP', 5432: 'POSTGRES', 5555: 'ADB', 5900: 'VNC', 6379: 'REDIS',
  7547: 'TR-069', 8080: 'HTTP', 8088: 'HTTP', 8291: 'MIKROTIK', 8443: 'HTTPS', 9200: 'ELASTIC',
};
const QUARTER_MS = 15 * 60_000;
const FEED_EVERY_MS = 5_000;
const FEED_KEEP = 14;
const PORT_ROWS = 7;
const CX = 153;
const CY = 142;
const berlinClock = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', second: '2-digit' });

function service(port: number): string {
  return SERVICE[port] ? `${port} · ${SERVICE[port]}` : String(port);
}

/**
 * Attempts per hour of the day, from the quarter hours of the last day (oldest first, the last one running).
 * Only the last 23 full hours and the running one count, so that the running hour's ray is today's alone.
 */
export function hoursOfDay(series: number[], now: number): { counts: number[]; current: number } {
  const counts = new Array<number>(24).fill(0);
  const current = Math.floor(hourOfDay(now));
  const minutesIn = (hourOfDay(now) - current) * 60;
  const oldest = now - minutesIn * 60_000 - 23 * 3_600_000;
  series.forEach((value, index) => {
    const at = now - (series.length - 1 - index) * QUARTER_MS;
    if (value <= 0 || at < oldest - QUARTER_MS / 2) return;
    const hour = Math.floor(hourOfDay(at));
    counts[hour] = (counts[hour] ?? 0) + value;
  });
  return { counts, current };
}

/** CrowdSec's alarms by what they are about ("crowdsecurity/pf-scan-multi_ports" -> "Portscan"), the most frequent first. */
function crowdLine(defense: WallDefense): string {
  const kinds = new Map<string, number>();
  const lands: string[] = [];
  for (const alarm of defense.crowdsec) {
    const raw = alarm.reason.replace(/^.*\//, '').replace(/[_-]+/g, ' ').toLowerCase();
    const kind = /scan/.test(raw) ? 'Portscan' : /brute|bf\b/.test(raw) ? 'Passwortraten' : /http|crawl|probing/.test(raw) ? 'Web-Abtasten' : raw.replace(/\b\w/g, (letter) => letter.toUpperCase());
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    if (alarm.country && !lands.includes(alarm.country)) lands.push(alarm.country);
  }
  const top = [...kinds].sort((a, b) => b[1] - a[1])[0];
  return `${defense.crowdsecCount === 1 ? 'Alarm' : 'Alarme'}${top ? ` · ${top[1]}× ${top[0]}` : ''}${lands.length > 0 ? ` · ${lands.slice(0, 4).join(' ')}` : ''}`;
}

export function defensePage(seconds: number): StatusPage {
  const element = el('div', 'lz-ab');

  const wall = field('FIREWALL', 'red');
  wall.note('24 STUNDEN · VON AUSSEN ABGEWIESEN');
  const dial = el('div', 'lz-ab-dial');
  const chart = svg('svg', { viewBox: '0 0 306 284' });
  const centre = el('div', 'lz-ab-c');
  const hero = el('b', '', '—');
  centre.append(hero, el('span', '', 'LETZTE STUNDE'));
  dial.append(chart, centre);
  const split = el('div', 'lz-split');
  const splitLabels = el('div', 'lz-split-l');
  const figures = el('div', 'lz-ab-row');
  const figure = (label: string): { set(text: string): void } => {
    const box = el('div');
    const value = el('b', '', '—');
    box.append(el('span', '', label), value);
    figures.append(box);
    return { set: (text) => setFigure(value, text) };
  };
  const rate = figure('JE MINUTE');
  const sources = figure('ADRESSEN');
  const today = figure('HEUTE');
  wall.body.append(dial, split, splitLabels, figures);

  const targets = field('ZIELE', 'amber');
  targets.note('PORTS · LETZTE STUNDE');
  const portList = el('div', 'lz-bars');
  targets.body.append(portList);

  const feed = field('ZULETZT ABGEWIESEN', 'red', 'lz-ab-feed');
  const list = el('div', 'lz-logs');
  const crowd = el('div', 'lz-ab-crowd');
  feed.body.append(list, crowd);
  element.append(rise(wall.root, 0), rise(targets.root, 2), rise(feed.root, 4));

  type Attempt = WallDefense['recent'][number];
  const known = new Set<string>();
  const queue: Attempt[] = [];
  const feedRow = (attempt: Attempt): HTMLElement => {
    const row = el('div', 'lz-log2');
    row.append(el('span', '', berlinClock.format(new Date(attempt.at))), el('b', '', attempt.src), el('em', '', `→ ${attempt.port}`), el('u', '', attempt.line));
    return row;
  };
  /** The newest on top and marked; as many below it as the field holds. */
  const settle = (): void => {
    while (list.children.length > FEED_KEEP) list.lastElementChild?.remove();
    [...list.children].forEach((row, index) => row.classList.toggle('new', index === 0));
    fitChildren(list);
  };
  setInterval(() => {
    const next = queue.shift();
    if (!next) return;
    list.prepend(feedRow(next));
    settle();
  }, FEED_EVERY_MS);
  onFonts(settle);

  let filled = false;
  const render = onChange<{ defense: WallDefense | null; slot: number }>(({ defense }) => {
    filled = defense !== null;
    if (!defense) return;
    const now = Date.now();
    setFigure(hero, formatNumber(defense.lastHour, 0));
    rate.set(formatNumber(defense.perMinute, 1));
    sources.set(formatNumber(defense.sources, 0));
    today.set(defense.today > 0 ? formatNumber(defense.today, 0) : '—');

    // The two lines' shares of the last hour, as one bar.
    const lines = defense.lines.slice(0, 2);
    split.replaceChildren(...lines.map((entry) => {
      const part = el('i');
      part.style.flexGrow = String(Math.max(1, entry.count));
      return part;
    }));
    splitLabels.replaceChildren(...lines.map((entry) => el('span', '', `${entry.name} · ${formatNumber(entry.count, 0)}`)));

    const top = Math.max(1, ...defense.ports.map((entry) => entry.count));
    portList.replaceChildren(...defense.ports.slice(0, PORT_ROWS).map((entry, index) =>
      barRow(service(entry.port), formatNumber(entry.count, 0), entry.count / top, index + 3)));

    const { counts, current } = hoursOfDay(defense.series, now);
    const most = Math.max(1, ...counts);
    const rays: SVGElement[] = [svg('circle', { cx: CX, cy: CY, r: 64, fill: 'none', stroke: '#1f5670', 'stroke-dasharray': '2 5' })];
    counts.forEach((count, hour) => {
      const angle = (((hour / 24) * 360 - 90) * Math.PI) / 180;
      const r0 = 70;
      const r1 = r0 + 4 + (44 * count) / most;
      rays.push(svg('line', {
        x1: (CX + r0 * Math.cos(angle)).toFixed(1), y1: (CY + r0 * Math.sin(angle)).toFixed(1),
        x2: (CX + r1 * Math.cos(angle)).toFixed(1), y2: (CY + r1 * Math.sin(angle)).toFixed(1),
        stroke: hour === current ? '#ffffff' : count > 0 ? '#ff4b5c' : '#3d6276', 'stroke-width': 9,
        opacity: hour === current ? 1 : count > 0 ? (0.45 + (0.55 * count) / most).toFixed(2) : 0.5,
      }));
    });
    for (const hour of [0, 6, 12, 18]) {
      const angle = (((hour / 24) * 360 - 90) * Math.PI) / 180;
      rays.push(svgText(String(hour).padStart(2, '0'), CX + 130 * Math.cos(angle), CY + 130 * Math.sin(angle) + 4, 'lz-ab-hour'));
    }
    chart.replaceChildren(...rays);

    // The first report fills the list at once; later ones queue what is new.
    const first = known.size === 0;
    for (const attempt of defense.recent) {
      const key = `${attempt.at}|${attempt.src}|${attempt.port}`;
      if (known.has(key)) continue;
      known.add(key);
      if (first) list.prepend(feedRow(attempt));
      else queue.push(attempt);
    }
    if (known.size > 400) known.clear();
    while (queue.length > 24) queue.shift();

    const count = el('b', '', formatNumber(defense.crowdsecCount, 0));
    const line = el('div', 'lz-ab-cs');
    line.append(count, crowdLine(defense));
    const head = el('div', 'lz-lab lz-grp');
    head.dataset.tone = 'violet';
    head.append(el('span', '', 'CROWDSEC'));
    crowd.replaceChildren(head, line);
    // Only now: the list has what CrowdSec leaves it.
    settle();
    alignToBeat(element, CALM_GRID_MS);
  });

  return {
    element,
    seconds,
    title: 'ABWEHR',
    subtitle: () => 'FIREWALL · ZIELE · PROTOKOLL',
    isEmpty: () => !filled,
    shown: () => {
      settle();
      alignToBeat(element, CALM_GRID_MS);
    },
    // The running hour's ray moves on with the clock even when the figures stay.
    update: (status) => render({ defense: status.defense, slot: Math.floor(Date.now() / 600_000) }),
  };
}
