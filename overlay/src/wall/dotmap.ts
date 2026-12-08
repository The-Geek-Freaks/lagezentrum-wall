/**
 * The world as a field of dots. One cell of the grid in welt-data.ts is one
 * dot; all dots of one colour are a single path, so a television paints the
 * whole map once and leaves it alone. The grid knows which country a cell
 * belongs to, so a country is coloured by its shape.
 *
 * Measured on the TCL on 8 December 2026: the dot map with its movement takes
 * 24 per cent of one core, the map of filled country shapes took 62.
 */

import { svg } from './ui';
import { WELT } from './welt-data';

export type Cell = readonly [col: number, row: number, code: string];

export interface DotMap {
  width: number;
  height: number;
  /** The cells of land inside the window. */
  cells: Cell[];
  /** Where a place lies on the drawing. */
  project(lon: number, lat: number): [x: number, y: number];
  /** The middle of a cell on the drawing. */
  at(cell: Cell): [x: number, y: number];
  /** Longitude and latitude of a cell's middle. */
  lonLat(cell: Cell): [lon: number, lat: number];
  /** One path for a set of cells. `size` scales the dot against the cell (1: the map's own). */
  dots(cells: readonly Cell[], color: string, opacity?: number, size?: number): SVGElement;
  /** The diameter of a dot. */
  dot: number;
}

const SPAN = WELT.top - WELT.bottom;

function codeAt(col: number, row: number): string {
  return WELT.cells[row]?.slice(col * 2, col * 2 + 2) ?? '..';
}

/** A window of the world, drawn into `width` by `height`. Without bounds: all of it. */
export function dotMap(width: number, height: number, west = -180, east = 180, north: number = WELT.top, south: number = WELT.bottom): DotMap {
  const colA = Math.max(0, Math.round(((west + 180) / 360) * WELT.cols));
  const colB = Math.min(WELT.cols, Math.round(((east + 180) / 360) * WELT.cols));
  const rowA = Math.max(0, Math.round(((WELT.top - north) / SPAN) * WELT.rows));
  const rowB = Math.min(WELT.rows, Math.round(((WELT.top - south) / SPAN) * WELT.rows));
  const cellW = width / (colB - colA);
  const cellH = height / (rowB - rowA);
  const cells: Cell[] = [];
  for (let row = rowA; row < rowB; row += 1) {
    for (let col = colA; col < colB; col += 1) {
      const code = codeAt(col, row);
      if (code !== '..') cells.push([col, row, code]);
    }
  }
  const at = ([col, row]: Cell): [number, number] => [(col - colA + 0.5) * cellW, (row - rowA + 0.5) * cellH];
  // Cells wider than high become short strokes, so that land still reads as an area.
  const dash = Math.max(0, cellW - cellH) * 0.7;
  const dot = Math.min(cellW, cellH) * 0.62;
  return {
    width,
    height,
    cells,
    project: (lon, lat) => [(((lon + 180) / 360) * WELT.cols - colA) * cellW, (((WELT.top - lat) / SPAN) * WELT.rows - rowA) * cellH],
    at,
    lonLat: ([col, row]) => [((col + 0.5) / WELT.cols) * 360 - 180, WELT.top - ((row + 0.5) / WELT.rows) * SPAN],
    dots: (list, color, opacity = 1, size = 1) => {
      let d = '';
      for (const cell of list) {
        const [x, y] = at(cell);
        d += `M${(x - dash / 2).toFixed(1)} ${y.toFixed(1)}h${dash.toFixed(1)}`;
      }
      return svg('path', { d, fill: 'none', stroke: color, 'stroke-width': (dot * size).toFixed(2), 'stroke-linecap': 'round', opacity: String(opacity) });
    },
    dot,
  };
}

const middles = new Map<string, [number, number]>();

/** Where a country lies: the middle of its cells, or of its outline where it is too small for a cell. Null when unknown. */
export function countryMiddle(code: string): [lon: number, lat: number] | null {
  if (middles.size === 0) {
    const sums = new Map<string, [number, number, number]>();
    for (let row = 0; row < WELT.rows; row += 1) {
      for (let col = 0; col < WELT.cols; col += 1) {
        const owner = codeAt(col, row);
        if (owner === '..') continue;
        const sum = sums.get(owner) ?? [0, 0, 0];
        sums.set(owner, [sum[0] + col + 0.5, sum[1] + row + 0.5, sum[2] + 1]);
      }
    }
    for (const [owner, [cols, rows, count]] of sums) {
      middles.set(owner, [(cols / count / WELT.cols) * 360 - 180, WELT.top - (rows / count / WELT.rows) * SPAN]);
    }
    for (const [owner, [lon, lat]] of Object.entries(WELT.small)) middles.set(owner, [lon, lat]);
  }
  return middles.get(code) ?? null;
}

/**
 * Whether the sun is above the horizon at a place right now. Declination and
 * the subsolar longitude from the date and the clock; good to a degree, which
 * is finer than a cell of the grid.
 */
export function sunlit(lon: number, lat: number, now: number): boolean {
  const date = new Date(now);
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = (now - start) / 86_400_000;
  const declination = -23.44 * Math.cos(((2 * Math.PI) / 365) * (day + 10));
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60;
  const subsolar = (12 - hours) * 15;
  const rad = Math.PI / 180;
  const height = Math.sin(lat * rad) * Math.sin(declination * rad) + Math.cos(lat * rad) * Math.cos(declination * rad) * Math.cos((lon - subsolar) * rad);
  return height > 0;
}
