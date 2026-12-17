/**
 * AK Cron Studio - cron expression engine.
 * Written for this extension; no third-party cron library.
 *
 * Supports: 5 fields (minute hour day-of-month month day-of-week),
 * 6 fields (seconds first), the standard @macros, names (JAN..DEC, SUN..SAT),
 * lists, ranges, steps, and 7 as an alias for Sunday.
 * Quartz-only tokens (L, W, #) are rejected with a clear message instead of
 * being silently misread.
 */

export type FieldKind = 'second' | 'minute' | 'hour' | 'dom' | 'month' | 'dow';

export interface FieldSpec {
  kind: FieldKind;
  label: string;
  unit: string;
  min: number;
  max: number;
  names?: Record<string, number>;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
};

const DAY_NAMES: Record<string, number> = {
  sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6
};

export const SECOND_SPEC: FieldSpec = { kind: 'second', label: 'second', unit: 'second', min: 0, max: 59 };
export const MINUTE_SPEC: FieldSpec = { kind: 'minute', label: 'minute', unit: 'minute', min: 0, max: 59 };
export const HOUR_SPEC: FieldSpec = { kind: 'hour', label: 'hour', unit: 'hour', min: 0, max: 23 };
export const DOM_SPEC: FieldSpec = { kind: 'dom', label: 'day of month', unit: 'day of month', min: 1, max: 31 };
export const MONTH_SPEC: FieldSpec = { kind: 'month', label: 'month', unit: 'month', min: 1, max: 12, names: MONTH_NAMES };
export const DOW_SPEC: FieldSpec = { kind: 'dow', label: 'day of week', unit: 'day of week', min: 0, max: 7, names: DAY_NAMES };

export interface ParsedField {
  kind: FieldKind;
  label: string;
  raw: string;
  values: number[];
  wildcard: boolean;
  step: number;
  human: string;
}

export interface ParsedCron {
  expression: string;
  normalized: string;
  macro?: string;
  hasSeconds: boolean;
  second: ParsedField;
  minute: ParsedField;
  hour: ParsedField;
  dayOfMonth: ParsedField;
  month: ParsedField;
  dayOfWeek: ParsedField;
  domRestricted: boolean;
  dowRestricted: boolean;
}

export interface CronError {
  message: string;
  field?: string;
  token?: string;
  index: number;
}

export type ParseResult = { ok: true; cron: ParsedCron } | { ok: false; error: CronError };

export const MACROS: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *'
};

export const PRESETS: { label: string; expression: string }[] = [
  { label: 'Every minute', expression: '* * * * *' },
  { label: 'Every 5 minutes', expression: '*/5 * * * *' },
  { label: 'Every 15 minutes', expression: '*/15 * * * *' },
  { label: 'Hourly, on the hour', expression: '0 * * * *' },
  { label: 'Daily at 03:00', expression: '0 3 * * *' },
  { label: 'Weekdays at 09:00', expression: '0 9 * * 1-5' },
  { label: 'Weekly, Sunday 00:00', expression: '0 0 * * 0' },
  { label: 'Monthly, 1st at 00:00', expression: '0 0 1 * *' },
  { label: 'Yearly, 1 January', expression: '0 0 1 1 *' }
];

const MONTH_LABELS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const DAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function monthName(m: number): string {
  return MONTH_LABELS[m - 1] ?? String(m);
}

export function dayName(d: number): string {
  return DAY_LABELS[((d % 7) + 7) % 7];
}

function fail(message: string, index: number, field?: string, token?: string): CronError {
  return { message, index, field, token };
}

function allValues(spec: FieldSpec): number[] {
  const out: number[] = [];
  for (let v = spec.min; v <= spec.max; v++) { out.push(v); }
  return out;
}

function parseAtom(spec: FieldSpec, atom: string, index: number, fieldLabel: string): number | CronError {
  const lower = atom.toLowerCase();
  if (spec.names && Object.prototype.hasOwnProperty.call(spec.names, lower)) {
    return spec.names[lower];
  }
  if (!/^\d+$/.test(atom)) {
    return fail(`"${atom}" is not a number or a known name in the ${fieldLabel} field`, index, fieldLabel, atom);
  }
  const value = parseInt(atom, 10);
  if (value < spec.min || value > spec.max) {
    const range = spec.kind === 'dow'
      ? '0-7 (0 or 7 is Sunday)'
      : `${spec.min}-${spec.max}`;
    return fail(`${value} is out of range in the ${fieldLabel} field, which accepts ${range}`, index, fieldLabel, atom);
  }
  return value;
}

interface FieldOutcome {
  values: number[];
  wildcard: boolean;
  step: number;
}

function parseField(spec: FieldSpec, raw: string, index: number): FieldOutcome | CronError {
  const fieldLabel = spec.label;
  if (raw.length === 0) {
    return fail(`The ${fieldLabel} field is empty`, index, fieldLabel, raw);
  }
  if (/[lLwW#]/.test(raw)) {
    return fail(
      `"${raw}" uses L, W or # (Quartz-style). This extension reads standard cron only, so it will not guess what that means.`,
      index, fieldLabel, raw);
  }
  if (raw === '?') {
    if (spec.kind === 'dom' || spec.kind === 'dow') {
      return { values: allValues(spec), wildcard: true, step: 1 };
    }
    return fail(`"?" is only allowed in the day-of-month or day-of-week field`, index, fieldLabel, raw);
  }

  const parts = raw.split(',');
  const values = new Set<number>();
  let wildcard = false;
  let fieldStep = 1;
  let offset = 0;

  for (const part of parts) {
    const partIndex = index + offset;
    offset += part.length + 1;
    if (part.length === 0) {
      return fail(`The ${fieldLabel} field has an empty list item (check for a stray comma)`, partIndex, fieldLabel, raw);
    }

    let base = part;
    let step = 1;
    const slash = part.indexOf('/');
    if (slash >= 0) {
      base = part.slice(0, slash);
      const stepText = part.slice(slash + 1);
      if (!/^\d+$/.test(stepText)) {
        return fail(`"${part}" needs a whole number after "/" in the ${fieldLabel} field`, partIndex, fieldLabel, part);
      }
      step = parseInt(stepText, 10);
      if (step < 1) {
        return fail(`"${part}" has a step of 0, so it would never run`, partIndex, fieldLabel, part);
      }
      if (step > spec.max - spec.min + 1) {
        return fail(`"${part}" has a step larger than the ${fieldLabel} range`, partIndex, fieldLabel, part);
      }
      if (base.length === 0) {
        return fail(`"${part}" is missing the value before "/" in the ${fieldLabel} field`, partIndex, fieldLabel, part);
      }
    }

    if (base === '*' || base === '?') {
      if (base === '?' && spec.kind !== 'dom' && spec.kind !== 'dow') {
        return fail(`"?" is only allowed in the day-of-month or day-of-week field`, partIndex, fieldLabel, part);
      }
      wildcard = true;
      fieldStep = step;
      for (let v = spec.min; v <= spec.max; v += step) { values.add(v); }
      continue;
    }

    const dash = base.indexOf('-');
    if (dash > 0) {
      const fromAtom = base.slice(0, dash);
      const toAtom = base.slice(dash + 1);
      const from = parseAtom(spec, fromAtom, partIndex, fieldLabel);
      if (typeof from !== 'number') { return from; }
      const to = parseAtom(spec, toAtom, partIndex + dash + 1, fieldLabel);
      if (typeof to !== 'number') { return to; }
      if (from > to) {
        return fail(`"${part}" runs backwards in the ${fieldLabel} field (${from} to ${to})`, partIndex, fieldLabel, part);
      }
      for (let v = from; v <= to; v += step) { values.add(v); }
      continue;
    }

    const single = parseAtom(spec, base, partIndex, fieldLabel);
    if (typeof single !== 'number') { return single; }
    if (slash >= 0) {
      // "5/10" means every 10 starting at 5, up to the end of the field.
      for (let v = single; v <= spec.max; v += step) { values.add(v); }
    } else {
      values.add(single);
    }
  }

  let list = Array.from(values).sort((a, b) => a - b);
  if (spec.kind === 'dow') {
    list = Array.from(new Set(list.map(v => (v === 7 ? 0 : v)))).sort((a, b) => a - b);
  }
  return { values: list, wildcard: parts.length === 1 && wildcard, step: fieldStep };
}

function joinList(items: string[]): string {
  if (items.length === 0) { return ''; }
  if (items.length === 1) { return items[0]; }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function compactRanges(values: number[], format: (v: number) => string): string {
  const groups: number[][] = [];
  for (const v of values) {
    const last = groups[groups.length - 1];
    if (last && v === last[last.length - 1] + 1) { last.push(v); } else { groups.push([v]); }
  }
  return joinList(groups.map(g => (g.length >= 3
    ? `${format(g[0])} to ${format(g[g.length - 1])}`
    : g.map(format).join(', '))));
}

export function humanField(spec: FieldSpec, raw: string, values: number[], wildcard: boolean, step: number): string {
  const unit = spec.unit;
  const fmt = (v: number): string => {
    if (spec.kind === 'month') { return monthName(v); }
    if (spec.kind === 'dow') { return dayName(v); }
    if (spec.kind === 'hour') { return pad(v) + ':00'; }
    return String(v);
  };
  if (wildcard && step > 1) {
    return `every ${step} ${unit}s`;
  }
  if (wildcard) {
    return `every ${unit}`;
  }
  if (raw === '?') {
    return `any ${unit}`;
  }
  const slash = raw.indexOf('/');
  const base = slash >= 0 ? raw.slice(0, slash) : raw;
  const stepText = slash >= 0 ? raw.slice(slash + 1) : '';
  if (stepText) {
    if (base.includes('-')) {
      const [a, b] = base.split('-');
      const from = spec.names ? (spec.names[a.toLowerCase()] ?? parseInt(a, 10)) : parseInt(a, 10);
      const to = spec.names ? (spec.names[b.toLowerCase()] ?? parseInt(b, 10)) : parseInt(b, 10);
      return `every ${stepText} ${unit}s from ${fmt(from)} to ${fmt(to)}`;
    }
    if (base === '*' || base === '?') {
      return `every ${stepText} ${unit}s`;
    }
    const from = spec.names ? (spec.names[base.toLowerCase()] ?? parseInt(base, 10)) : parseInt(base, 10);
    return `every ${stepText} ${unit}s from ${fmt(from)} onwards`;
  }
  if (values.length === spec.max - spec.min + 1) {
    return `every ${unit}`;
  }
  if (base.includes('-') && !base.includes(',')) {
    const [a, b] = base.split('-');
    const from = spec.names ? (spec.names[a.toLowerCase()] ?? parseInt(a, 10)) : parseInt(a, 10);
    const to = spec.names ? (spec.names[b.toLowerCase()] ?? parseInt(b, 10)) : parseInt(b, 10);
    return `${fmt(from)} to ${fmt(to)}`;
  }
  if (values.length === 1) {
    return fmt(values[0]);
  }
  return compactRanges(values, fmt);
}

export function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function parseCron(input: string): ParseResult {
  const trimmed = (input ?? '').trim();
  if (trimmed.length === 0) {
    return { ok: false, error: fail('Type a cron expression, for example 0 3 * * 1-5', 0) };
  }

  let expression = trimmed;
  let macro: string | undefined;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('@')) {
    const target = MACROS[lower];
    if (!target) {
      return {
        ok: false,
        error: fail(`"${trimmed}" is not a known macro. Known macros: ${Object.keys(MACROS).join(', ')}`, 0)
      };
    }
    macro = lower;
    expression = target;
  }

  const tokens: { text: string; index: number }[] = [];
  const re = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(expression)) !== null) {
    tokens.push({ text: match[0], index: match.index });
  }
  if (tokens.length !== 5 && tokens.length !== 6) {
    return {
      ok: false,
      error: fail(
        `A cron expression needs 5 fields (minute hour day-of-month month day-of-week) or 6 with seconds first. This one has ${tokens.length}.`,
        0)
    };
  }

  const hasSeconds = tokens.length === 6;
  const specs: FieldSpec[] = hasSeconds
    ? [SECOND_SPEC, MINUTE_SPEC, HOUR_SPEC, DOM_SPEC, MONTH_SPEC, DOW_SPEC]
    : [MINUTE_SPEC, HOUR_SPEC, DOM_SPEC, MONTH_SPEC, DOW_SPEC];

  const parsed: ParsedField[] = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const token = tokens[i];
    const outcome = parseField(spec, token.text, token.index);
    if (!isOutcome(outcome)) {
      return { ok: false, error: outcome };
    }
    parsed.push({
      kind: spec.kind,
      label: spec.label,
      raw: token.text,
      values: outcome.values,
      wildcard: outcome.wildcard,
      step: outcome.step,
      human: humanField(spec, token.text, outcome.values, outcome.wildcard, outcome.step)
    });
  }

  const empty: ParsedField = {
    kind: 'second', label: 'second', raw: '0', values: [0], wildcard: false, step: 1, human: '0'
  };
  const byKind = new Map<FieldKind, ParsedField>(parsed.map(f => [f.kind, f]));
  const second = byKind.get('second') ?? empty;
  const minute = byKind.get('minute')!;
  const hour = byKind.get('hour')!;
  const dayOfMonth = byKind.get('dom')!;
  const month = byKind.get('month')!;
  const dayOfWeek = byKind.get('dow')!;

  return {
    ok: true,
    cron: {
      expression: trimmed,
      normalized: tokens.map(t => t.text).join(' '),
      macro,
      hasSeconds,
      second,
      minute,
      hour,
      dayOfMonth,
      month,
      dayOfWeek,
      domRestricted: !(dayOfMonth.wildcard && dayOfMonth.step === 1),
      dowRestricted: !(dayOfWeek.wildcard && dayOfWeek.step === 1)
    }
  };
}

function isOutcome(value: FieldOutcome | CronError): value is FieldOutcome {
  return Array.isArray((value as FieldOutcome).values);
}

export function validateCron(input: string): CronError | undefined {
  const result = parseCron(input);
  return result.ok ? undefined : result.error;
}
