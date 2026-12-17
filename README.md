<!-- ak-author -->
<p align="center">
  <a href="https://eng-amer-karim.vercel.app"><img src="author.png" width="88" height="88" alt="Eng. Amer Karim"></a><br>
  <a href="https://eng-amer-karim.vercel.app"><b>Eng. Amer Karim</b> — Senior 2027 · One Day or Day One</a>
</p>

---

# AK Cron Studio

Cron expressions, explained and checked inside VS Code. Hover one to read it in plain English, get the broken ones marked while you type, and see every schedule in the workspace in one place.

By **Eng. Amer Karim** · [eng-amer-karim.vercel.app](https://eng-amer-karim.vercel.app/)

![The explain panel](docs/panel.png)

## What it does

**Hover to read.** Put the cursor on any cron expression in a YAML, JSON, TOML, env, shell, Docker or plain-text file. You get the schedule in one sentence, a field-by-field table, and the next three runs with a countdown to the first one.

![Hovering an expression](docs/hover.png)

**Wrong schedules get marked.** `0 25 * * *` is underlined with the reason: `25 is out of range in the hour field, which accepts 0-23`. A valid expression is never flagged.

![Diagnostics in a YAML file](docs/diagnostics.png)

**The explain panel.** Pick a common schedule or type your own, and read the field breakdown and the next ten runs. Copy the expression, copy the run list, or insert it where the cursor is.

**The side bar.** AK Cron lists every cron expression in the workspace, grouped by file. Click a row to jump to its line.

## Commands

| Command | What it does |
|---|---|
| `AK Cron: Explain a Cron Expression…` | Pick a preset or type an expression |
| `AK Cron: Explain the Expression at the Cursor` | Reads the selection, or the expression under the cursor |
| `AK Cron: Explain This Expression` | Same, used by the hover link and the quick fix |
| `AK Cron: Find Every Schedule in the Workspace` | Scans the project and fills the side bar |
| `AK Cron: Refresh Schedules` | Re-runs the scan |
| `AK Cron: Copy Plain-English Description` | Puts the sentence on the clipboard |

## What it reads

- **Five fields** — minute, hour, day of month, month, day of week. `0 3 * * 1-5`
- **Six fields** — the same with seconds first. `0 30 9 * * MON`
- **Macros** — `@yearly`, `@annually`, `@monthly`, `@weekly`, `@daily`, `@midnight`, `@hourly`
- **Every field shape** — `*`, `*/15`, `5`, `1-5`, `10-40/10`, `5/20`, lists such as `0,30`, names such as `JAN` and `MON`, and `7` for Sunday
- **`?`** — accepted in day-of-month and day-of-week, the way Quartz files write it

**Not read, on purpose:** `L`, `W` and `#`. Those are Quartz-only tokens, and the extension says so instead of guessing at them.

## When the day-of-month and day-of-week are both set

Standard cron treats that as "either one", not "both". `0 0 1 * 1` runs on the first of the month *and* on every Monday. The panel says so in words: `on day 1 of the month, or on Monday (whichever comes first)`.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `akCron.timezone` | `local` | Preview runs in the machine's timezone or in UTC |
| `akCron.hover.enabled` | `true` | Explain expressions on hover |
| `akCron.diagnostics.enabled` | `true` | Check expressions inside files |
| `akCron.diagnostics.languages` | YAML, JSON, TOML, INI, env, shell, Docker, text, Markdown, XML | Languages that get checked. Files named like `crontab` are always checked |
| `akCron.scan.include` | `**/*.{yml,yaml,json,jsonc,toml,ini,env,txt,sh,conf,cron,properties,service,dockerfile}` | Files the workspace scan reads |
| `akCron.scan.exclude` | `node_modules`, `.git`, `out`, `dist`, `build`, `coverage`, `target`, `.venv`, `venv`, `vendor` | Folders the scan skips |
| `akCron.scan.maxFiles` | `400` | Stop after this many files |
| `akCron.scan.maxResults` | `300` | Stop after this many expressions |

## How the next runs are worked out

The engine is written for this extension, with no third-party cron library. It walks civil days and then hours, minutes and seconds, so a leap-day schedule (`0 0 29 2 *`) resolves correctly and a schedule that can never fire (`0 0 30 2 *`) is reported as never firing instead of inventing runs. When a daylight-saving change removes a wall-clock time, that run is skipped rather than shown at a time that does not exist.

## Privacy

The extension makes no network requests and sends nothing anywhere. Everything happens on your machine.

## Development

```bash
npm install
npm run compile
npm run test:unit          # 30 unit tests for the cron engine
npm run test:integration   # 6 tests inside a real VS Code extension host
npm run package            # builds ak-cron-studio-0.1.0.vsix
```

## License

MIT © Eng. Amer Karim
