import * as vscode from 'vscode';
import { expressionAt } from '../cron/find';
import { describeCron } from '../cron/describe';
import { formatRun, nextRuns, relativeFrom, Zone } from '../cron/next';

export class CronHoverProvider implements vscode.HoverProvider {
  constructor(private readonly zone: () => Zone) {}

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const found = expressionAt(document.getText(), position.line, position.character);
    if (!found) { return undefined; }

    const md = new vscode.MarkdownString();
    md.isTrusted = { enabledCommands: ['akCron.explainExpression'] };
    md.supportThemeIcons = true;

    if (!found.ok) {
      md.appendMarkdown('**AK Cron Studio** — this is not a valid cron expression\n\n');
      md.appendMarkdown(`${found.error?.message ?? 'Unknown problem.'}\n\n`);
      md.appendMarkdown(`[Open in AK Cron Studio](command:akCron.explainExpression?${encodeURIComponent(JSON.stringify([found.text]))})`);
      return new vscode.Hover(md, new vscode.Range(found.line, found.startChar, found.line, found.endChar));
    }

    const cron = found.cron!;
    md.appendMarkdown(`**AK Cron Studio**\n\n${describeCron(cron)}\n\n`);
    md.appendMarkdown('| Field | Value | Means |\n|---|---|---|\n');
    const rows = [
      ['minute', cron.minute], ['hour', cron.hour], ['day of month', cron.dayOfMonth],
      ['month', cron.month], ['day of week', cron.dayOfWeek]
    ] as const;
    const all = cron.hasSeconds ? [['second', cron.second] as const, ...rows] : rows;
    for (const [label, field] of all) {
      md.appendMarkdown(`| ${label} | \`${field.raw}\` | ${field.human} |\n`);
    }

    const now = new Date();
    const { runs, exhausted } = nextRuns(cron, now, 3, { zone: this.zone() });
    if (runs.length > 0) {
      md.appendMarkdown(`\nNext: ${runs.map((r, i) => `${formatRun(r, this.zone())}${i === 0 ? ` (${relativeFrom(r, now)})` : ''}`).join(' · ')}\n\n`);
    } else if (exhausted) {
      md.appendMarkdown('\n_No run in the next five years: this schedule never fires._\n\n');
    }
    md.appendMarkdown(`[Explain and preview](command:akCron.explainExpression?${encodeURIComponent(JSON.stringify([found.text]))})`);
    return new vscode.Hover(md, new vscode.Range(found.line, found.startChar, found.line, found.endChar));
  }
}
