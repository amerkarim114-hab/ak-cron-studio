import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCron } from '../../cron/parser';
import { describeCron, shortDescription } from '../../cron/describe';

function sentence(expression: string): string {
  const parsed = parseCron(expression);
  if (!parsed.ok) { throw new Error(parsed.error.message); }
  return describeCron(parsed.cron);
}

function short(expression: string): string {
  const parsed = parseCron(expression);
  if (!parsed.ok) { throw new Error(parsed.error.message); }
  return shortDescription(parsed.cron);
}

test('describes simple schedules in plain English', () => {
  assert.equal(sentence('* * * * *'), 'Every minute, every day.');
  assert.equal(sentence('*/15 * * * *'), 'Every 15 minutes, every day.');
  assert.equal(sentence('0 3 * * *'), 'At 03:00, every day.');
  assert.equal(sentence('30 9 * * MON'), 'At 09:30, on Monday.');
  assert.equal(sentence('0 9 * * 1-5'), 'At 09:00, on Monday through Friday.');
  assert.equal(sentence('0 0 1 * *'), 'At 00:00, on day 1 of the month.');
  assert.equal(sentence('0 0 1 1 *'), 'At 00:00, on day 1 of the month, in January.');
  assert.equal(sentence('0 * * * *'), 'At minute 0 of every hour, every day.');
  assert.equal(sentence('0 30 9 * * *'), 'At 09:30:00, every day.');
});

test('says when day-of-month and day-of-week are both set', () => {
  assert.match(sentence('0 0 1 * 1'), /whichever comes first/);
});

test('short labels fit a tree row', () => {
  assert.equal(short('*/15 * * * *'), 'every 15 min · daily');
  assert.equal(short('0 3 * * *'), '03:00 · daily');
  assert.equal(short('0 9 * * 1-5'), '09:00 · Monday, Tuesday, Wednesday, Thursday, Friday');
  assert.equal(short('0 0 1 * *'), '00:00 · day 1');
});
