import * as vscode from 'vscode';
import { expressionAt } from '../cron/find';

/** Offers "explain this expression" when the cursor sits on a cron expression. */
export class CronCodeActionProvider implements vscode.CodeActionProvider {
  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection
  ): vscode.CodeAction[] {
    const found = expressionAt(document.getText(), range.start.line, range.start.character);
    if (!found) { return []; }
    const action = new vscode.CodeAction('AK Cron Studio: explain this expression', vscode.CodeActionKind.QuickFix);
    action.command = {
      command: 'akCron.explainExpression',
      title: 'Explain this expression',
      arguments: [found.text]
    };
    return [action];
  }
}
