import type { WallLevel } from '../../shared/wall-frame';

export const LEVEL_LABEL: Record<WallLevel, string> = {
  0: '',
  1: 'NIEDRIG',
  2: 'MITTEL',
  3: 'HOCH',
  4: 'KRITISCH',
};

/** Create an element with a class and text in one call. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function ago(at: number, now: number = Date.now()): string {
  if (!(at > 0)) return '';
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 2) return 'gerade eben';
  if (minutes < 60) return `vor ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `vor ${hours} h`;
  return `vor ${Math.round(hours / 24)} T`;
}

const WEEKDAYS = ['SO', 'MO', 'DI', 'MI', 'DO', 'FR', 'SA'];

// The televisions do not all carry the right time zone; the wall is in Germany.
const berlin = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export interface ClockParts {
  date: string;
  time: string;
  utc: string;
  stardate: string;
}

function two(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function clockParts(now: Date): ClockParts {
  const parts: Record<string, string> = {};
  for (const part of berlin.formatToParts(now)) parts[part.type] = part.value;
  const weekday = WEEKDAYS[WEEKDAY_INDEX[parts.weekday ?? ''] ?? now.getDay()] ?? '';
  const year = parts.year ?? '';
  return {
    date: `${weekday} ${parts.day}.${parts.month}.${year}`,
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
    utc: `UTC ${two(now.getUTCHours())}:${two(now.getUTCMinutes())}`,
    // The fan convention for present-day stardates: year and month, then the day.
    stardate: `SD ${year.slice(2)}${parts.month}.${parts.day}`,
  };
}

const numberFormats = new Map<number, Intl.NumberFormat>();

export function formatNumber(value: number, digits: number): string {
  let format = numberFormats.get(digits);
  if (!format) {
    format = new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numberFormats.set(digits, format);
  }
  return format.format(value);
}

/** Prices keep about four significant figures: 24.512 · 3.783 · 91,90 · 1,0872. */
export function formatPrice(value: number): string {
  const abs = Math.abs(value);
  return formatNumber(value, abs >= 1000 ? 0 : abs >= 10 ? 2 : abs >= 1 ? 3 : 4);
}

export function formatChange(percent: number): string {
  const sign = percent > 0 ? '+' : percent < 0 ? '−' : '±';
  return `${sign}${formatNumber(Math.abs(percent), 2)} %`;
}

let regionNames: Intl.DisplayNames | null = null;

export function countryName(iso2: string): string {
  try {
    regionNames ??= new Intl.DisplayNames(['de'], { type: 'region' });
    return regionNames.of(iso2) ?? iso2;
  } catch {
    return iso2;
  }
}

/**
 * Shorten to `max` characters at a word boundary. Nothing on the wall may end
 * in the middle of a word or run under an edge, so texts are cut here, where the
 * cut can be clean, and not by the layout.
 */
// Where a headline can end without sounding cut off: before a subordinate clause or an aside.
const CLAUSE_BREAK = /[;:,]\s|\s[–—-]\s|\s(?:as|after|amid|while|and|but)\s/g;

/**
 * A headline that has to fit `max` letters. Rather than stopping mid-thought
 * with "…", it ends at the last clause break that fits and still keeps more
 * than half of the room: "…, as Zelenskyy meets with Burnham" goes, the main
 * clause stays. Only a headline without such a break is cut at a word.
 */
export function headline(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = -1;
  for (const match of text.matchAll(CLAUSE_BREAK)) {
    if (match.index > max) break;
    if (match.index >= max * 0.55) cut = match.index;
  }
  return cut > 0 ? text.slice(0, cut) : truncate(text, max);
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const space = head.lastIndexOf(' ');
  const cut = space > max * 0.6 ? head.slice(0, space) : head;
  return `${cut.replace(/[\s,;:–—-]+$/, '')}…`;
}

let germanByEnglish: Map<string, string> | null = null;

/** "Philippines" -> "Philippinen": the browser knows every country in both languages. */
export function germanCountry(english: string): string {
  if (!germanByEnglish) {
    germanByEnglish = new Map();
    try {
      const en = new Intl.DisplayNames(['en'], { type: 'region' });
      const de = new Intl.DisplayNames(['de'], { type: 'region' });
      for (let a = 65; a <= 90; a += 1) {
        for (let b = 65; b <= 90; b += 1) {
          const code = String.fromCharCode(a, b);
          const name = en.of(code);
          const german = de.of(code);
          if (name && german && name !== code) germanByEnglish.set(name.toLowerCase(), german);
        }
      }
    } catch {
      // Older engines: the English names stay.
    }
  }
  return germanByEnglish.get(english.trim().toLowerCase()) ?? english;
}

/** "215 GB", "8,4 TB": decimal units, as drives are sold. */
export function formatBytes(bytes: number): string {
  if (!(bytes >= 0)) return '—';
  const [size, unit] = bytes >= 1e12 ? [1e12, 'TB'] : bytes >= 1e9 ? [1e9, 'GB'] : [1e6, 'MB'];
  const value = bytes / size;
  return `${formatNumber(value, value >= 100 ? 0 : 1)} ${unit}`;
}

/**
 * As much of a text as fits `max` letters, ending at a word. Unlike `truncate`
 * it adds no "…": where a line simply has no more room, the words that fit are
 * the whole of what is shown.
 */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max + 1);
  const space = head.lastIndexOf(' ');
  return (space > max * 0.5 ? head.slice(0, space) : text.slice(0, max)).replace(/[\s,;:·–—-]+$/, '');
}

/** A whole number with a real minus sign, and never "-0". */
export function signed(value: number): string {
  const rounded = Math.round(value);
  return rounded < 0 ? `−${-rounded}` : String(rounded);
}
