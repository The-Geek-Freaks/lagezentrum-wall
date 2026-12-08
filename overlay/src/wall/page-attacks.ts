/**
 * Where the refused connection attempts come from: the world as dots, the
 * countries of origin in red by their shape, an arc from each to the house,
 * and the count of the last hour. Beside it the ranking and the DNS filter.
 *
 * Countries come from the reporter, which looks every address up in a local
 * copy of DB-IP's country database (CC BY 4.0, named on the page); nothing is
 * sent anywhere to find them. The DNS field shows totals and blocked domains,
 * never which device asked for what.
 */

import type { WallDefense, WallDns } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import { countryMiddle, dotMap } from './dotmap';
import { clip, countryName, el, formatNumber } from './format';
import { barRow, drawn, field, fitChildren, rise, svgText } from './parts';
import { CALM_GRID_MS, type StatusPage } from './times';
import { onChange, onFonts, setFigure, svg } from './ui';

// The town the house stands in: longitude, latitude.
const HOME: [number, number] = [13.405, 52.52];
const MAP_W = 600;
const MAP_H = 300;
const ARCS = 12;
// As many arcs carry their country's code as the ranking beside the map has rows.
const LABELS = 6;
const ROWS = 6;
// Names that do not fit the ranking in full.
const SHORT: Record<string, string> = { US: 'USA', GB: 'GROSSBRITANNIEN', AE: 'EMIRATE', BA: 'BOSNIEN', DO: 'DOMINIK. REP.', CD: 'KONGO (DR)', CF: 'ZENTRALAFRIKA' };
// Where the arc starts for countries whose middle lies far from where their networks are.
const ORIGIN: Record<string, [number, number]> = {
  US: [-97, 39], CA: [-96, 54], FR: [2.5, 46.5], NL: [5.3, 52.2], GB: [-1.5, 53], NO: [9, 61], RU: [45, 56], CN: [112, 33], AU: [146, -32],
};

export function attackPage(seconds: number): StatusPage {
  const element = el('div', 'lz-at');
  const map = field('HERKUNFT DER ABGEWIESENEN VERSUCHE', 'red', 'lz-at-map');
  map.note('LETZTE STUNDE');
  const chart = svg('svg', { viewBox: `0 0 ${MAP_W} ${MAP_H}` });
  const world = dotMap(MAP_W, MAP_H);
  const land = world.dots(world.cells, '#2f7a9c', 0.7);
  const origins = svg('g', {});
  const lines = svg('g', {});
  chart.append(land, origins, lines);
  const figure = el('div', 'lz-at-num');
  const total = el('b', '', '—');
  const totalNote = el('span', '', '');
  figure.append(total, totalNote);
  map.body.append(chart, figure, el('div', 'lz-at-src', 'LÄNDERZUORDNUNG: DB-IP.COM · CC BY 4.0'));

  const side = el('div', 'lz-at-side');
  const ranking = field('HERKUNFT', 'amber');
  const rankingList = el('div', 'lz-bars');
  ranking.body.append(rankingList);
  const filter = field('DNS-FILTER', 'violet');
  const filterBody = el('div', 'lz-at-dns');
  filter.body.append(filterBody);
  onFonts(() => fitChildren(filterBody));
  side.append(rise(ranking.root, 2), rise(filter.root, 6));
  element.append(rise(map.root, 0), side);

  const home = world.project(HOME[0], HOME[1]);

  const draw = (defense: WallDefense): void => {
    const most = Math.max(1, ...defense.countries.map((entry) => entry.count));
    const red: SVGElement[] = [];
    const strokes: SVGElement[] = [];
    // First every arc, then the codes: a code may stand beside an arc, never on one.
    interface Arc { code: string; count: number; from: [number, number]; distance: number }
    const arcs: Arc[] = [];
    const onArcs: Array<[number, number]> = [];
    defense.countries.slice(0, ARCS).forEach((entry, index) => {
      const share = entry.count / most;
      const own = world.cells.filter((cell) => cell[2] === entry.code);
      const middle = ORIGIN[entry.code] ?? countryMiddle(entry.code);
      if (own.length > 0) red.push(world.dots(own, '#ff4b5c', 0.45 + 0.55 * share, 1.15));
      if (!middle) return;
      const from = world.project(middle[0], middle[1]);
      // A country too small for a cell of its own is one red dot.
      if (own.length === 0) red.push(svg('circle', { cx: from[0].toFixed(1), cy: from[1].toFixed(1), r: (world.dot * 0.7).toFixed(1), fill: '#ff4b5c', opacity: (0.45 + 0.55 * share).toFixed(2) }));
      const distance = Math.hypot(home[0] - from[0], home[1] - from[1]);
      if (distance < 3) return;
      const lift = Math.max(18, Math.abs(from[0] - home[0]) * 0.28);
      const control: [number, number] = [(from[0] + home[0]) / 2, Math.min(from[1], home[1]) - lift];
      strokes.push(drawn(svg('path', { d: `M${from[0].toFixed(1)} ${from[1].toFixed(1)}Q${control[0].toFixed(1)} ${control[1].toFixed(1)} ${home[0].toFixed(1)} ${home[1].toFixed(1)}`, fill: 'none', stroke: '#ff4b5c', 'stroke-width': (1 + 2.5 * share).toFixed(1), opacity: 0.9 }), distance * 1.6 + lift * 2, index + 3));
      for (let step = 1; step < 16; step += 1) {
        const t = step / 16;
        onArcs.push([(1 - t) ** 2 * from[0] + 2 * (1 - t) * t * control[0] + t ** 2 * home[0], (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * control[1] + t ** 2 * home[1]]);
      }
      if (index < LABELS) arcs.push({ code: entry.code, count: entry.count, from, distance });
    });
    // Where a code already stands: left, top, width, height.
    const taken: Array<[number, number, number, number]> = [[home[0] - 14, home[1] - 14, 28, 28]];
    for (const arc of arcs) {
      const text = `${arc.code} ${formatNumber(arc.count, 0)}`;
      const width = text.length * 6.6 + 6;
      const away: [number, number] = [(arc.from[0] - home[0]) / arc.distance, (arc.from[1] - home[1]) / arc.distance];
      // On the far side of its origin, seen from the house; failing that below, above, or further out.
      const spots: Array<[number, number]> = [
        [arc.from[0] + away[0] * 22, arc.from[1] + away[1] * 16 + 4],
        [arc.from[0], arc.from[1] + 20],
        [arc.from[0], arc.from[1] - 12],
        [arc.from[0] + away[0] * 44, arc.from[1] + away[1] * 30 + 4],
        [arc.from[0] + (away[0] >= 0 ? 1 : -1) * (width / 2 + 10), arc.from[1] + 4],
      ];
      const free = spots.find(([x, y]) => {
        const box: [number, number, number, number] = [x - width / 2, y - 11, width, 14];
        if (box[0] < 2 || box[1] < 2 || box[0] + box[2] > MAP_W - 2 || box[1] + box[3] > MAP_H - 2) return false;
        if (taken.some(([left, top, w, h]) => box[0] < left + w && box[0] + box[2] > left && box[1] < top + h && box[1] + box[3] > top)) return false;
        return !onArcs.some(([px, py]) => px > box[0] - 2 && px < box[0] + box[2] + 2 && py > box[1] - 2 && py < box[1] + box[3] + 2);
      });
      if (!free) continue;
      taken.push([free[0] - width / 2, free[1] - 11, width, 14]);
      strokes.push(svgText(text, free[0], free[1], 'lz-at-label'));
    }
    strokes.push(
      svg('circle', { cx: home[0].toFixed(1), cy: home[1].toFixed(1), r: 12, fill: 'none', stroke: '#62d9ff', 'stroke-width': 1.2, class: 'lz-ping' }),
      svg('circle', { cx: home[0].toFixed(1), cy: home[1].toFixed(1), r: 4, fill: '#62d9ff' }),
    );
    origins.replaceChildren(...red);
    lines.replaceChildren(...strokes);
    alignToBeat(element, CALM_GRID_MS);
  };

  let filled = false;
  const render = onChange<{ defense: WallDefense | null; dns: WallDns | null }>(({ defense, dns }) => {
    filled = defense !== null && defense.countries.length > 0;
    if (defense) {
      draw(defense);
      setFigure(total, formatNumber(defense.lastHour, 0));
      totalNote.textContent = `VERSUCHE AUS ${defense.countries.length}${defense.countries.length >= 14 ? '+' : ''} LÄNDERN`;
      const most = Math.max(1, ...defense.countries.map((entry) => entry.count));
      rankingList.replaceChildren(...defense.countries.slice(0, ROWS).map((entry, index) =>
        barRow(SHORT[entry.code] ?? clip(countryName(entry.code).toUpperCase(), 16), formatNumber(entry.count, 0), entry.count / most, index + 3)));
    }
    if (dns && dns.queries > 0) {
      // Queries of the last day, said as what goes through in a minute.
      filter.note(`${formatNumber(dns.queries / 1440, 0)} JE MINUTE`);
      filterBody.replaceChildren(
        el('div', 'lz-sublab', `${formatNumber(dns.blocked, 0)} GEBLOCKT IN 24 H · MEIST:`),
        ...dns.topBlocked.slice(0, 5).map((entry) => {
          const row = el('div', 'lz-at-domain');
          // A long address breaks after a dot or a hyphen, not in the middle of a word.
          row.append(el('span', '', entry.name.replace(/([.-])/g, '$1\u200b')), el('b', '', formatNumber(entry.count, 0)));
          return row;
        }),
      );
      // As many names as the field holds whole.
      fitChildren(filterBody);
    } else {
      filter.note('');
      filterBody.replaceChildren(el('div', 'lz-none', 'KEINE ZAHLEN'));
    }
  });

  return {
    element,
    seconds,
    title: 'ANGRIFFE',
    subtitle: () => 'HERKUNFT · LETZTE STUNDE',
    isEmpty: () => !filled,
    shown: () => alignToBeat(element, CALM_GRID_MS),
    update: (status) => render({ defense: status.defense, dns: status.dns }),
  };
}
