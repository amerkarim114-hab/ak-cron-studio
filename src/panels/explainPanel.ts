import * as vscode from 'vscode';
import { PRESETS, parseCron } from '../cron/parser';
import { describeCron, fieldRows, shortDescription } from '../cron/describe';
import { formatRun, nextRuns, relativeFrom, Zone } from '../cron/next';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function nonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

export class ExplainPanel {
  public static current: ExplainPanel | undefined;
  private static readonly viewType = 'akCron.explain';

  private readonly panel: vscode.WebviewPanel;
  private disposables: vscode.Disposable[] = [];
  private expression: string;

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    expression: string,
    private readonly zone: () => Zone,
    private readonly targetEditor: () => vscode.TextEditor | undefined
  ) {
    this.panel = panel;
    this.expression = expression;
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(message => this.onMessage(message), null, this.disposables);
    this.render();
  }

  public static show(
    extensionUri: vscode.Uri,
    expression: string,
    zone: () => Zone,
    targetEditor: () => vscode.TextEditor | undefined
  ): ExplainPanel {
    const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;
    if (ExplainPanel.current) {
      ExplainPanel.current.expression = expression;
      ExplainPanel.current.panel.reveal(column);
      ExplainPanel.current.render();
      return ExplainPanel.current;
    }
    const panel = vscode.window.createWebviewPanel(
      ExplainPanel.viewType,
      'AK Cron Studio',
      column,
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [extensionUri] }
    );
    ExplainPanel.current = new ExplainPanel(panel, extensionUri, expression, zone, targetEditor);
    return ExplainPanel.current;
  }

  public setExpression(expression: string): void {
    this.expression = expression;
    this.render();
  }

  private async onMessage(message: { type?: string; expression?: string; text?: string }): Promise<void> {
    if (message.type === 'use' && typeof message.expression === 'string') {
      this.expression = message.expression;
      this.render();
      return;
    }
    if (message.type === 'copy' && typeof message.text === 'string') {
      await vscode.env.clipboard.writeText(message.text);
      vscode.window.setStatusBarMessage('AK Cron Studio: copied to clipboard', 2500);
      return;
    }
    if (message.type === 'insert' && typeof message.expression === 'string') {
      // The panel has focus while this runs, so use the editor the user was in
      // before opening the panel, then the visible ones, in that order.
      const editor = vscode.window.activeTextEditor
        ?? this.targetEditor()
        ?? vscode.window.visibleTextEditors[vscode.window.visibleTextEditors.length - 1];
      if (!editor || editor.document.isClosed) {
        vscode.window.showWarningMessage('AK Cron Studio: open a file first, then insert.');
        return;
      }
      await editor.edit(builder => builder.insert(editor.selection.active, message.expression!));
      vscode.window.setStatusBarMessage(`AK Cron Studio: inserted ${message.expression}`, 2500);
    }
  }

  private render(): void {
    const scriptNonce = nonce();
    const zone = this.zone();
    const parsed = parseCron(this.expression);

    const styles = `
      :root {
        --ak-ink: #101010;
        --ak-lime: #c8f751;
        --ak-navy: #14213d;
        --ak-amber: #fca311;
        --ak-paper: #f3f1fa;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: 0 0 32px;
        font-family: var(--vscode-font-family, system-ui, sans-serif);
        color: var(--vscode-foreground);
        background: var(--vscode-editor-background);
      }
      .wrap { max-width: 880px; margin: 0 auto; padding: 24px 24px 0; }
      header { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
      .mark {
        width: 40px; height: 40px; border-radius: 10px;
        background: var(--ak-ink); color: var(--ak-lime);
        display: flex; align-items: center; justify-content: center;
        font-weight: 800; letter-spacing: -0.5px; font-size: 16px;
        border: 1px solid var(--ak-lime);
      }
      .title { font-size: 15px; font-weight: 700; }
      .subtitle { font-size: 12px; opacity: 0.65; }
      .exprbar {
        display: flex; gap: 8px; align-items: center;
        background: var(--ak-ink); border: 1px solid var(--ak-lime);
        border-radius: 12px; padding: 12px 14px; margin-bottom: 16px;
      }
      .exprbar code {
        color: var(--ak-lime); font-family: var(--vscode-editor-font-family, monospace);
        font-size: 18px; letter-spacing: 0.5px; flex: 1; word-break: break-all;
      }
      .human {
        font-size: 17px; line-height: 1.45; margin: 0 0 6px;
        border-left: 3px solid var(--ak-lime); padding-left: 12px;
      }
      .short { font-size: 12px; opacity: 0.65; margin: 0 0 22px; padding-left: 15px; }
      h2 {
        font-size: 11px; text-transform: uppercase; letter-spacing: 1.2px;
        opacity: 0.6; margin: 26px 0 10px; font-weight: 700;
      }
      table { width: 100%; border-collapse: collapse; font-size: 13px; }
      th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.25)); }
      th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px; opacity: 0.55; font-weight: 600; }
      td code { font-family: var(--vscode-editor-font-family, monospace); color: var(--ak-amber); }
      ol.runs { list-style: none; margin: 0; padding: 0; font-size: 13px; }
      ol.runs li {
        display: flex; justify-content: space-between; gap: 12px;
        padding: 8px 10px; border-radius: 8px;
      }
      ol.runs li:nth-child(odd) { background: rgba(128,128,128,0.08); }
      ol.runs .rel { opacity: 0.6; font-size: 12px; white-space: nowrap; }
      .presets { display: flex; flex-wrap: wrap; gap: 8px; }
      .presets button, .actions button {
        font-family: inherit; font-size: 12px; cursor: pointer;
        background: transparent; color: var(--vscode-foreground);
        border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.4));
        border-radius: 999px; padding: 6px 12px;
      }
      .presets button:hover { border-color: var(--ak-lime); color: var(--ak-lime); }
      .actions { display: flex; gap: 8px; margin-top: 14px; }
      .actions button.primary {
        background: var(--ak-lime); color: var(--ak-ink);
        border-color: var(--ak-lime); font-weight: 700;
      }
      .error {
        border: 1px solid var(--vscode-inputValidation-errorBorder, #f14c4c);
        background: rgba(241,76,76,0.08);
        border-radius: 10px; padding: 14px 16px; font-size: 14px; line-height: 1.5;
      }
      .error strong { color: var(--vscode-inputValidation-errorBorder, #f14c4c); }
      .footer { margin-top: 28px; font-size: 11px; opacity: 0.5; }
      .footer a { color: inherit; }
    `;

    let body: string;
    if (parsed.ok) {
      const cron = parsed.cron;
      const now = new Date();
      const { runs, exhausted } = nextRuns(cron, now, 10, { zone });
      const rows = fieldRows(cron).map(row =>
        `<tr><td>${escapeHtml(row.label)}</td><td><code>${escapeHtml(row.raw)}</code></td><td>${escapeHtml(row.human)}</td></tr>`
      ).join('');
      const runItems = runs.map((run, index) =>
        `<li><span>${escapeHtml(formatRun(run, zone))}</span><span class="rel">${index === 0 ? escapeHtml(relativeFrom(run, now)) : ''}</span></li>`
      ).join('');
      const runsBlock = runs.length > 0
        ? `<ol class="runs">${runItems}</ol>`
        : `<p class="error">${exhausted
          ? 'This expression never fires in the next five years. Check the day-of-month and month fields.'
          : 'No upcoming run found.'}</p>`;
      const presetButtons = PRESETS.map(p =>
        `<button data-expr="${escapeHtml(p.expression)}">${escapeHtml(p.label)}</button>`
      ).join('');

      body = `
        <div class="exprbar">
          <code>${escapeHtml(cron.expression)}</code>
          <button class="primary" id="copy-expr">Copy</button>
        </div>
        <p class="human">${escapeHtml(describeCron(cron))}</p>
        <p class="short">${escapeHtml(shortDescription(cron))} · ${cron.hasSeconds ? '6 fields, seconds first' : '5 fields'} · ${zone === 'utc' ? 'times in UTC' : 'times in your local timezone'}${cron.macro ? ` · macro ${escapeHtml(cron.macro)}` : ''}</p>
        <h2>Field by field</h2>
        <table><thead><tr><th>Field</th><th>Value</th><th>Means</th></tr></thead><tbody>${rows}</tbody></table>
        <h2>Next 10 runs</h2>
        ${runsBlock}
        <h2>Try another</h2>
        <div class="presets">${presetButtons}</div>
        <div class="actions">
          <button id="insert">Insert into editor</button>
          <button id="copy-runs">Copy next runs</button>
        </div>
        <p class="footer">AK Cron Studio by Eng. Amer Karim · <a href="https://eng-amer-karim.vercel.app/">eng-amer-karim.vercel.app</a></p>
      `;
    } else {
      const message = parsed.error?.message ?? 'This expression could not be read.';
      const presetButtons = PRESETS.map(p =>
        `<button data-expr="${escapeHtml(p.expression)}">${escapeHtml(p.label)}</button>`
      ).join('');
      body = `
        <div class="exprbar"><code>${escapeHtml(this.expression)}</code></div>
        <p class="error"><strong>Not a valid cron expression.</strong><br>${escapeHtml(message)}</p>
        <h2>Common schedules</h2>
        <div class="presets">${presetButtons}</div>
        <p class="footer">AK Cron Studio by Eng. Amer Karim · <a href="https://eng-amer-karim.vercel.app/">eng-amer-karim.vercel.app</a></p>
      `;
    }

    this.panel.title = `AK Cron · ${this.expression}`;
    this.panel.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${scriptNonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>AK Cron Studio</title>
<style>${styles}</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="mark">AK</div>
    <div>
      <div class="title">AK Cron Studio</div>
      <div class="subtitle">Cron explained, checked and previewed</div>
    </div>
  </header>
  ${body}
</div>
<script nonce="${scriptNonce}">
  const vscode = acquireVsCodeApi();
  document.querySelectorAll('[data-expr]').forEach(button => {
    button.addEventListener('click', () => {
      vscode.postMessage({ type: 'use', expression: button.getAttribute('data-expr') });
    });
  });
  const copyExpr = document.getElementById('copy-expr');
  if (copyExpr) {
    copyExpr.addEventListener('click', () => {
      vscode.postMessage({ type: 'copy', text: ${JSON.stringify(this.expression)} });
    });
  }
  const insert = document.getElementById('insert');
  if (insert) {
    insert.addEventListener('click', () => {
      vscode.postMessage({ type: 'insert', expression: ${JSON.stringify(this.expression)} });
    });
  }
  const copyRuns = document.getElementById('copy-runs');
  if (copyRuns) {
    copyRuns.addEventListener('click', () => {
      const lines = Array.from(document.querySelectorAll('ol.runs li span:first-child')).map(el => el.textContent);
      vscode.postMessage({ type: 'copy', text: lines.join('\\n') });
    });
  }
</script>
</body>
</html>`;
  }

  public dispose(): void {
    ExplainPanel.current = undefined;
    this.panel.dispose();
    while (this.disposables.length) {
      const item = this.disposables.pop();
      if (item) { item.dispose(); }
    }
  }
}
