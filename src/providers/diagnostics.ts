import * as vscode from 'vscode';
import { findExpressionsInLine, hasScheduleContext, isCronLikeFile } from '../cron/find';

const DEFAULT_LANGUAGES = [
  'yaml', 'json', 'jsonc', 'toml', 'ini', 'properties', 'dotenv',
  'plaintext', 'shellscript', 'dockerfile', 'dockercompose', 'bat', 'markdown', 'xml'
];

export class CronDiagnostics {
  private readonly collection: vscode.DiagnosticCollection;

  constructor() {
    this.collection = vscode.languages.createDiagnosticCollection('akCron');
  }

  dispose(): void {
    this.collection.dispose();
  }

  clear(): void {
    this.collection.clear();
  }

  check(document: vscode.TextDocument): void {
    const config = vscode.workspace.getConfiguration('akCron');
    if (!config.get<boolean>('diagnostics.enabled', true)) {
      this.collection.delete(document.uri);
      return;
    }
    const languages = config.get<string[]>('diagnostics.languages', DEFAULT_LANGUAGES);
    const allowed = languages.includes(document.languageId) || isCronLikeFile(document.fileName);
    if (!allowed) {
      this.collection.delete(document.uri);
      return;
    }

    const text = document.getText();
    if (text.length > 400000) {
      this.collection.delete(document.uri);
      return;
    }
    const lines = text.split(/\r?\n/);
    const diagnostics: vscode.Diagnostic[] = [];

    for (let i = 0; i < lines.length; i++) {
      const found = findExpressionsInLine(lines[i], i);
      for (const item of found) {
        if (item.ok) { continue; }
        const contextual = isCronLikeFile(document.fileName) || hasScheduleContext(lines, i);
        if (!contextual) { continue; }
        const range = new vscode.Range(item.line, item.startChar, item.line, item.endChar);
        const diagnostic = new vscode.Diagnostic(
          range,
          `AK Cron Studio: ${item.error?.message ?? 'invalid cron expression'}`,
          vscode.DiagnosticSeverity.Warning
        );
        diagnostic.source = 'AK Cron Studio';
        diagnostic.code = 'invalid-cron';
        diagnostics.push(diagnostic);
      }
    }
    this.collection.set(document.uri, diagnostics);
  }

  checkAll(): void {
    for (const document of vscode.workspace.textDocuments) {
      this.check(document);
    }
  }
}
