import * as assert from 'assert';
import * as vscode from 'vscode';

const delay = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

async function openDocument(content: string, language: string): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument({ content, language });
  await vscode.window.showTextDocument(document);
  return document;
}

interface Suite { name: string; fn: () => Promise<void>; }

const tests: Suite[] = [
  {
    name: 'the extension activates and registers every command',
    fn: async () => {
      const extension = vscode.extensions.getExtension('amerkarim.ak-cron-studio');
      assert.ok(extension, 'extension not found in the test host');
      await extension.activate();
      assert.equal(extension.isActive, true);
      const commands = await vscode.commands.getCommands(true);
      for (const id of ['akCron.explain', 'akCron.explainAtCursor', 'akCron.explainExpression',
        'akCron.scanWorkspace', 'akCron.refreshSchedules', 'akCron.copyShortDescription']) {
        assert.ok(commands.includes(id), `missing command ${id}`);
      }
    }
  },
  {
    name: 'hovering a cron expression explains it and shows the next run',
    fn: async () => {
      const document = await openDocument('name: nightly\nschedule:\n  cron: "0 3 * * 1-5"\n', 'yaml');
      const line = 2;
      const character = document.lineAt(line).text.indexOf('0 3') + 1;
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider', document.uri, new vscode.Position(line, character));
      assert.ok(hovers && hovers.length > 0, 'no hover returned');
      const text = hovers.map(h => h.contents.map(c => (typeof c === 'string' ? c : c.value)).join('\n')).join('\n');
      assert.ok(text.includes('AK Cron Studio'), `hover did not identify the extension: ${text.slice(0, 120)}`);
      assert.ok(text.includes('At 03:00'), `hover did not describe the schedule: ${text.slice(0, 200)}`);
      assert.ok(/Next:/.test(text), 'hover did not list the next runs');
    }
  },
  {
    name: 'hovering an invalid expression says what is wrong',
    fn: async () => {
      const document = await openDocument('schedule:\n  cron: "0 25 * * *"\n', 'yaml');
      const character = document.lineAt(1).text.indexOf('0 25') + 1;
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider', document.uri, new vscode.Position(1, character));
      const text = (hovers ?? []).map(h => h.contents.map(c => (typeof c === 'string' ? c : c.value)).join('\n')).join('\n');
      assert.ok(text.includes('not a valid cron expression'), `unexpected hover: ${text.slice(0, 200)}`);
      assert.ok(text.includes('out of range'), `hover did not explain the range problem: ${text.slice(0, 200)}`);
    }
  },
  {
    name: 'diagnostics flag a broken schedule and leave a good one alone',
    fn: async () => {
      const bad = await openDocument('schedule:\n  cron: "0 25 * * *"\n', 'yaml');
      const good = await openDocument('schedule:\n  cron: "0 3 * * 1-5"\n', 'yaml');
      await delay(900);
      const badDiagnostics = vscode.languages.getDiagnostics(bad.uri)
        .filter(d => d.source === 'AK Cron Studio');
      assert.equal(badDiagnostics.length, 1, `expected one diagnostic, got ${badDiagnostics.length}`);
      assert.match(badDiagnostics[0].message, /out of range/);
      assert.equal(badDiagnostics[0].severity, vscode.DiagnosticSeverity.Warning);
      const goodDiagnostics = vscode.languages.getDiagnostics(good.uri)
        .filter(d => d.source === 'AK Cron Studio');
      assert.equal(goodDiagnostics.length, 0, 'a valid expression must not be flagged');
    }
  },
  {
    name: 'the workspace scan finds the fixture schedules',
    fn: async () => {
      const result = await vscode.commands.executeCommand<{ files: number; expressions: number }>('akCron.scanWorkspace');
      assert.ok(result, 'scan returned nothing');
      assert.ok(result.expressions >= 5, `expected at least 5 expressions, got ${result.expressions}`);
      assert.ok(result.files >= 2, `expected at least 2 files, got ${result.files}`);
    }
  },
  {
    name: 'the explain panel opens with the expression it was given',
    fn: async () => {
      await vscode.commands.executeCommand('akCron.explainExpression', '*/15 * * * *');
      await delay(400);
      const tabs = vscode.window.tabGroups.all.flatMap(group => group.tabs);
      const panelTab = tabs.find(tab => tab.label.startsWith('AK Cron'));
      assert.ok(panelTab, `no panel tab found, tabs: ${tabs.map(t => t.label).join(' | ')}`);
    }
  }
];

export async function run(_testsRoot: string, cb: (error?: Error) => void): Promise<void> {
  const failures: string[] = [];
  for (const test of tests) {
    const started = Date.now();
    try {
      await test.fn();
      console.log(`PASS ${test.name} (${Date.now() - started} ms)`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`FAIL ${test.name}: ${message}`);
      failures.push(`${test.name}: ${message}`);
    }
  }
  if (failures.length > 0) {
    cb(new Error(`${failures.length} integration test(s) failed:\n${failures.join('\n')}`));
    return;
  }
  console.log(`All ${tests.length} integration tests passed.`);
  cb();
}
