/**
 * The crisis regions: a band of the map on top, three columns below. Every
 * story that names a place carries a number, and the same number stands on
 * the map where it happened.
 *
 * A column holds what the server gives it: crises only, in German only, the
 * gravest first. Of those, as many as fit with their whole headline in large
 * type; rather two that can be read from the sofa than four that cannot.
 *
 * Nothing stays empty: a region without a story takes no column, the type is
 * the largest in which every story still fits, the columns are as tall as
 * their longest, and the map takes the height they leave.
 */

import type { WallHeadline, WallRegionColumn } from '../../shared/wall-frame';
import { alignToBeat } from './beat';
import type { Page } from './deck';
import { dotMap } from './dotmap';
import { el } from './format';
import { field, fitChildren, headlineRow, rise, svgText, type Field } from './parts';
import { CALM_GRID_MS } from './times';
import { onChange, onFonts, svg } from './ui';

const REGION_LABEL: Record<string, string> = {
  middleeast: 'NAHER OSTEN',
  europe: 'EUROPA',
  asia: 'ASIEN-PAZIFIK',
  africa: 'AFRIKA',
  // The group holds Canadian newsrooms as well, and their by-elections are no news from the USA.
  us: 'NORDAMERIKA',
  latam: 'LATEINAMERIKA',
};

const MAP_W = 884;
// The band of the map is at least this high; it takes what the columns leave.
const MAP_MIN_H = 176;
const BAND_GAP = 8;
// The sizes of type a page tries for all its columns, the largest first, in px; the last is the ordinary size.
const SIZES = [21, 18, 15] as const;
const ORDINARY = 15;
// And those a single column tries that ends well above the others.
const COLUMN_SIZES = [27, 24, 21, 20, 19, 18, 17, 16] as const;
// What a row takes beside its title, in letters of that title: the line with the newsroom and its age, and the row's own margins.
const ROW_WEIGHT = 28;
const LEVEL_COLOR: Record<number, string> = { 4: '#ff4b5c', 3: '#ff8438', 2: '#ffb648' };
// The stay follows the headlines on the page: what one takes to read, what the page needs before the first, and the bounds.
const SECONDS_PER_ROW = 9;
const SECONDS_BASE = 25;
const SHORTEST_SECONDS = 45;
const LONGEST_SECONDS = 110;

function colorOf(story: WallHeadline): string {
  return LEVEL_COLOR[story.level] ?? '#7fa9bb';
}

/** `active` false takes the page out of the rotation: the view shows the regions on one page or on two, never on both. */
export type CrisisPage = Page & { update(columns: Map<string, WallRegionColumn>, active?: boolean): void };

/**
 * One page of three region columns under their part of the map. `subtitle` names them in the title bar;
 * `window` is the part of the world the band shows: west, east, north, south in degrees.
 */
export function crisisPage(keys: readonly string[], subtitle: string, window: readonly [west: number, east: number, north: number, south: number]): CrisisPage {
  const element = el('div', 'lz-rg');
  const band = rise(el('div', 'lz-rg-map'), 0);
  const chart = svg('svg', { viewBox: `0 0 ${MAP_W} ${MAP_MIN_H}` });
  const land = svg('g', {});
  const marks = svg('g', {});
  chart.append(land, marks);
  band.append(chart);
  let world = dotMap(MAP_W, MAP_MIN_H, ...window);
  let mapHeight = 0;
  /** Draws the land for a band of this height: a higher band shows the same part of the world less flattened. */
  const drawMap = (height: number): void => {
    if (height === mapHeight) return;
    mapHeight = height;
    world = dotMap(MAP_W, height, ...window);
    chart.setAttribute('viewBox', `0 0 ${MAP_W} ${height}`);
    land.replaceChildren(world.dots(world.cells, '#2f7a9c', 0.75));
  };
  drawMap(MAP_MIN_H);

  const columns = el('div', 'lz-rg-cols');
  const fields: Array<{ box: Field; list: HTMLElement; blocks: HTMLElement }> = keys.map((key, slot) => {
    const box = field(REGION_LABEL[key] ?? key.toUpperCase());
    // How grave the column is, as one block per story in its colour, where other fields have a note.
    const blocks = el('span', 'lz-sev');
    box.root.querySelector('.lz-lab')?.append(blocks);
    const list = el('div', 'lz-hls');
    box.body.append(list);
    columns.append(rise(box.root, slot * 2 + 2));
    return { box, list, blocks };
  });
  element.append(band, columns);

  let stories: WallHeadline[][] = keys.map(() => []);
  let rows = 0;
  let active = true;

  /** Fills every column in one size of type and fits it; returns how many stories stand on the page then, -1 when something runs over. */
  const fill = (size: number, now: number): number => {
    columns.style.setProperty('--hl', `${size}px`);
    let shown = 0;
    let fits = true;
    fields.forEach(({ list }, slot) => {
      const items = stories[slot] ?? [];
      // Every row keeps the room of a number, so that numbering a row never makes it one line longer.
      list.style.removeProperty('--hl');
      list.replaceChildren(...(items.length > 0
        ? items.map((story) => {
          const row = headlineRow(story, now, { rated: true });
          row.classList.add('num');
          return row;
        })
        : [el('div', 'lz-none', 'KEINE KRISENMELDUNG')]));
      if (items.length > 0) shown += fitChildren(list);
      // The first story always stands; a size or width in which even that one does not fit, or a word runs out of its column, is none to use.
      if (list.scrollHeight > list.clientHeight + 1 || [...list.querySelectorAll('b')].some((title) => title.scrollWidth > title.clientWidth + 1)) fits = false;
    });
    return fits ? shown : -1;
  };

  /** Fits every column, then numbers what is shown and names a place, and puts the same numbers on the map. */
  const layout = (): void => {
    const now = Date.now();
    columns.style.setProperty('--n', String(Math.max(1, stories.filter((items) => items.length > 0).length)));
    // A region without a story takes no column; the others share the width.
    fields.forEach(({ box }, slot) => {
      box.root.hidden = (stories[slot] ?? []).length === 0 && stories.some((other) => other.length > 0);
    });
    // The columns get all the room there is, and the largest type in which every story fits; then they are cut
    // to the height of their longest, and the map takes the rest.
    const height = element.clientHeight;
    band.style.height = `${MAP_MIN_H}px`;
    columns.style.top = `${MAP_MIN_H + BAND_GAP}px`;
    columns.style.gridTemplateColumns = '';
    // What the ordinary type shows is the measure: a larger type is taken only if it shows as many stories.
    let most = fill(ORDINARY, now);
    let size: number = ORDINARY;
    for (const candidate of SIZES) {
      if (candidate !== ORDINARY && most > 0 && fill(candidate, now) >= most) {
        size = candidate;
        break;
      }
    }
    if (size === ORDINARY) fill(ORDINARY, now);
    // A column with less to say is narrower, so that all of them end at about the same height: its lines break
    // sooner, the others get the width. Several weightings are tried; kept is the one with the most stories and,
    // among those, the one whose columns differ least in height.
    const visible = fields.filter(({ box }) => !box.root.hidden);
    const content = (list: HTMLElement): number => [...list.children].reduce((sum, row) => sum + ((row as HTMLElement).hidden ? 0 : (row as HTMLElement).offsetHeight), 0);
    const spread = (): number => {
      const heights = visible.map(({ list }) => content(list));
      return Math.max(...heights) - Math.min(...heights);
    };
    if (visible.length > 1) {
      const weights = fields.map(({ box }, slot) => (box.root.hidden ? -1 : (stories[slot] ?? []).reduce((sum, story) => sum + story.title.length + ROW_WEIGHT, 0))).filter((weight) => weight >= 0);
      const all = weights.reduce((sum, weight) => sum + weight, 0) || 1;
      let best = { template: '', count: most, spread: spread() };
      for (const pull of [1, 0.8, 0.6, 0.45, 0.3, 0.15]) {
        // No column narrower than seven tenths of an even share: below that, long words run out of it.
        const template = weights.map((weight) => `minmax(0, ${Math.max(0.7 / visible.length, pull * (weight / all) + (1 - pull) / visible.length).toFixed(3)}fr)`).join(' ');
        columns.style.gridTemplateColumns = template;
        const count = fill(size, now);
        const uneven = spread();
        if (count > 0 && (count > best.count || (count === best.count && uneven < best.spread))) best = { template, count, spread: uneven };
      }
      columns.style.gridTemplateColumns = best.template;
      most = fill(size, now);
    }
    // A column that still ends well above the foot of the longest takes a larger type of its own, as long as it
    // loses no story by it and does not become the longest.
    const tallest = Math.max(0, ...visible.map(({ list }) => content(list)));
    for (const { list } of visible) {
      if (tallest - content(list) < tallest * 0.15) continue;
      const rowsShown = [...list.children].filter((row) => !(row as HTMLElement).hidden).length;
      for (const candidate of COLUMN_SIZES) {
        if (candidate <= size) break;
        list.style.setProperty('--hl', `${candidate}px`);
        const fitted = fitChildren(list);
        const runsOver = list.scrollHeight > list.clientHeight + 1 || [...list.querySelectorAll('b')].some((title) => title.scrollWidth > title.clientWidth + 1);
        if (fitted === rowsShown && !runsOver && content(list) <= tallest + 2) break;
        list.style.removeProperty('--hl');
        fitChildren(list);
      }
    }
    if (height > 0) {
      const needed = Math.max(0, ...fields.filter(({ box }) => !box.root.hidden).map(({ box, list }) => {
        const shownRows = [...list.children].filter((row) => !(row as HTMLElement).hidden) as HTMLElement[];
        return box.root.offsetHeight - list.clientHeight + shownRows.reduce((sum, row) => sum + row.offsetHeight, 0) + 2;
      }));
      const bandHeight = Math.max(MAP_MIN_H, Math.round(height - needed - BAND_GAP));
      band.style.height = `${bandHeight}px`;
      columns.style.top = `${bandHeight + BAND_GAP}px`;
      drawMap(bandHeight);
    }
    let number = 0;
    rows = 0;
    const placed: Array<[x: number, y: number]> = [];
    const drawing: SVGElement[] = [];
    fields.forEach(({ list, blocks }, slot) => {
      const items = stories[slot] ?? [];
      // What is on the wall, each with its row: a long story may have given way to a shorter one after it.
      const shown = items.map((story, index) => ({ story, row: list.children[index] as HTMLElement | undefined })).filter((entry) => entry.row && !entry.row.hidden);
      rows += shown.length;
      blocks.replaceChildren(...shown.map(({ story }) => {
        const block = el('i');
        block.style.setProperty('--c', colorOf(story));
        return block;
      }));
      shown.forEach(({ story, row }) => {
        if (!story.place) return;
        const [x, y] = world.project(story.place.lon, story.place.lat);
        if (x < 6 || x > MAP_W - 6 || y < 6 || y > mapHeight - 6) return;
        number += 1;
        const mark = el('i', 'lz-hl-n');
        mark.append(el('u', '', String(number)));
        row?.prepend(mark);
        // Two stories in one town: the second number stands beside the first, not on it.
        const crowd = placed.filter(([otherX, otherY]) => Math.abs(otherX - x) < 16 && Math.abs(otherY - y) < 16).length;
        placed.push([x, y]);
        const color = colorOf(story);
        const tagX = x + 16.5 + crowd * 20;
        const tagY = y - 11.5;
        const ring = svg('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 13, fill: 'none', stroke: color, 'stroke-width': 1, class: 'lz-ping' });
        drawing.push(
          ring,
          svg('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 4, fill: color }),
          svg('rect', { x: (tagX - 7.5).toFixed(1), y: (tagY - 7.5).toFixed(1), width: 15, height: 15, fill: color, transform: `rotate(45 ${tagX.toFixed(1)} ${tagY.toFixed(1)})` }),
          svgText(String(number), tagX, tagY + 4, 'lz-rg-num'),
        );
      });
    });
    marks.replaceChildren(...drawing);
    alignToBeat(element, CALM_GRID_MS);
  };
  // Measured before the fonts are there, the rows come out taller than they are.
  onFonts(layout);

  const render = onChange<WallHeadline[][]>((value) => {
    stories = value;
    layout();
  });

  return {
    element,
    seconds: LONGEST_SECONDS,
    dwell: () => Math.min(LONGEST_SECONDS, Math.max(SHORTEST_SECONDS, SECONDS_BASE + rows * SECONDS_PER_ROW)),
    title: 'KRISEN',
    subtitle: () => subtitle,
    isEmpty: () => !active || stories.every((items) => items.length === 0),
    // Measured while the page was not up yet, it may have had no height.
    shown: () => {
      if (mapHeight === MAP_MIN_H) layout();
      alignToBeat(element, CALM_GRID_MS);
    },
    update: (byKey, on = true) => {
      active = on;
      render(keys.map((key) => byKey.get(key)?.items ?? []));
    },
  };
}
