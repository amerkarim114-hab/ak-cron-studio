import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCron } from '../../cron/parser';
import { nextRuns, formatRun, relativeFrom } from '../../cron/next';

function cronOf(expression: string) {
  const parsed = parseCron(expression);
  if (!parsed.ok) { throw new Error(parsed.error.message); }
  return parsed.cron;
}

function iso(date: Date): string {
  return date.toISOString();
}

test('finds the next quarter hours in UTC', () => {
  const from = new Date('2026-12-17T13:48:00.000Z');
  const { runs } = nextRuns(cronOf('*/15 * * * *'), from, 3, { zone: 'utc' });
  assert.deepEqual(runs.map(iso), [
    '2026-12-17T14:00:00.000Z',
    '2026-12-17T14:15:00.000Z',
    '2026-12-17T14:30:00.000Z'
  ]);
});

test('rolls over to the next day for a daily job', () => {
  const from = new Date('2026-12-17T13:48:00.000Z');
  const { runs } = nextRuns(cronOf('0 3 * * *'), from, 2, { zone: 'utc' });
  assert.deepEqual(runs.map(iso), ['2026-12-18T03:00:00.000Z', '2026-12-19T03:00:00.000Z']);
});

test('skips the weekend for a weekday job', () => {
  const from = new Date('2026-12-18T12:00:00.000Z'); // a Friday
  assert.equal(from.getUTCDay(), 5);
  const { runs } = nextRuns(cronOf('0 9 * * 1-5'), from, 1, { zone: 'utc' });
  assert.equal(runs.length, 1);
  assert.equal(runs[0].getUTCDay(), 1);
  assert.equal(runs[0].getUTCHours(), 9);
  assert.ok(runs[0].getTime() - from.getTime() <= 3 * 86400000);
});

test('finds a leap day and never reports a day that does not exist', () => {
  const from = new Date('2026-12-17T00:00:00.000Z');
  const { runs } = nextRuns(cronOf('0 0 29 2 *'), from, 1, { zone: 'utc' });
  assert.equal(runs.length, 1);
  assert.equal(runs[0].getUTCMonth(), 1);
  assert.equal(runs[0].getUTCDate(), 29);
  assert.equal(runs[0].getUTCFullYear(), 2028);
});

test('reports a schedule that never fires instead of inventing runs', () => {
  const from = new Date('2026-12-17T00:00:00.000Z');
  const result = nextRuns(cronOf('0 0 30 2 *'), from, 3, { zone: 'utc' });
  assert.equal(result.runs.length, 0);
  assert.equal(result.exhausted, true);
});

test('every run it returns really matches the expression', () => {
  const cases = ['*/7 4-6 * * *', '5 1,13 * * 1,3,5', '0 0 15 * *', '0 30 9 * * *'];
  const from = new Date('2026-12-17T00:00:00.000Z');
  for (const expression of cases) {
    const cron = cronOf(expression);
    const { runs } = nextRuns(cron, from, 12, { zone: 'utc' });
    assert.ok(runs.length > 0, `${expression} produced no runs`);
    let previous = from.getTime();
    for (const run of runs) {
      assert.ok(run.getTime() > previous, `${expression} runs are not increasing`);
      previous = run.getTime();
      assert.ok(cron.minute.values.includes(run.getUTCMinutes()), `${expression}: minute ${run.getUTCMinutes()}`);
      assert.ok(cron.hour.values.includes(run.getUTCHours()), `${expression}: hour ${run.getUTCHours()}`);
      if (cron.hasSeconds) {
        assert.ok(cron.second.values.includes(run.getUTCSeconds()));
      }
      if (cron.month.values.length < 12) {
        assert.ok(cron.month.values.includes(run.getUTCMonth() + 1), `${expression}: month`);
      }
      if (cron.dowRestricted) {
        assert.ok(cron.dayOfWeek.values.includes(run.getUTCDay()), `${expression}: weekday`);
      }
      if (cron.domRestricted && !cron.dowRestricted) {
        assert.ok(cron.dayOfMonth.values.includes(run.getUTCDate()), `${expression}: day of month`);
      }
    }
  }
});

test('formats runs and relative times for people', () => {
  const date = new Date('2026-12-18T03:00:00.000Z');
  assert.equal(formatRun(date, 'utc'), 'Fri 18 Dec 2026 03:00:00 UTC');
  assert.equal(relativeFrom(new Date(Date.now() + 4 * 60000), new Date()), 'in 4 minutes');
  assert.equal(relativeFrom(new Date(Date.now() + 3600000), new Date()), 'in 1 hour');
  assert.equal(relativeFrom(new Date(Date.now() + 3 * 86400000), new Date()), 'in 3 days');
});
