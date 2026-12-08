/**
 * The agents and what they run on. The instrument is the quota clock: the
 * week's share of the model quota outside, the five-hour window inside, with
 * the moment it renews. Beside it the agents around their coordinator, below
 * the open orders, the machine the local models run on, and the phone cluster
 * with a cell per phone.
 *
 * Everything here is read from files the homelab keeps anyway: the quota and
 * the stage of the model chain, its watch of the model machine, the order
 * book. Orders are personal and go with the rest of the personal part.
 */

import type { WallCluster, WallCube, WallLimits, WallMetric, WallPersonal, WallStatus, WallStatusItem } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { clip, el, formatNumber } from './format';
import { ageNote, drawn, fact, field, rise, svgText } from './parts';
import { CALM_GRID_MS, DAY_MS, HOUR_MS, clockTime, dateOf, dayLabel, dayTime, group, spanOf, type StatusPage } from './times';
import { onChange, onFonts, svg } from './ui';

// ── The quota clock ─────────────────────────────────────────────────────────

const CX = 150;
const CY = 150;
// Three quarters of a circle, open at the bottom.
const SWEEP_START = 135;
const SWEEP = 270;
// Above this share of the week's quota the homelab starts to save; near the end it stops.
const MARK_WATCH = 0.75;
const MARK_STOP = 0.9;

function ring(r: number, fraction: number, color: string, width: number, order: number): SVGElement[] {
  const around = 2 * Math.PI * r;
  const span = around * (SWEEP / 360);
  const turn = `rotate(${SWEEP_START} ${CX} ${CY})`;
  const track = svg('circle', { cx: CX, cy: CY, r, fill: 'none', stroke: '#143445', 'stroke-width': width, 'stroke-dasharray': `${span.toFixed(1)} ${around.toFixed(1)}`, transform: turn });
  if (fraction <= 0.005) return [track];
  const filled = span * Math.min(1, fraction);
  return [track, drawn(svg('circle', { cx: CX, cy: CY, r, fill: 'none', stroke: color, 'stroke-width': width, transform: turn }), filled, order)];
}

function clock(limits: WallLimits): SVGSVGElement {
  const chart = svg('svg', { viewBox: '0 0 300 290' });
  const at = (fraction: number, r: number): [number, number] => {
    const angle = ((SWEEP_START + SWEEP * fraction) * Math.PI) / 180;
    return [CX + r * Math.cos(angle), CY + r * Math.sin(angle)];
  };
  for (let tick = 0; tick <= 30; tick += 1) {
    const major = tick % 5 === 0;
    const [x1, y1] = at(tick / 30, 139);
    const [x2, y2] = at(tick / 30, major ? 148 : 144);
    chart.append(svg('line', { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1), stroke: major ? '#7fa9bb' : '#3d6276', 'stroke-width': major ? 1.5 : 1 }));
  }
  const week = Math.max(0, limits.sevenDayPct) / 100;
  chart.append(
    ...ring(123, week, week >= MARK_STOP ? '#ff4b5c' : '#ffb648', 13, 2),
    ...ring(101, Math.max(0, limits.fiveHourPct) / 100, '#62d9ff', 8, 4),
  );
  for (const [fraction, color] of [[MARK_WATCH, '#ffb648'], [MARK_STOP, '#ff4b5c']] as const) {
    const [x1, y1] = at(fraction, 108);
    const [x2, y2] = at(fraction, 137);
    chart.append(svg('line', { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1), stroke: color, 'stroke-width': 2 }));
  }
  return chart;
}

/** "2 T 9 H", "5 H", "40 MIN" */
function left(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 90) return `${minutes} MIN`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} H` : `${Math.floor(hours / 24)} T ${hours % 24} H`;
}

// The stages of the model chain in the order the homelab falls through them.
const STAGES: ReadonlyArray<readonly [id: string, name: string]> = [['api', 'API-GUTHABEN'], ['second_api', 'ZWEIT-API'], ['max', 'MAX-ABO'], ['gpt', 'GPT']];

// ── The agents around their coordinator ─────────────────────────────────────

// Where each agent's card stands around the hub, and where the agent lives.
const SEATS: Record<string, { x: number; y: number; home: string }> = {
  atlas: { x: 205, y: 46, home: 'Atlas-VM' },
  helper: { x: 344, y: 128, home: 'vm-2' },
  scout: { x: 300, y: 268, home: 'pi' },
  codex: { x: 110, y: 268, home: 'Workstation' },
  'claude-desktop': { x: 66, y: 128, home: 'Workstation' },
};
const HUB: readonly [number, number] = [205, 158];

// ── The phone cluster ───────────────────────────────────────────────────────

const PHONE_SHORT: Record<string, string> = {
  'Phone 1': 'PH 1', 'Phone 2': 'PH 2', 'Phone 3': 'PH 3', 'Phone 4': 'PH 4', 'Phone 5': 'PH 5',
  'Phone 6': 'PH 6', 'Phone 7': 'PH 7', 'Phone 8': 'PH 8', 'Phone 9': 'PH 9',
};

function phoneName(name: string): string {
  return PHONE_SHORT[name] ?? clip((name.split(' ')[0] ?? name).toUpperCase(), 6);
}

/** One cell per phone, three to a row, coloured from cool to warm; a phone that is off is grey. */
function cells(phones: WallCluster['phones']): SVGSVGElement {
  const chart = svg('svg', { viewBox: '0 0 230 178', class: 'lz-ki-cells' });
  phones.slice(0, 9).forEach((phone, index) => {
    const column = index % 3;
    const row = Math.floor(index / 3);
    const x = 44 + column * 62 + (row % 2) * 31;
    const y = 36 + row * 53;
    const points = Array.from({ length: 6 }, (_, corner) => {
      const angle = (Math.PI / 180) * (60 * corner - 30);
      return `${(x + 32 * Math.cos(angle)).toFixed(1)},${(y + 32 * Math.sin(angle)).toFixed(1)}`;
    }).join(' ');
    // 28 °C and below is cool, 40 °C and above is hot.
    const warm = Math.min(1, Math.max(0, (phone.tempC - 28) / 12));
    const rgb = phone.down ? '61,98,118' : `${Math.round(98 + 157 * warm)},${Math.round(217 - 35 * warm)},${Math.round(255 - 183 * warm)}`;
    const cell = rise(svg('g', {}), index + 8);
    cell.append(
      svg('polygon', { points, fill: `rgba(${rgb},0.14)`, stroke: phone.throttled ? '#ff4b5c' : `rgb(${rgb})`, 'stroke-width': phone.throttled ? 2.5 : 1.5 }),
      svgText(phoneName(phone.name), x, y - 2, 'lz-ki-cell-n'),
      svgText(phone.down ? 'aus' : `${formatNumber(phone.tempC, 0)} °C`, x, y + 13, 'lz-ki-cell-t'),
    );
    chart.append(cell);
  });
  return chart;
}

// ── The page ────────────────────────────────────────────────────────────────

interface State {
  limits: WallLimits | null;
  agents: WallStatusItem[];
  orders: WallPersonal['orders'];
  orderCount: number;
  forge: WallCube | null;
  cluster: WallCluster | null;
  figures: WallMetric[];
  /** Counts up every ten minutes: "noch 2 T 9 H" moves on. */
  slot: number;
}

// The quota is measured every half hour: older than an hour, the figure is not the present.
const LIMIT_STALE_MS = 60 * 60_000;
// An order open for longer than this is backlog, not news.
const BACKLOG_MS = 3 * DAY_MS;

export function agentsPage(seconds: number): StatusPage {
  const element = el('div', 'lz-ki');
  let filled = false;
  let attention = false;
  let fitOrders: () => void = () => undefined;
  onFonts(() => fitOrders());

  const render = onChange<State>(({ limits, agents, orders, orderCount, forge, cluster, figures }) => {
    const now = Date.now();
    filled = limits !== null || agents.some((agent) => agent.state !== 'unknown');
    attention = false;

    // ── Top: the quota clock and the agents.
    const top = el('div', 'lz-ki-top');
    const quota = field('CLAUDE-LIMIT', 'amber', 'lz-ki-limit');
    if (limits && limits.sevenDayPct >= 0) {
      if (limits.sevenDayPct >= MARK_WATCH * 100) attention = true;
      // Atlas measures the quota every half hour; a figure older than an hour is set back and says how old it is.
      const measured = ageNote(limits.measuredAt, LIMIT_STALE_MS, now);
      quota.note(measured.text ? `${measured.text} · ATLAS` : 'ATLAS');
      quota.root.classList.toggle('stale', measured.stale);
      const dial = el('div', 'lz-ki-dial');
      const number = el('div', 'lz-ki-num');
      number.append(el('b', '', String(Math.round(limits.sevenDayPct))), el('i', '', '%'), el('span', '', 'WOCHE'));
      const five = el('div', 'lz-ki-five', '5 STUNDEN · ');
      five.append(el('b', '', limits.fiveHourPct >= 0 ? `${Math.round(limits.fiveHourPct)} %` : 'unbekannt'));
      dial.append(clock(limits), number, five);

      const side = el('div', 'lz-ki-side');
      const reset = el('div', 'lz-ki-reset');
      if (limits.sevenDayResetsAt > now) {
        reset.append(el('span', '', 'RESET'), el('b', '', `${dayLabel(dateOf(limits.sevenDayResetsAt))} · ${clockTime(limits.sevenDayResetsAt)}`), el('em', '', `NOCH ${left(limits.sevenDayResetsAt - now)}`));
      } else {
        reset.append(el('span', '', 'RESET'), el('b', '', 'UNBEKANNT'));
      }
      side.append(reset);
      if (limits.creditExpires) {
        const days = Math.round((Date.parse(`${limits.creditExpires}T00:00:00Z`) - Date.parse(`${dateOf(now)}T00:00:00Z`)) / DAY_MS);
        side.append(fact('API-GUTHABEN', days < 0 ? 'verfallen' : `bis ${dayLabel(limits.creditExpires).slice(3)}`, days <= 7 ? 'warn' : ''));
      }
      if (limits.gptOkAt > 0) side.append(fact('GPT-RÜCKFALL', now - limits.gptOkAt < 7 * DAY_MS ? `ok ${dayLabel(dateOf(limits.gptOkAt)).slice(0, 2)}` : 'lange ungeprüft', now - limits.gptOkAt < 7 * DAY_MS ? 'ok' : 'warn'));
      side.append(fact('QUOTA-PAUSE', limits.pausedUntil > now ? `bis ${dayTime(limits.pausedUntil)}` : 'keine', limits.pausedUntil > now ? 'warn' : 'ok'));
      if (limits.pausedUntil > now) attention = true;

      // The chain: which stage is in use, and which could not be used right now.
      const chain = el('div', 'lz-ki-chain');
      chain.append(el('span', '', 'KETTE'));
      const usable = new Set(limits.available);
      STAGES.forEach(([id, name], index) => {
        if (index > 0) chain.append(el('i', '', '▸'));
        const stage = el('b', '', name);
        // The last stage is the other provider: the homelab does not list it among its own.
        stage.dataset.state = id === limits.stage ? 'on' : usable.has(id) || id === 'gpt' ? 'ready' : 'out';
        chain.append(stage);
      });
      quota.body.append(dial, side, ...(limits.stage ? [chain] : []));
    } else {
      quota.body.append(el('div', 'lz-none', 'KEINE MESSUNG'));
    }

    const herd = field('HERDE', '', 'lz-ki-herd');
    const present = agents.filter((agent) => agent.state === 'ok' || agent.state === 'busy').length;
    const working = agents.filter((agent) => agent.state === 'busy').length;
    herd.note(`${agents.length} AGENTEN${working === 1 ? ' · 1 ARBEITET' : working > 1 ? ` · ${working} ARBEITEN` : ''}`);
    const net = svg('svg', { viewBox: '0 0 410 310', class: 'lz-ki-net' });
    const cards: HTMLElement[] = [];
    agents.forEach((agent, index) => {
      const seat = SEATS[agent.id];
      if (!seat) return;
      const busy = agent.state === 'busy';
      const away = agent.state === 'idle' || agent.state === 'unknown' || agent.state === 'down';
      const link = svg('line', { x1: HUB[0], y1: HUB[1], x2: seat.x, y2: seat.y, stroke: agent.state === 'down' ? '#ff4b5c' : busy ? '#62d9ff' : away ? '#1f5670' : '#2f7a9c', 'stroke-width': busy ? 2 : 1 });
      if (away) link.setAttribute('stroke-dasharray', '3 5');
      net.append(link);
      const card = rise(el('div', 'lz-ki-agent'), index + 4);
      card.dataset.state = agent.state;
      card.style.left = `${seat.x - 62}px`;
      card.style.top = `${seat.y - 27}px`;
      card.append(el('b', '', agent.name), el('span', '', clip(agent.detail, 14)), el('em', '', seat.home));
      cards.push(card);
    });
    net.append(
      svg('circle', { cx: HUB[0], cy: HUB[1], r: 33, fill: '#06131b', stroke: '#62d9ff', 'stroke-width': 1.5 }),
      svg('circle', { cx: HUB[0], cy: HUB[1], r: 40, fill: 'none', stroke: '#1f5670', 'stroke-width': 1, 'stroke-dasharray': '2 5' }),
      svgText('HUB', HUB[0], HUB[1] - 1, 'lz-ki-hub'),
      svgText(`${present} / ${agents.length} DA`, HUB[0], HUB[1] + 14, 'lz-ki-hub-n'),
    );
    // The one thing that moves on this page: an arc that walks round the hub, five steps a second, on a layer of its own.
    const ring = el('i', 'lz-ki-ring');
    ring.style.left = `${HUB[0]}px`;
    ring.style.top = `${HUB[1] + 20}px`;
    herd.body.append(net, ring, ...cards);
    top.append(rise(quota.root, 0), rise(herd.root, 2));

    // ── Below: orders, the model machine, the phone cluster.
    const low = el('div', 'lz-ki-low');
    const book = field('ATLAS · AUFTRÄGE', 'violet', 'lz-ki-orders');
    const waiting = orders.filter((order) => order.waiting).length;
    book.note(orderCount === 0 ? 'NICHTS OFFEN' : `${orderCount} OFFEN${waiting > 0 ? ` · ${waiting} WARTEN AUF DICH` : ''}`);
    const list = el('div', 'lz-ki-list');
    list.append(...(orders.length > 0
      ? orders.map((order) => {
        const row = el('div', 'lz-ki-order');
        // Three kinds, three colours: the owner's move, one that has been lying for days, and one that is simply open.
        const age = order.openedAt > 0 ? spanOf((now - order.openedAt) / 1000).toUpperCase() : '';
        const lying = !order.waiting && order.openedAt > 0 && now - order.openedAt > BACKLOG_MS;
        row.dataset.state = order.waiting ? 'waiting' : lying ? 'backlog' : 'open';
        row.append(
          el('b', '', order.waiting ? `WARTET AUF DICH${age ? ` · SEIT ${age}` : ''}` : lying ? `LIEGT SEIT ${age}` : age ? `OFFEN SEIT ${age}` : 'OFFEN'),
          el('span', '', order.text),
        );
        return row;
      })
      : [el('div', 'lz-none', 'KEIN AUFTRAG OFFEN')]));
    book.body.append(list);
    // Orders that do not fit are left out whole. A closing line says how many those are and how long the oldest
    // has been lying: the old ones stand last, and what has been lying for days should not go unseen.
    const oldest = orders.reduce((first, order) => (order.openedAt > 0 && (first === 0 || order.openedAt < first) ? order.openedAt : first), 0);
    const rest = el('div', 'lz-ki-more');
    fitOrders = (): void => {
      const rows = [...list.querySelectorAll<HTMLElement>('.lz-ki-order')];
      for (const row of rows) row.hidden = false;
      rest.remove();
      if (list.scrollHeight <= list.clientHeight + 1) return;
      list.append(rest);
      rest.textContent = '+ 1 WEITERER';
      let hidden = 0;
      for (let last = rows.length - 1; last > 0 && list.scrollHeight > list.clientHeight + 1; last -= 1) {
        const row = rows[last];
        if (row) row.hidden = true;
        hidden += 1;
      }
      const left = orderCount - (rows.length - hidden);
      const lying = oldest > 0 && now - oldest > BACKLOG_MS;
      rest.dataset.state = lying ? 'backlog' : 'open';
      rest.textContent = `+ ${left} ${left === 1 ? 'WEITERER' : 'WEITERE'}${oldest > 0 ? ` · DER ÄLTESTE ${lying ? 'LIEGT' : 'OFFEN'} SEIT ${spanOf((now - oldest) / 1000).toUpperCase()}` : ''}`;
    };

    const machine = field('FORGE · LLM', forge?.state === 'up' ? 'green' : 'amber', 'fill');
    if (forge) {
      if (forge.state !== 'up') attention = true;
      machine.note(forge.since > 0 ? `SEIT ${dayLabel(dateOf(forge.since)).slice(3)}` : '');
      const state = el('div', 'lz-ki-forge');
      state.dataset.state = forge.state;
      state.append(el('b', '', forge.state === 'up' ? 'OBEN' : forge.state === 'down' ? 'AUS' : 'UNKLAR'));
      // The ports that answer; the shell's own is left out, it says nothing about the models.
      const ports = el('div', 'lz-ki-ports');
      ports.append(...forge.ports.filter((port) => port !== 22).map((port) => el('i', '', String(port))));
      machine.body.append(state);
      if (forge.since > 0) machine.body.append(fact(forge.state === 'up' ? 'OHNE AUSFALL' : 'IN DIESEM ZUSTAND', spanOf((now - forge.since) / 1000)));
      machine.body.append(fact('DIENSTE AUF PORT', ''), ports);
      if (forge.checkedAt > 0) machine.body.append(fact('ZULETZT GEPRÜFT', now - forge.checkedAt > 2 * HOUR_MS ? `vor ${spanOf((now - forge.checkedAt) / 1000)}` : clockTime(forge.checkedAt), now - forge.checkedAt > 2 * HOUR_MS ? 'warn' : ''));
    } else {
      machine.body.append(el('div', 'lz-none', 'KEINE ANGABE'));
    }

    const phones = field('CLUSTER', '', 'fill');
    const metric = (label: string): WallMetric | undefined => figures.find((entry) => entry.label.startsWith(label));
    // The first figure that speaks of tokens is the model: what the cluster could deliver, not what runs.
    const model = figures.find((entry) => entry.value.includes('Token/s'));
    phones.note(model ? `${model.value.toUpperCase()} MÖGLICH` : '');
    if (cluster && cluster.phones.length > 0) {
      if (cluster.short.length > 0 || cluster.phones.some((phone) => phone.down || phone.throttled)) attention = true;
      const foot = el('div', 'lz-ki-cellfoot');
      const count = (label: string, value: string, good: boolean): HTMLElement => {
        const entry = el('span', '', `${label} `);
        const figure = el('b', '', value);
        figure.dataset.state = good ? 'ok' : 'warn';
        entry.append(figure);
        return entry;
      };
      const online = cluster.phones.filter((phone) => !phone.down).length;
      foot.append(count('HANDYS', `${online}/${cluster.phones.length}`, online === cluster.phones.length));
      const services = metric('Dienste');
      if (services) foot.append(count('DIENSTE', services.value, services.state === 'ok'));
      if (cluster.copies > 0) foot.append(count('KOPIEN', `${cluster.copiesHealthy}/${cluster.copies}`, cluster.copiesHealthy === cluster.copies));
      phones.body.append(cells(cluster.phones), foot);
    } else {
      phones.body.append(el('div', 'lz-none', 'KEINE ANGABE'));
    }
    low.append(rise(book.root, 8), rise(machine.root, 9), rise(phones.root, 10));

    element.replaceChildren(top, low);
    fitOrders();
    alignToBeat(element, CALM_GRID_MS);
  });

  return {
    element,
    seconds,
    dwell: () => (attention ? seconds * 1.4 : seconds),
    title: 'KI UND AGENTEN',
    subtitle: () => 'LIMIT · HERDE · FORGE · CLUSTER',
    isEmpty: () => !filled,
    // Measured while the page was not up, the list of orders had no height.
    shown: () => {
      fitOrders();
      alignToBeat(element, CALM_GRID_MS);
    },
    update: (status: WallStatus) => render({
      limits: status.limits,
      agents: status.agents,
      orders: status.personal?.orders ?? [],
      orderCount: status.personal?.orderCount ?? 0,
      forge: status.forge ?? null,
      cluster: status.cluster,
      figures: group(status.metrics, 'SMARTPHONE-CLUSTER'),
      slot: Math.floor(Date.now() / 600_000),
    }),
  };
}
