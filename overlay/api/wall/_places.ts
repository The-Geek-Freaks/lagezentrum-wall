/**
 * Where on the map a headline belongs, from the place it names.
 *
 * The crisis page of the second screen puts a number on the map for every
 * story that names a place, and the same number beside the story. The digest
 * carries no coordinates, so this small table does: towns and regions first
 * (where it happened), countries second (the capital stands for the country).
 * A headline that names none of them gets no number; nothing is guessed.
 *
 * Adjectives are left out on purpose: "Pakistani airstrike in Afghanistan"
 * happened in Afghanistan.
 */

import { regionOfTitle } from './_stories';

export interface Place {
  lat: number;
  lon: number;
}

// name (as English headlines write it) -> latitude, longitude
const TOWNS: Record<string, readonly [number, number]> = {
  gaza: [31.4, 34.4], 'west bank': [32.0, 35.3], jerusalem: [31.78, 35.22], 'tel aviv': [32.08, 34.78], beirut: [33.9, 35.5], damascus: [33.5, 36.3],
  aleppo: [36.2, 37.15], baghdad: [33.3, 44.4], tehran: [35.7, 51.4], riyadh: [24.7, 46.7], sanaa: [15.4, 44.2], aden: [12.8, 45.0], hodeidah: [14.8, 42.95],
  doha: [25.3, 51.5], dubai: [25.2, 55.3], 'abu dhabi': [24.5, 54.4], ankara: [39.9, 32.9], istanbul: [41.0, 29.0], cairo: [30.0, 31.2], hormuz: [26.6, 56.3],
  kyiv: [50.45, 30.5], kiev: [50.45, 30.5], kharkiv: [50.0, 36.2], odesa: [46.5, 30.7], odessa: [46.5, 30.7], poltava: [49.6, 34.5], zaporizhzhia: [47.8, 35.2],
  donetsk: [48.0, 37.8], crimea: [45.0, 34.1], moscow: [55.75, 37.6], kremlin: [55.75, 37.6], minsk: [53.9, 27.6], warsaw: [52.2, 21.0], berlin: [52.5, 13.4],
  paris: [48.9, 2.35], london: [51.5, -0.1], brussels: [50.85, 4.35], rome: [41.9, 12.5], madrid: [40.4, -3.7], athens: [37.98, 23.7], belgrade: [44.8, 20.5],
  tbilisi: [41.7, 44.8], baku: [40.4, 49.9], greenland: [64.2, -51.7],
  beijing: [39.9, 116.4], taipei: [25.0, 121.5], 'hong kong': [22.3, 114.2], tokyo: [35.7, 139.7], seoul: [37.57, 126.98], pyongyang: [39.0, 125.75],
  delhi: [28.6, 77.2], kashmir: [34.1, 74.8], islamabad: [33.7, 73.1], karachi: [24.9, 67.0], balochistan: [28.5, 65.1], kabul: [34.5, 69.2], dhaka: [23.8, 90.4],
  bangkok: [13.75, 100.5], manila: [14.6, 121.0], jakarta: [-6.2, 106.8], papua: [-4.0, 138.5], 'south china sea': [12.0, 114.0],
  khartoum: [15.6, 32.5], darfur: [13.5, 25.0], 'el fasher': [13.63, 25.35], kinshasa: [-4.3, 15.3], goma: [-1.68, 29.2], mogadishu: [2.05, 45.3], tripoli: [32.9, 13.2],
  sahel: [15.0, 0.0], tigray: [14.0, 38.5],
  washington: [38.9, -77.0], 'white house': [38.9, -77.0], pentagon: [38.87, -77.06], 'new york': [40.7, -74.0], 'los angeles': [34.05, -118.25], chicago: [41.9, -87.6],
  ottawa: [45.4, -75.7], toronto: [43.65, -79.4], montreal: [45.5, -73.6], vancouver: [49.3, -123.1], winnipeg: [49.9, -97.1], alaska: [64.2, -149.5], hawaii: [21.3, -157.9],
  'port-au-prince': [18.55, -72.3], caracas: [10.5, -66.9], bogota: [4.7, -74.1], havana: [23.1, -82.4],
};

const COUNTRIES: Record<string, readonly [number, number]> = {
  israel: [31.5, 34.8], palestine: [31.9, 35.2], iran: [35.7, 51.4], iraq: [33.3, 44.4], syria: [33.5, 36.3], lebanon: [33.9, 35.5], jordan: [31.95, 35.9],
  'saudi arabia': [24.7, 46.7], yemen: [15.4, 44.2], oman: [23.6, 58.5], emirates: [24.5, 54.4], uae: [24.5, 54.4], qatar: [25.3, 51.5], bahrain: [26.1, 50.6],
  kuwait: [29.4, 47.98], turkey: [39.9, 32.9], 'türkiye': [39.9, 32.9], egypt: [30.0, 31.2],
  ukraine: [50.45, 30.5], russia: [55.75, 37.6], belarus: [53.9, 27.6], poland: [52.2, 21.0], germany: [52.5, 13.4], france: [48.9, 2.35], britain: [51.5, -0.1],
  england: [51.5, -0.1], scotland: [56.0, -3.2], ireland: [53.35, -6.26], italy: [41.9, 12.5], spain: [40.4, -3.7], portugal: [38.7, -9.1], netherlands: [52.4, 4.9],
  belgium: [50.85, 4.35], sweden: [59.3, 18.1], norway: [59.9, 10.75], finland: [60.2, 24.9], denmark: [55.7, 12.6], austria: [48.2, 16.4], switzerland: [46.9, 7.4],
  hungary: [47.5, 19.0], slovakia: [48.15, 17.1], romania: [44.4, 26.1], bulgaria: [42.7, 23.3], greece: [37.98, 23.7], serbia: [44.8, 20.5], kosovo: [42.66, 21.17],
  bosnia: [43.86, 18.41], croatia: [45.8, 16.0], albania: [41.3, 19.8], moldova: [47.0, 28.9], armenia: [40.2, 44.5], azerbaijan: [40.4, 49.9], estonia: [59.4, 24.75],
  latvia: [56.95, 24.1], lithuania: [54.7, 25.3], cyprus: [35.2, 33.4],
  china: [39.9, 116.4], taiwan: [25.0, 121.5], japan: [35.7, 139.7], 'north korea': [39.0, 125.75], 'south korea': [37.57, 126.98], korea: [37.57, 126.98],
  india: [28.6, 77.2], pakistan: [33.7, 73.1], afghanistan: [34.5, 69.2], bangladesh: [23.8, 90.4], 'sri lanka': [6.9, 79.9], nepal: [27.7, 85.3],
  myanmar: [19.8, 96.1], burma: [19.8, 96.1], thailand: [13.75, 100.5], vietnam: [21.0, 105.85], cambodia: [11.56, 104.9], laos: [17.97, 102.6],
  malaysia: [3.14, 101.7], singapore: [1.35, 103.8], indonesia: [-6.2, 106.8], philippines: [14.6, 121.0], australia: [-35.3, 149.1], 'new zealand': [-41.3, 174.8],
  kazakhstan: [51.2, 71.4], uzbekistan: [41.3, 69.3], kyrgyzstan: [42.9, 74.6], tajikistan: [38.6, 68.8], mongolia: [47.9, 106.9],
  nigeria: [9.1, 7.4], kenya: [-1.3, 36.8], ethiopia: [9.0, 38.75], 'south sudan': [4.85, 31.6], sudan: [15.6, 32.5], somalia: [2.05, 45.3], congo: [-4.3, 15.3],
  drc: [-4.3, 15.3], ghana: [5.6, -0.2], senegal: [14.7, -17.4], mali: [12.65, -8.0], 'burkina faso': [12.37, -1.5], niger: [13.5, 2.1], chad: [12.1, 15.05],
  cameroon: [3.87, 11.5], uganda: [0.35, 32.6], tanzania: [-6.8, 39.3], rwanda: [-1.95, 30.06], burundi: [-3.4, 29.4], mozambique: [-25.97, 32.6],
  zimbabwe: [-17.8, 31.05], zambia: [-15.4, 28.3], angola: [-8.8, 13.2], namibia: [-22.6, 17.1], libya: [32.9, 13.2], tunisia: [36.8, 10.2], algeria: [36.75, 3.06],
  morocco: [34.0, -6.8], eritrea: [15.3, 38.9], 'south africa': [-25.75, 28.2], madagascar: [-18.9, 47.5], malawi: [-13.97, 33.8],
  'united states': [38.9, -77.0], usa: [38.9, -77.0], canada: [45.4, -75.7], california: [36.8, -119.4], texas: [31.0, -99.0], florida: [27.8, -81.7],
  mexico: [19.4, -99.1], brazil: [-15.8, -47.9], argentina: [-34.6, -58.4], chile: [-33.45, -70.67], colombia: [4.7, -74.1], peru: [-12.05, -77.04],
  venezuela: [10.5, -66.9], ecuador: [-0.2, -78.5], bolivia: [-16.5, -68.15], paraguay: [-25.3, -57.6], uruguay: [-34.9, -56.2], cuba: [23.1, -82.4],
  haiti: [18.55, -72.3], guatemala: [14.6, -90.5], honduras: [14.1, -87.2], 'el salvador': [13.7, -89.2], nicaragua: [12.1, -86.3], 'costa rica': [9.9, -84.1],
  panama: [9.0, -79.5], jamaica: [18.0, -76.8],
};

function matcher(table: Record<string, readonly [number, number]>): RegExp {
  // Longest names first, so "south sudan" is not read as "sudan".
  const names = Object.keys(table).sort((a, b) => b.length - a.length).map((name) => name.replace(/[ -]/g, '[ -]'));
  return new RegExp(`\\b(?:${names.join('|')})\\b`, 'gi');
}

const TOWN_PATTERN = matcher(TOWNS);
const COUNTRY_PATTERN = matcher(COUNTRIES);

function lookup(table: Record<string, readonly [number, number]>, found: string): Place | null {
  const entry = table[found.toLowerCase().replace(/-/g, ' ')] ?? table[found.toLowerCase()];
  return entry ? { lat: entry[0], lon: entry[1] } : null;
}

type Table = Record<string, readonly [number, number]>;

/**
 * The place an English headline names: a town or region before a country, the first of its kind. Null when it
 * names none. With `region`, a place of that region comes first: "Doha Forum: UN chief warns of meddling in
 * Sudan's war" stands in the column for Africa and belongs on the map in Sudan, not in Doha.
 */
export function placeOfTitle(title: string, region = ''): Place | null {
  const found: Array<[table: Table, name: string]> = [
    ...(title.match(TOWN_PATTERN) ?? []).map((name): [Table, string] => [TOWNS, name]),
    ...(title.match(COUNTRY_PATTERN) ?? []).map((name): [Table, string] => [COUNTRIES, name]),
  ];
  const home = region ? found.find(([, name]) => regionOfTitle(name, '') === region) : undefined;
  const [table, name] = home ?? found[0] ?? [];
  return table && name ? lookup(table, name) : null;
}
