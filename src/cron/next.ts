/**
 * Next-run calculation for cron expressions.
 *
 * Works in the machine's local timezone or in UTC. It walks civil days and
 * then hours/minutes/seconds, so even "0 0 29 2 *" (leap day) resolves in a
 * few hundred steps. Days skipped by a daylight-saving jump are detected and
 * passed over rather than reported as runs that never happen.
 */
import { ParsedCron, pad } from './parser';

export type Zone = 'local' | 'utc';

interface Civil { y: number; m: number; d: number; }

const MS_PER_DAY = 86400000;

function dayNumber(c: Civil): number {
  return Math.floor(Date.UTC(c.y, c.m - 1, c.d) / MS_PER_DAY);
}

function civilFromDayNumber(n: number): Civil {
  const dt = new Date(n * MS_PER_DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function partsOf(date: Date, zone: Zone): Civil & { h: number; mi: number; s: number } {
  if (zone === 'utc') {
    return {
      y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate(),
      h: date.getUTCHours(), mi: date.getUTCMinutes(), s: date.getUTCSeconds()
    };
  }
  return {
    y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate(),
    h: date.getHours(), mi: date.getMinutes(), s: date.getSeconds()
  };
}

function makeDate(c: Civil, h: number, mi: number, s: number, zone: Zone): Date {
  if (zone === 'utc') {
    return new Date(Date.UTC(c.y, c.m - 1, c.d, h, mi, s));
  }
  return new Date(c.y, c.m - 1, c.d, h, mi, s, 0);
}

export interface NextRunsOptions {
  zone?: Zone;
  /** How many years ahead to search before giving up. */
  maxYears?: number;
}

export interface NextRunsResult {
  runs: Date[];
  /** True when the search window ended before `count` runs were found. */
  exhausted: boolean;
}

export function nextRuns(cron: ParsedCron, from: Date, count = 5, options: NextRunsOptions = {}): NextRunsResult {
  const zone: Zone = options.zone ?? 'local';
  const maxYears = options.maxYears ?? 5;
  const runs: Date[] = [];
  if (count <= 0) { return { runs, exhausted: false }; }

  const start = new Date(from.getTime() + 1000);
  const startParts = partsOf(start, zone);
  const startDay = dayNumber(startParts);
  const lastDay = startDay + Math.ceil(maxYears * 365.25);

  const minutes = cron.minute.values;
  const hours = cron.hour.values;
  const seconds = cron.hasSeconds ? cron.second.values : [0];
  const doms = new Set(cron.dayOfMonth.values);
  const months = new Set(cron.month.values);
  const dows = new Set(cron.dayOfWeek.values);

  for (let n = startDay; n <= lastDay; n++) {
    const civil = civilFromDayNumber(n);
    if (!months.has(civil.m)) { continue; }

    const weekday = ((n + 4) % 7 + 7) % 7; // 1970-01-01 was a Thursday
    const domMatch = doms.has(civil.d);
    const dowMatch = dows.has(weekday);
    const dayMatch = cron.domRestricted && cron.dowRestricted
      ? (domMatch || dowMatch)
      : (domMatch && dowMatch);
    if (!dayMatch) { continue; }

    const isStartDay = n === startDay;
    for (const h of hours) {
      if (isStartDay && h < startParts.h) { continue; }
      for (const mi of minutes) {
        if (isStartDay && h === startParts.h && mi < startParts.mi) { continue; }
        for (const s of seconds) {
          if (isStartDay && h === startParts.h && mi === startParts.mi && s < startParts.s) { continue; }
          const candidate = makeDate(civil, h, mi, s, zone);
          // Daylight saving can remove a wall-clock time; if the date we built
          // does not read back as the time we asked for, that run does not exist.
          const back = partsOf(candidate, zone);
          if (back.y !== civil.y || back.m !== civil.m || back.d !== civil.d ||
              back.h !== h || back.mi !== mi || back.s !== s) {
            continue;
          }
          if (candidate.getTime() <= from.getTime()) { continue; }
          runs.push(candidate);
          if (runs.length >= count) {
            return { runs, exhausted: false };
          }
        }
      }
    }
  }
  return { runs, exhausted: true };
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatRun(date: Date, zone: Zone): string {
  if (zone === 'utc') {
    return `${DAY_NAMES[date.getUTCDay()]} ${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()} ` +
      `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} UTC`;
  }
  return `${DAY_NAMES[date.getDay()]} ${date.getDate()} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** "in 4 minutes" / "in 3 hours" / "in 2 days" for the next run. */
export function relativeFrom(date: Date, now: Date): string {
  const diff = date.getTime() - now.getTime();
  if (diff < 0) { return 'already passed'; }
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) { return 'in under a minute'; }
  if (minutes < 60) { return `in ${minutes} minute${minutes === 1 ? '' : 's'}`; }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest === 0
      ? `in ${hours} hour${hours === 1 ? '' : 's'}`
      : `in ${hours}h ${rest}m`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours === 0
    ? `in ${days} day${days === 1 ? '' : 's'}`
    : `in ${days}d ${restHours}h`;
}
