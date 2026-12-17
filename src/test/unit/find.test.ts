import test from 'node:test';
import assert from 'node:assert/strict';
import { findExpressions, findExpressionsInLine, looksLikeCron, hasScheduleContext, expressionAt } from '../../cron/find';

test('finds a quoted expression in YAML and keeps its position', () => {
  const line = '    - cron: "0 3 * * 1-5"';
  const found = findExpressionsInLine(line, 4);
  assert.equal(found.length, 1);
  assert.equal(found[0].text, '0 3 * * 1-5');
  assert.equal(found[0].line, 4);
  assert.equal(line.slice(found[0].startChar, found[0].endChar), '0 3 * * 1-5');
  assert.equal(found[0].ok, true);
});

test('finds a six field expression without splitting it', () => {
  const found = findExpressionsInLine('schedule: 0 0 12 * * MON', 0);
  assert.equal(found.length, 1);
  assert.equal(found[0].text, '0 0 12 * * MON');
  assert.equal(found[0].cron?.hasSeconds, true);
});

test('flags an invalid expression that is shaped like cron', () => {
  const found = findExpressionsInLine('cron: "0 25 * * *"', 0);
  assert.equal(found.length, 1);
  assert.equal(found[0].ok, false);
  assert.match(found[0].error?.message ?? '', /out of range/);
});

test('ignores plain numbers and prose', () => {
  assert.equal(looksLikeCron('1 2 3 4 5'), false);
  assert.equal(looksLikeCron('the meeting is at ten tomorrow'), false);
  assert.equal(findExpressionsInLine('values: 1 2 3 4 5', 0).length, 0);
  assert.equal(findExpressionsInLine('Lorem ipsum dolor sit amet', 0).length, 0);
});

test('finds macros in a crontab', () => {
  const text = '@daily /usr/local/bin/backup.sh\n0 0 1 * * /usr/local/bin/report.sh';
  const found = findExpressions(text);
  assert.equal(found.length, 2);
  assert.equal(found[0].text, '@daily');
  assert.equal(found[0].cron?.macro, '@daily');
  assert.equal(found[1].text, '0 0 1 * *');
});

test('knows when a line is about scheduling', () => {
  assert.equal(hasScheduleContext(['schedule:', '  cron: "0 3 * * *"'], 1), true);
  assert.equal(hasScheduleContext(['name: build', 'run: npm test'], 1), false);
});

test('picks the expression under the cursor', () => {
  const text = 'cron: "*/15 * * * *"';
  const at = expressionAt(text, 0, 10);
  assert.equal(at?.text, '*/15 * * * *');
  assert.equal(expressionAt(text, 0, 0), undefined);
});
