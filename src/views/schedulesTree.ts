import * as vscode from 'vscode';
import { FoundExpression, findExpressions } from '../cron/find';
import { shortDescription } from '../cron/describe';

export interface FileNode {
  kind: 'file';
  uri: vscode.Uri;
  label: string;
  items: FoundExpression[];
}

export interface ExprNode {
  kind: 'expression';
  uri: vscode.Uri;
  item: FoundExpression;
}

export type ScheduleNode = FileNode | ExprNode;

const DEFAULT_INCLUDE = '**/*.{yml,yaml,json,jsonc,toml,ini,env,txt,sh,conf,cron,properties,service,dockerfile}';
const DEFAULT_EXCLUDE = '**/{node_modules,.git,out,dist,build,.next,coverage,target,.venv,venv,vendor}/**';
// Cron lives in files with no extension too, so they are always read.
const ALWAYS_INCLUDE = '**/{crontab,crontab.*,*.cron,*.crontab,Dockerfile,docker-compose*.yml,docker-compose*.yaml}';

export class SchedulesTreeProvider implements vscode.TreeDataProvider<ScheduleNode> {
  private readonly changed = new vscode.EventEmitter<ScheduleNode | undefined | void>();
  readonly onDidChangeTreeData = this.changed.event;

  private files: FileNode[] = [];
  private scanning = false;
  public lastScanSummary = '';

  refresh(): Promise<{ files: number; expressions: number }> {
    return this.scan();
  }

  private async scan(): Promise<{ files: number; expressions: number }> {
    if (this.scanning) { return { files: this.files.length, expressions: this.count() }; }
    this.scanning = true;
    try {
      const config = vscode.workspace.getConfiguration('akCron');
      const include = config.get<string>('scan.include', DEFAULT_INCLUDE);
      const exclude = config.get<string>('scan.exclude', DEFAULT_EXCLUDE);
      const maxFiles = config.get<number>('scan.maxFiles', 400);
      const maxResults = config.get<number>('scan.maxResults', 300);

      const seen = new Set<string>();
      const uris: vscode.Uri[] = [];
      for (const uri of await vscode.workspace.findFiles(include, exclude, maxFiles)) {
        if (seen.has(uri.toString())) { continue; }
        seen.add(uri.toString());
        uris.push(uri);
      }
      for (const uri of await vscode.workspace.findFiles(ALWAYS_INCLUDE, exclude, 100)) {
        if (seen.has(uri.toString())) { continue; }
        seen.add(uri.toString());
        uris.push(uri);
      }
      const files: FileNode[] = [];
      let total = 0;
      for (const uri of uris) {
        if (total >= maxResults) { break; }
        let text: string;
        try {
          const bytes = await vscode.workspace.fs.readFile(uri);
          if (bytes.byteLength > 800000) { continue; }
          text = Buffer.from(bytes).toString('utf8');
        } catch {
          continue;
        }
        const items = findExpressions(text);
        if (items.length === 0) { continue; }
        const kept = items.slice(0, Math.max(1, maxResults - total));
        total += kept.length;
        files.push({
          kind: 'file',
          uri,
          label: vscode.workspace.asRelativePath(uri, false),
          items: kept
        });
      }
      this.files = files.sort((a, b) => a.label.localeCompare(b.label));
      this.lastScanSummary = `${total} expression${total === 1 ? '' : 's'} in ${this.files.length} file${this.files.length === 1 ? '' : 's'}`;
      return { files: this.files.length, expressions: total };
    } finally {
      this.scanning = false;
      this.changed.fire();
    }
  }

  private count(): number {
    return this.files.reduce((sum, file) => sum + file.items.length, 0);
  }

  getChildren(element?: ScheduleNode): ScheduleNode[] {
    if (!element) {
      return this.files;
    }
    if (element.kind === 'file') {
      return element.items.map(item => ({ kind: 'expression', uri: element.uri, item }));
    }
    return [];
  }

  getTreeItem(element: ScheduleNode): vscode.TreeItem {
    if (element.kind === 'file') {
      const item = new vscode.TreeItem(
        element.label,
        element.items.length > 0 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
      );
      item.description = `${element.items.length}`;
      item.iconPath = new vscode.ThemeIcon('file-code');
      item.contextValue = 'akCronFile';
      item.tooltip = element.uri.fsPath;
      return item;
    }
    const found = element.item;
    const label = found.ok && found.cron ? shortDescription(found.cron) : 'invalid expression';
    const item = new vscode.TreeItem(found.text, vscode.TreeItemCollapsibleState.None);
    item.description = label;
    item.tooltip = found.ok && found.cron
      ? `${found.text}\n${shortDescription(found.cron)}\nline ${found.line + 1}`
      : `${found.text}\n${found.error?.message ?? 'invalid'}\nline ${found.line + 1}`;
    item.iconPath = new vscode.ThemeIcon(found.ok ? 'clock' : 'warning');
    item.contextValue = 'akCronExpression';
    item.command = {
      command: 'vscode.open',
      title: 'Open',
      arguments: [element.uri, { selection: new vscode.Range(found.line, found.startChar, found.line, found.endChar) }]
    };
    return item;
  }

  findNodeFor(uri: vscode.Uri): FileNode | undefined {
    return this.files.find(f => f.uri.toString() === uri.toString());
  }
}
