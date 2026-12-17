/**
 * Turns a parsed cron expression into plain English.
 * Two outputs: a full sentence for the panel/hover, and a compact label
 * for the tree view and status text.
 */
import { ParsedCron, dayName, monthName, pad, humanField, MONTH_SPEC, DOW_SPEC } from './parser';

function isWild(raw: string): boolean {
  return raw === '*' || raw === '?';
}

function stepOf(raw: string): number {
  const i = raw.indexOf('/');
  return i >= 0 ? parseInt(raw.slice(i + 1), 10) : 0;
}

function joinList(items: string[]): string {
  if (items.length <= 1) { return items[0] ?? ''; }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function clock(hour: number, minute: number, second: number, hasSeconds: boolean): string {
  return hasSeconds ? `${pad(hour)}:${pad(minute)}:${pad(second)}` : `${pad(hour)}:${pad(minute)}`;
}

function timeText(c: ParsedCron): string {
  const min = c.minute;
  const hr = c.hour;
  const sec = c.second;
  const minStep = stepOf(min.raw);
  const hrStep = stepOf(hr.raw);
  const everySecond = c.hasSeconds && isWild(sec.raw);

  if (c.hasSeconds && everySecond && isWild(min.raw) && isWild(hr.raw)) {
    return 'every second';
  }
  if (c.hasSeconds && !isWild(sec.raw) && isWild(min.raw) && isWild(hr.raw)) {
    return sec.values.length === 1
      ? `every minute at second ${sec.values[0]}`
      : `every minute at seconds ${joinList(sec.values.map(String))}`;
  }
  if (isWild(min.raw) && isWild(hr.raw)) {
    return 'every minute';
  }
  if (minStep > 1 && isWild(hr.raw)) {
    return `every ${minStep} minutes`;
  }
  if (isWild(hr.raw) && hrStep > 1) {
    return `every ${hrStep} hours at minute ${joinList(min.values.map(String))}`;
  }
  if (isWild(hr.raw)) {
    return min.values.length === 1
      ? `at minute ${min.values[0]} of every hour`
      : `at minutes ${joinList(min.values.map(String))} of every hour`;
  }
  if (isWild(min.raw)) {
    return `every minute of hour ${joinList(hr.values.map(v => pad(v)))}`;
  }
  if (hr.values.length === 1 && min.values.length === 1) {
    return `at ${clock(hr.values[0], min.values[0], sec.values[0] ?? 0, c.hasSeconds)}`;
  }
  if (hr.values.length === 1 && min.values.length > 1) {
    return `at minutes ${joinList(min.values.map(String))} past ${pad(hr.values[0])}:00`;
  }
  if (hr.values.length > 1 && min.values.length === 1) {
    return `at minute ${min.values[0]} past hours ${joinList(hr.values.map(v => pad(v)))}`;
  }
  return `at minute ${joinList(min.values.map(String))} of hours ${joinList(hr.values.map(v => pad(v)))}`;
}

function dayText(c: ParsedCron): string {
  const dom = c.dayOfMonth;
  const dow = c.dayOfWeek;
  const domText = dom.wildcard && dom.step === 1
    ? 'every day'
    : `day ${humanField({ kind: 'dom', label: 'day of month', unit: 'day of month', min: 1, max: 31 }, dom.raw, dom.values, dom.wildcard, dom.step)} of the month`;
  const dowText = dow.wildcard && dow.step === 1
    ? 'every day of the week'
    : humanField(DOW_SPEC, dow.raw, dow.values, dow.wildcard, dow.step);

  const dowPhrase = dowText.replace(' to ', ' through ');
  if (c.domRestricted && c.dowRestricted) {
    return `on ${domText}, or on ${dowPhrase} (whichever comes first)`;
  }
  if (c.domRestricted) {
    return `on ${domText}`;
  }
  if (c.dowRestricted) {
    return `on ${dowPhrase}`;
  }
  return 'every day';
}

function monthText(c: ParsedCron): string {
  if (c.month.wildcard && c.month.step === 1) { return ''; }
  return `in ${humanField(MONTH_SPEC, c.month.raw, c.month.values, c.month.wildcard, c.month.step)}`;
}

function capitalize(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}

/** Full sentence: "At 03:00, on Monday to Friday." */
export function describeCron(c: ParsedCron): string {
  const parts = [capitalize(timeText(c)), dayText(c)];
  const month = monthText(c);
  if (month) { parts.push(month); }
  return `${parts.join(', ')}.`;
}

/** Compact label: "03:00 · Mon to Fri" */
export function shortDescription(c: ParsedCron): string {
  const min = c.minute;
  const hr = c.hour;
  let time: string;
  if (c.hasSeconds && isWild(c.second.raw) && isWild(min.raw) && isWild(hr.raw)) {
    time = 'every second';
  } else if (isWild(min.raw) && isWild(hr.raw)) {
    time = 'every minute';
  } else if (stepOf(min.raw) > 1 && isWild(hr.raw)) {
    time = `every ${stepOf(min.raw)} min`;
  } else if (isWild(hr.raw)) {
    time = `hourly at :${pad(min.values[0] ?? 0)}`;
  } else if (hr.values.length === 1 && min.values.length === 1) {
    time = clock(hr.values[0], min.values[0], c.second.values[0] ?? 0, c.hasSeconds);
  } else {
    time = `at :${min.raw}`;
  }

  let day = 'daily';
  if (c.domRestricted && c.dowRestricted) {
    day = `day ${c.dayOfMonth.raw} or ${c.dayOfWeek.raw}`;
  } else if (c.domRestricted) {
    day = `day ${c.dayOfMonth.raw}`;
  } else if (c.dowRestricted) {
    day = c.dayOfWeek.values.map(dayName).join(', ');
  }
  const month = monthText(c);
  return month ? `${time} · ${day} · ${month}` : `${time} · ${day}`;
}

/** Field-by-field table used by the panel and hover. */
export function fieldRows(c: ParsedCron): { label: string; raw: string; human: string }[] {
  const rows = [c.minute, c.hour, c.dayOfMonth, c.month, c.dayOfWeek];
  const all = c.hasSeconds ? [c.second, ...rows] : rows;
  return all.map(f => ({ label: f.label, raw: f.raw, human: f.human }));
}

export function monthLabel(m: number): string {
  return monthName(m);
}
