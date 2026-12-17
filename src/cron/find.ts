/**
 * Finds cron expressions inside ordinary files (YAML, JSON, TOML, env files,
 * shell scripts, crontab, plain text) and reports their exact position, so the
 * editor can explain or check them in place.
 */
import { CronError, ParsedCron, parseCron } from './parser';

export interface FoundExpression {
  text: string;
  /** 0-based line. */
  line: number;
  startChar: number;
  endChar: number;
  ok: boolean;
  error?: CronError;
  cron?: ParsedCron;
}

// A token that can be a cron field. "/" is allowed only as a step marker
// (star/15, 5/20), never as the start of a path, so a crontab command line
// such as "0 0 1 * * /usr/local/bin/report.sh" stops at the expression.
const TOKEN = '(?:[0-9A-Za-z*?,\\-]|\\/(?=\\d))+';
const NAMES = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|sun|mon|tue|wed|thu|fri|sat)$/i;
const MACRO_RE = /@(yearly|annually|monthly|weekly|daily|midnight|hourly)\b/g;

function tokenize(run: string): { text: string; offset: number }[] {
  const out: { text: string; offset: number }[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(run)) !== null) {
    out.push({ text: m[0], offset: m.index });
  }
  return out;
}

/** A run of tokens is worth reading as cron only if it is not just plain numbers. */
export function looksLikeCron(text: string): boolean {
  const tokens = tokenize(text.trim());
  if (tokens.length !== 5 && tokens.length !== 6) { return false; }
  const hasStructure = tokens.some(t =>
    t.text.includes('*') || t.text.includes('/') || t.text.includes(',') || t.text.includes('-'));
  const hasName = tokens.some(t => NAMES.test(t.text));
  return hasStructure || hasName;
}

interface Candidate {
  text: string;
  start: number;
  end: number;
  count: number;
  parsed: ReturnType<typeof parseCron>;
}

export function findExpressionsInLine(line: string, lineNumber: number): FoundExpression[] {
  const found: FoundExpression[] = [];

  let macro: RegExpExecArray | null;
  MACRO_RE.lastIndex = 0;
  while ((macro = MACRO_RE.exec(line)) !== null) {
    const parsed = parseCron(macro[0]);
    if (!parsed.ok) { continue; }
    found.push({
      text: macro[0],
      line: lineNumber,
      startChar: macro.index,
      endChar: macro.index + macro[0].length,
      ok: true,
      cron: parsed.cron
    });
  }

  const runs = new RegExp(`${TOKEN}(?:[ \\t]+${TOKEN})+`, 'g');
  let m: RegExpExecArray | null;
  while ((m = runs.exec(line)) !== null) {
    const tokens = tokenize(m[0]);
    if (tokens.length < 5) { continue; }

    const candidates: Candidate[] = [];
    for (const count of [6, 5]) {
      for (let i = 0; i + count <= tokens.length; i++) {
        const slice = tokens.slice(i, i + count);
        const text = slice.map(t => t.text).join(' ');
        const start = m.index + slice[0].offset;
        if (!looksLikeCron(text)) { continue; }
        candidates.push({ text, start, end: start + text.length, count, parsed: parseCron(text) });
      }
    }
    if (candidates.length === 0) { continue; }

    // A readable expression always wins over a broken one that merely overlaps it.
    const usable = candidates.filter(c => c.parsed.ok);
    const chosen: Candidate[] = [];
    const pool = (usable.length > 0 ? usable : candidates)
      .sort((a, b) => (b.count - a.count) || (a.start - b.start));
    for (const candidate of pool) {
      if (chosen.some(c => candidate.start < c.end && candidate.end > c.start)) { continue; }
      if (!candidate.parsed.ok) {
        const shaped = candidate.text.includes('*') || candidate.text.includes('/');
        if (!shaped) { continue; }
      }
      chosen.push(candidate);
    }

    for (const candidate of chosen.sort((a, b) => a.start - b.start)) {
      if (candidate.parsed.ok) {
        found.push({
          text: candidate.text, line: lineNumber,
          startChar: candidate.start, endChar: candidate.end,
          ok: true, cron: candidate.parsed.cron
        });
      } else {
        const error = candidate.parsed.error;
        found.push({
          text: candidate.text, line: lineNumber,
          startChar: candidate.start, endChar: candidate.end,
          ok: false,
          error: { ...error, index: error.index + candidate.start }
        });
      }
    }
  }
  return found;
}

export function findExpressions(text: string): FoundExpression[] {
  const out: FoundExpression[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    out.push(...findExpressionsInLine(lines[i], i));
  }
  return out;
}

export function expressionAt(text: string, line: number, character: number): FoundExpression | undefined {
  const lines = text.split(/\r?\n/);
  const lineText = lines[line];
  if (lineText === undefined) { return undefined; }
  const candidates = findExpressionsInLine(lineText, line);
  const hit = candidates.find(c => character >= c.startChar && character <= c.endChar);
  if (hit) { return hit; }
  // Cursor just after the expression, or on a space inside it.
  return candidates.find(c => character >= c.startChar - 1 && character <= c.endChar + 1);
}

const CONTEXT = /(cron|crontab|schedul|trigger|timer|periodic|every\s+(minute|hour|day)|when\s*:|on\s*:)/i;

/** True when the line, or the two above it, hints that a schedule lives here. */
export function hasScheduleContext(lines: string[], lineNumber: number): boolean {
  for (let i = Math.max(0, lineNumber - 2); i <= lineNumber; i++) {
    if (lines[i] && CONTEXT.test(lines[i])) { return true; }
  }
  return false;
}

export function isCronLikeFile(fileName: string): boolean {
  const base = fileName.toLowerCase().split(/[\\/]/).pop() ?? '';
  return /(cron|crontab|schedule|scheduler)/.test(base);
}
