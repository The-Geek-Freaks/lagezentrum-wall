/**
 * What the pages of the homelab share: the page type, the grid their steps
 * fall on, reading a group of the report, and times as they are in Germany.
 * The televisions do not all carry the right time zone, so nothing here uses
 * the set's own.
 */

import type { WallMetric, WallMetricGroup, WallStatus } from '../../shared/wall-frame';
import type { Page } from './deck';

export type StatusPage = Page & { update(status: WallStatus): void };

// Everything on the calm pages steps on this grid, five times a second at most (see beat.ts).
export const CALM_GRID_MS = 200;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

export function group(groups: WallMetricGroup[], title: string): WallMetric[] {
  return groups.find((entry) => entry.title.startsWith(title))?.items ?? [];
}

const berlinDayTime = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const berlinClock = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
const berlinParts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const berlinDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
const utcShortDate = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit' });
const utcWeekday = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'short' });
const berlinLongDate = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: 'numeric', month: 'long' });
export const berlinHour = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: 'numeric', hourCycle: 'h23' });
export const berlinDay = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short' });

/** "Di., 04:00" -> "DI 04:00" */
export function dayTime(at: number): string {
  return berlinDayTime.format(new Date(at)).replace(/[.,]/g, '').toUpperCase();
}

/** "04:00" */
export function clockTime(at: number): string {
  return berlinClock.format(new Date(at));
}

/** The time of day in Germany as hours with a fraction: 14.5 is half past two. */
export function hourOfDay(at: number): number {
  const parts: Record<string, string> = {};
  for (const part of berlinParts.formatToParts(new Date(at))) parts[part.type] = part.value;
  return Number(parts.hour ?? 0) + Number(parts.minute ?? 0) / 60;
}

/** The day in Germany, written as 2026-12-08. */
export function dateOf(at: number): string {
  return berlinDate.format(new Date(at));
}

/** Whole days from today (in Germany) to a date written as 2026-12-08. */
export function daysUntil(date: string, now: number): number {
  const day = (text: string): number => Date.UTC(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10)));
  return Math.round((day(date) - day(dateOf(now))) / DAY_MS);
}

/** "2026-12-08" -> "DI 08.12." */
export function dayLabel(date: string): string {
  return utcShortDate.format(new Date(`${date}T00:00:00Z`)).replace('.,', '').replace(',', '').toUpperCase();
}

/** "2026-12-08" -> "DI" */
export function weekdayOf(date: string): string {
  return utcWeekday.format(new Date(`${date}T00:00:00Z`)).replace('.', '').toUpperCase();
}

/** "DIENSTAG, 8. DEZEMBER" */
export function longDate(at: number): string {
  return berlinLongDate.format(new Date(at)).toUpperCase();
}

/** The ISO week of the year in Germany. */
export function weekOfYear(at: number): number {
  const [year = 1970, month = 1, day = 1] = dateOf(at).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Thursday of this week decides the year the week belongs to.
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const first = Date.UTC(date.getUTCFullYear(), 0, 1);
  return Math.ceil(((date.getTime() - first) / DAY_MS + 1) / 7);
}

/** "5 h", "2 T", "41 T": how long something has lasted or is ago. */
export function spanOf(seconds: number): string {
  const hours = seconds / 3600;
  if (hours < 1) return `${Math.max(1, Math.round(seconds / 60))} min`;
  return hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} T`;
}

const SYNODIC_DAYS = 29.530588853;
// A new moon: 6 January 2000, 18:14 UTC.
const NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14);

/** Phase of the moon from the calendar alone, "ABNEHMEND · 1 %": good to a few hours, enough for a wall. */
export function moonPhase(now: number): string {
  const phase = (((now - NEW_MOON_MS) / DAY_MS / SYNODIC_DAYS) % 1 + 1) % 1;
  const lit = Math.round(((1 - Math.cos(2 * Math.PI * phase)) / 2) * 100);
  const name = phase < 0.03 || phase >= 0.97 ? 'NEUMOND' : phase < 0.22 ? 'ZUNEHMEND' : phase < 0.28 ? 'ERSTES VIERTEL'
    : phase < 0.47 ? 'ZUNEHMEND' : phase < 0.53 ? 'VOLLMOND' : phase < 0.72 ? 'ABNEHMEND' : phase < 0.78 ? 'LETZTES VIERTEL' : 'ABNEHMEND';
  return `${name} · ${lit} %`;
}
