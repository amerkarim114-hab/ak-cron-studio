import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCron, humanField, MINUTE_SPEC, dayName, monthName } from '../../cron/parser';

function ok(expression: string) {
  const result = parseCron(expression);
  assert.equal(result.ok, true, `expected ${expression} to parse: ${result.ok ? '' : result.error.message}`);
  if (!result.ok) { throw new Error('unreachable'); }
  return result.cron;
}

function bad(expression: string, contains: string) {
  const result = parseCron(expression);
  assert.equal(result.ok, false, `expected ${expression} to be rejected`);
  if (result.ok) { throw new Error('unreachable'); }
  assert.ok(
    result.error.message.toLowerCase().includes(contains.toLowerCase()),
    `error for ${expression} was "${result.error.message}", expected it to mention "${contains}"`
  );
  return result.error;
}

test('reads a plain five field expression', () => {
  const cron = ok('* * * * *');
  assert.deepEqual(cron.minute.values, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48,
    49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59]);
  assert.equal(cron.hasSeconds, false);
  assert.equal(cron.domRestricted, false);
  assert.equal(cron.dowRestricted, false);
});

test('reads steps, ranges, lists and names', () => {
  assert.deepEqual(ok('*/15 * * * *').minute.values, [0, 15, 30, 45]);
  assert.deepEqual(ok('0 9 * * 1-5').dayOfWeek.values, [1, 2, 3, 4, 5]);
  assert.deepEqual(ok('0 0 * * 0,3,6').dayOfWeek.values, [0, 3, 6]);
  assert.deepEqual(ok('0 0 * * MON').dayOfWeek.values, [1]);
  assert.deepEqual(ok('0 0 1 JAN *').month.values, [1]);
  assert.deepEqual(ok('0 0 1 jan-mar *').month.values, [1, 2, 3]);
  assert.deepEqual(ok('10-40/10 * * * *').minute.values, [10, 20, 30, 40]);
  assert.deepEqual(ok('5/20 * * * *').minute.values, [5, 25, 45]);
});

test('Sunday can be written 0 or 7', () => {
  assert.deepEqual(ok('0 0 * * 7').dayOfWeek.values, [0]);
  assert.deepEqual(ok('0 0 * * 0').dayOfWeek.values, [0]);
  assert.deepEqual(ok('0 0 * * SUN').dayOfWeek.values, [0]);
});

test('reads six fields with seconds first', () => {
  const cron = ok('0 30 9 * * *');
  assert.equal(cron.hasSeconds, true);
  assert.deepEqual(cron.second.values, [0]);
  assert.deepEqual(cron.minute.values, [30]);
  assert.deepEqual(cron.hour.values, [9]);
});

test('expands the standard macros', () => {
  const daily = ok('@daily');
  assert.equal(daily.macro, '@daily');
  assert.equal(daily.normalized, '0 0 * * *');
  assert.deepEqual(ok('@hourly').minute.values, [0]);
  assert.deepEqual(ok('@yearly').month.values, [1]);
});

test('treats ? as any day, the way Quartz files do', () => {
  const cron = ok('0 0 12 ? * MON');
  assert.equal(cron.dayOfMonth.values.length, 31);
  assert.deepEqual(cron.dayOfWeek.values, [1]);
});

test('rejects out of range values with the field name', () => {
  const error = bad('0 25 * * *', 'out of range');
  assert.equal(error.field, 'hour');
  bad('60 * * * *', 'out of range');
  bad('0 0 0 * *', 'out of range');
  bad('0 0 * 13 *', 'out of range');
  bad('0 0 * * 8', 'out of range');
});

test('rejects the wrong number of fields', () => {
  bad('* * * *', '5 fields');
  bad('* * * * * * *', '5 fields');
});

test('rejects steps and ranges that cannot work', () => {
  bad('*/0 * * * *', 'never run');
  bad('5-2 * * * *', 'backwards');
  bad('*/abc * * * *', 'whole number');
});

test('rejects Quartz tokens instead of guessing', () => {
  bad('0 0 L * *', 'Quartz');
  bad('0 0 * * 5#2', 'Quartz');
});

test('rejects empty and unknown input', () => {
  bad('', 'Type a cron expression');
  bad('@fortnightly', 'not a known macro');
});

test('humanField explains each shape', () => {
  assert.equal(humanField(MINUTE_SPEC, '*', [0, 1], true, 1), 'every minute');
  assert.equal(humanField(MINUTE_SPEC, '*/5', [0, 5, 10], true, 5), 'every 5 minutes');
  assert.equal(humanField(MINUTE_SPEC, '30', [30], false, 1), '30');
  assert.equal(humanField(MINUTE_SPEC, '10-40/10', [10, 20, 30, 40], false, 10), 'every 10 minutes from 10 to 40');
});

test('day and month names are readable', () => {
  assert.equal(dayName(0), 'Sunday');
  assert.equal(dayName(6), 'Saturday');
  assert.equal(dayName(7), 'Sunday');
  assert.equal(monthName(1), 'January');
  assert.equal(monthName(12), 'December');
});
