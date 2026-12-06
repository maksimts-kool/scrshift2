# SCR Virtual Shift Generator

Fan-made web app for [Stepford County Railway](https://www.roblox.com/games/698448796/) on Roblox. It builds a realistic driver **shift**: a random first route, then at each terminus the train reverses and continues on a real route that departs from that station, and so on. Route data (100 active routes, calling points, timings, operator colors) is scraped from the [SCR Unofficial Wiki](https://scr.fandom.com/wiki/List_of_Routes).

Built with React + Vite + TypeScript + Material UI.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app at http://localhost:5173 (includes the real-time companion) |
| `npm run rt` | Standalone real-time companion for the deployed site (see below) |
| `npm run package:companion` | Build native companion executables/packages (`-- windows linux` for both; default: this OS) |
| `npm run release` | Build companion packages and publish them as a GitHub release (CI also adds Windows Setup `.exe`) |
| `npm run build` | Type-check and build for production (`dist/`) |
| `npm run scrape` | Refresh `src/data/routes.json` from the wiki (run after game updates) |
| `npm test` | Generate 1000 test shifts + unit-test the real-time logic |
| `npm run test:companion` | Run the native Go companion unit tests |
| `npm run test:rt` | Just the real-time matching/estimation tests |
| `npm run test:log` | Just the Roblox-log parser + train-picking tests |

## How shifts work

- A shift stays within **one operator** (like the real game); pick one or hit Random.
- Length is a target **duration** or a number of **legs**.
- Optionally pin the **sign-on station**; otherwise the shift starts anywhere on the operator's network.
- Next leg must depart from the terminus where the previous leg ended. The same route is only run back when nothing else leaves the station (dead-end termini).
- **One train for the whole shift**: every leg is restricted to routes the running train is allowed on (parsed from each route's `rolling_stock` — some routes are exclusive to certain classes or bar longer/double variants). The driver signs off if no onward route fits the train.
- **Turnaround** between legs is fixed at **1 min**. SCR has no enforced turnaround: you terminate, pick "Change route" and take the next service from the same platform straight away, so the only gap is loading passengers. Real-time mode assumes the same.
- Each leg shows every calling point with times as minutes from sign-on (`+h:mm`), taken from the wiki's per-station cumulative timings. The planner has no clock: start, end and running late only exist in Real-time mode.

## URLs

`/planner` and `/realtime`; a real-time shift gets `/realtime/<id>` (e.g. `112-037r-039`: route numbers, `r` = reversed, see [src/lib/shiftId.ts](src/lib/shiftId.ts)). Reloading restores the shift and its progress (saved in `localStorage`). [vercel.json](vercel.json) rewrites all paths to the app.

## Real-time mode

The **Real time** switch follows your actual driving and overlays it on the
generated shift: pending legs show chained estimates, and when you take the
planned service in-game the leg goes **live** — platforms, scheduled times and
delays (green = calls still to come, orange = running late, blue = already
passed) — then freezes as done at the terminus, one leg after the next. All
real-time clocks are UK time, because that's what SCR runs on.

How it works: the official SCR Hub site that this used to read shut down in
October 2026. What's left is the game itself — SCR's client scripts print
every announcement they play to the output log, and Roblox mirrors that log to
disk:

```
[FLog::CreatorOutput] Playing station announcement on Beechley: Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay/./CallingAt/,/Cadoxton/,/And/Stepford Bay/./3Car
[FLog::CreatorOutput] Playing onboard announcement on {718996f4-…}: ThisIs/Beechley/./TrainFor/Stepford Bay/./NextStation/Cadoxton
[FLog::CreatorOutput] Playing onboard announcement on {718996f4-…}: TrainToM/Stepford Bay/./CallingAt/Cadoxton/,/And/Stepford Bay/./NextStation/Cadoxton
[FLog::CreatorOutput] Playing onboard announcement on {718996f4-…}: Approaching/Cadoxton/./MindTheGap
```

A **companion** process ([scripts/realtime/roblox-log.mjs](scripts/realtime/roblox-log.mjs))
tails the newest log and folds it into:

- **journeys** — onboard announcements arrive for *every* train in the server,
  keyed by a stable per-train id. "This is X" = standing at X, "Approaching X"
  = arriving, "This train is for D…" (`TrainTo…`) = just departed; a new
  destination or a reversal at the terminus starts a new journey.
- **station boards** — platform announcements, which only play for stations
  near the local player: platform, scheduled time ("Number21/Number10" =
  21:10), destination, alterations and cancellations.

The log never says which train is yours, so the app picks it
([src/lib/realtime.ts](src/lib/realtime.ts), `activityFromFeed`): the journey
whose announced destination is the planned leg's terminus and whose stops are
the leg's calling points in order, preferring one that starts at the leg's
origin and one with station boards playing around you. Once a leg is live it
stays locked to that train, and when the same train reverses onto the next
planned leg it carries straight on. Scheduled times come from the boards (the
origin's board plus the wiki offsets, a stop's own board wins), so delays are
measured against SCR's own timetable. Things the log doesn't carry — headcode,
unit, speed, dispatcher, the train class — aren't shown, and driving something
off-plan just leaves the plan waiting (it can't be told apart from other
players' trains).

Where the log lives (found automatically; `RT_LOG_DIR` overrides):

| Platform | Roblox log folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Roblox\logs` |
| Linux ([Sober](https://sober.vinegarhq.org)) | `~/.var/app/org.vinegarhq.Sober/data/sober/appData/logs` |
| macOS | `~/Library/Logs/Roblox` |

The companion has to run **on the PC where you play**, and runs in two ways,
sharing the same API ([scripts/realtime/api.mjs](scripts/realtime/api.mjs)):

- **`npm run dev`** mounts it on the Vite dev server itself (`/api/rt/*`, same
  origin, zero setup).
- **`npm run rt`** hosts it standalone on `http://127.0.0.1:8788` for the
  **deployed site** (Vercel). Flip the Real time switch on the site and it
  finds the local companion by itself (first time, Chrome may ask permission
  for the page to reach local devices — allow it). The companion binds to
  loopback only, so nothing is exposed to the network. Cross-origin calls are
  only accepted from localhost and `*.vercel.app` (override with
  `RT_ALLOW_ORIGIN=https://your.domain`, e.g. when the site moves to a custom
  domain).

**For players (no dev tools):** the standalone companion ships as a native single-binary executable (`companion/`, written in Go — zero Node.js, Python, or PowerShell dependencies) packaged for each OS, and the site's Real time banner links the right one for the visitor's OS:

- **Windows** — `SCR-Companion-v<version>-windows-setup.exe` (installer) and `SCR-Companion-v<version>-windows.exe` (standalone executable) on [releases](https://github.com/maksimts-kool/scrshift2/releases). Installs per-user with a Start Menu shortcut and runs silently in the system tray (native Win32 `Shell_NotifyIconW`).
- **Linux** — `SCR-Companion-v<version>-linux-x86_64.rpm` (Fedora / RHEL / openSUSE) and `SCR-Companion-v<version>-linux-amd64.deb` (Ubuntu / Debian) on [releases](https://github.com/maksimts-kool/scrshift2/releases). Installs `/usr/bin/scr-companion`, an Applications menu entry, and icons; speaks StatusNotifierItem over D-Bus directly (KDE Plasma, Cinnamon, XFCE, GNOME with the AppIndicator extension) and falls back to foreground terminal mode when no tray host is running. KDE note: the panel needs a **System Tray** widget for the icon to show.

The tray icon is a train on a coloured dot — green = in SCR and live, amber =
waiting for the game, red = problem (tooltip says what) — click it to open the
site. Right-click for:

- **SCR companion v2.1** and **Status: …** — information lines, not
  clickable. The status is a few words: *In SCR - live*, *Roblox closed*,
  *Roblox open, not in SCR*, *In SCR, log idle*, *No Roblox log found*,
  *Log error: …* ("Roblox closed" comes from the process list —
  `sober`/`RobloxPlayerBeta` — not just a quiet log)
- **Open shift generator**, **Open companion log**, **Open Roblox log folder**
- **Check for updates** — becomes **Download update vX…** when a newer
  release is out; the companion also checks by itself at start and every 6 h
  and the tray pops a notification (`RT_NO_UPDATE_CHECK=1` turns that off)
- **Quit companion**

Starting it again replaces a copy that's already running (`POST /api/rt/quit`,
only accepted from non-browser callers). Distro Node builds link `libnode`
dynamically and don't travel, so none is bundled unless you build with
`COMPANION_NODE=/path/to/node` pointing at the official nodejs.org `linux-x64`
binary.

**Companion log** ([applog.mjs](scripts/realtime/applog.mjs)) — the companion
writes what it does (log file picked up, status changes, sites connecting,
update checks, errors) to `%LOCALAPPDATA%\SCR-Companion\companion.log` on
Windows, `~/.local/state/scr-companion/companion.log` on Linux,
`~/Library/Logs/SCR-Companion/companion.log` on macOS (`RT_APP_LOG`
overrides). Each start keeps the previous run as `companion.old.log`.

**Updates** ([updates.mjs](scripts/realtime/updates.mjs)) — the check reads
the public GitHub releases list and picks the newest non-draft, non-prerelease
tag `companion-v<version>`, compared with
[`version.mjs`](scripts/realtime/version.mjs). `/api/rt/status` reports
`version`, `summary`, `appLog` and `update`; the site shows a notice when the
companion is outdated, or too old to report a version (before 2.0).

**Releasing** — versions have two parts (`2.1`). With a clean `main` and `gh`
signed in:

```bash
npm run release                     # version.mjs's version if unreleased, else next minor
npm run release -- 3.0              # a given version (or --major)
npm run release -- --platforms linux --notes "Fixes the tray on GNOME"
npm run release -- --dry-run        # build + show what it would do, change nothing
```

It sets `COMPANION_VERSION` (in both `scripts/realtime/version.mjs` and `companion/internal/version/version.go`), runs the JS and Go tests, builds native packages (`SCR-Companion-v<version>-linux-x86_64.rpm`, `-linux-amd64.deb`, `-windows.exe`, plus `-windows-setup.exe` on Windows / GitHub Actions), commits, tags `companion-v<version>`, pushes, and publishes the release. Pushing a `companion-v*` tag also triggers `.github/workflows/release-companion.yml`, which builds all Linux and Windows installers natively and attaches them to the GitHub Release.

## Project layout

- [`companion/`](companion/) — native Go companion executable (Roblox log tailer + parser + HTTP API + native Linux D-Bus & Windows Win32 trays + `.rpm`/`.deb`/Inno Setup packaging)
- [`scripts/scrape.mjs`](scripts/scrape.mjs) — wiki scraper (MediaWiki API, parses the route list + each route's page)
- [`scripts/realtime/`](scripts/realtime/) — JS real-time companion (used by `npm run dev` Vite dev middleware and JS unit tests)
- [`src/data/routes.json`](src/data/routes.json) — bundled route snapshot (generated; date shown in the app footer)
- [`src/lib/generator.ts`](src/lib/generator.ts) — shift-chaining logic
- [`src/lib/shiftId.ts`](src/lib/shiftId.ts) — shift links + saved real-time progress
- [`src/lib/realtime.ts`](src/lib/realtime.ts) — real-time client, picking your train from the log feed, leg matching + estimation
- [`src/App.tsx`](src/App.tsx) — the whole UI
- [`scripts/test-generator.mts`](scripts/test-generator.mts), [`scripts/test-realtime.mts`](scripts/test-realtime.mts), [`scripts/test-robloxlog.mts`](scripts/test-robloxlog.mts) — tests

Not affiliated with SCR or Roblox.
