import * as vscode from 'vscode';
import { PRESETS, parseCron } from './cron/parser';
import { shortDescription } from './cron/describe';
import { expressionAt } from './cron/find';
import { CronHoverProvider } from './providers/hover';
import { CronDiagnostics } from './providers/diagnostics';
import { CronCodeActionProvider } from './providers/codeActions';
import { SchedulesTreeProvider } from './views/schedulesTree';
import { ExplainPanel } from './panels/explainPanel';
import { Zone } from './cron/next';

const HOVER_LANGUAGES = [
  'yaml', 'json', 'jsonc', 'toml', 'ini', 'properties', 'dotenv',
  'plaintext', 'shellscript', 'dockerfile', 'dockercompose', 'bat', 'markdown', 'xml', 'env'
];

const HOVER_SELECTOR: vscode.DocumentFilter[] = [
  { scheme: 'file' },
  { scheme: 'untitled' },
  ...HOVER_LANGUAGES.map(language => ({ language }))
];

export function activate(context: vscode.ExtensionContext): void {
  const zone = (): Zone => {
    const configured = vscode.workspace.getConfiguration('akCron').get<string>('timezone', 'local');
    return configured === 'utc' ? 'utc' : 'local';
  };

  // The panel takes focus, so remember the last text editor the user was in.
  let lastEditor: vscode.TextEditor | undefined = vscode.window.activeTextEditor;
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(editor => {
      if (editor) { lastEditor = editor; }
    })
  );

  const diagnostics = new CronDiagnostics();
  const tree = new SchedulesTreeProvider();
  const treeView = vscode.window.createTreeView('akCron.schedules', { treeDataProvider: tree, showCollapseAll: true });

  const explain = (expression: string): void => {
    ExplainPanel.show(context.extensionUri, expression, zone, () => lastEditor);
  };

  const pickAndExplain = async (): Promise<void> => {
    const items: (vscode.QuickPickItem & { expression?: string })[] = [
      ...PRESETS.map(p => ({ label: p.label, description: p.expression, expression: p.expression })),
      { label: '$(edit) Type an expression…', description: 'Any 5 or 6 field cron' }
    ];
    const picked = await vscode.window.showQuickPick(items, {
      title: 'AK Cron Studio',
      placeHolder: 'Pick a common schedule, or type your own'
    });
    if (!picked) { return; }
    if (picked.expression) {
      explain(picked.expression);
      return;
    }
    const typed = await vscode.window.showInputBox({
      title: 'AK Cron Studio',
      prompt: 'Cron expression (5 fields, or 6 with seconds first)',
      value: '0 3 * * 1-5',
      validateInput: value => {
        const parsed = parseCron(value);
        if (parsed.ok) { return undefined; }
        return parsed.error.message;
      }
    });
    if (typed) { explain(typed); }
  };

  const explainAtCursor = (): void => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void pickAndExplain();
      return;
    }
    const selection = editor.selection;
    const selected = editor.document.getText(selection).trim();
    if (selected.length > 0) {
      const parsed = parseCron(selected);
      if (parsed.ok) {
        explain(selected);
        return;
      }
    }
    const found = expressionAt(editor.document.getText(), selection.active.line, selection.active.character);
    if (found) {
      explain(found.text);
      return;
    }
    vscode.window.showInformationMessage('AK Cron Studio: no cron expression at the cursor. Pick one instead.', 'Pick a schedule')
      .then(choice => { if (choice) { void pickAndExplain(); } });
  };

  const explainExpression = (expression?: string): void => {
    if (typeof expression === 'string' && expression.trim().length > 0) {
      explain(expression.trim());
      return;
    }
    explainAtCursor();
  };

  const scanWorkspace = async (): Promise<{ files: number; expressions: number }> => {
    const result = await tree.refresh();
    if (result.expressions === 0) {
      vscode.window.showInformationMessage('AK Cron Studio: no cron expressions found in this workspace.');
      return result;
    }
    vscode.window.showInformationMessage(`AK Cron Studio: found ${tree.lastScanSummary}.`);
    return result;
  };

  context.subscriptions.push(
    diagnostics,
    treeView,
    vscode.commands.registerCommand('akCron.explain', pickAndExplain),
    vscode.commands.registerCommand('akCron.explainAtCursor', explainAtCursor),
    vscode.commands.registerCommand('akCron.explainExpression', explainExpression),
    vscode.commands.registerCommand('akCron.scanWorkspace', scanWorkspace),
    vscode.commands.registerCommand('akCron.refreshSchedules', async () => { await tree.refresh(); }),
    vscode.commands.registerCommand('akCron.explainTreeItem', (node?: { item?: { text: string } }) => {
      if (node?.item?.text) { explain(node.item.text); }
    }),
    vscode.commands.registerCommand('akCron.copyShortDescription', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) { return; }
      const found = expressionAt(editor.document.getText(), editor.selection.active.line, editor.selection.active.character);
      if (!found?.ok || !found.cron) { return; }
      await vscode.env.clipboard.writeText(shortDescription(found.cron));
      vscode.window.setStatusBarMessage('AK Cron Studio: description copied', 2500);
    }),
    vscode.languages.registerHoverProvider(HOVER_SELECTOR, new CronHoverProvider(zone)),
    vscode.languages.registerCodeActionsProvider(
      HOVER_LANGUAGES.map(language => ({ language })),
      new CronCodeActionProvider(),
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }
    ),
    vscode.workspace.onDidOpenTextDocument(document => diagnostics.check(document)),
    vscode.workspace.onDidSaveTextDocument(document => diagnostics.check(document))
  );

  // Debounced re-check while typing.
  const timers = new Map<string, NodeJS.Timeout>();
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(event => {
      const key = event.document.uri.toString();
      const existing = timers.get(key);
      if (existing) { clearTimeout(existing); }
      timers.set(key, setTimeout(() => {
        timers.delete(key);
        diagnostics.check(event.document);
      }, 350));
    }),
    vscode.workspace.onDidCloseTextDocument(document => {
      const key = document.uri.toString();
      const existing = timers.get(key);
      if (existing) { clearTimeout(existing); timers.delete(key); }
      diagnostics.clear();
    }),
    { dispose: () => { for (const timer of timers.values()) { clearTimeout(timer); } timers.clear(); } },
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('akCron')) {
        diagnostics.checkAll();
      }
    })
  );

  diagnostics.checkAll();
  if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
    void tree.refresh();
  }
}

export function deactivate(): void {
  ExplainPanel.current?.dispose();
}
