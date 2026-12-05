# SCR Virtual Shift Generator

Fan-made desktop app for [Stepford County Railway](https://www.roblox.com/games/698448796/) on Roblox. It builds a realistic driver **shift**: a random first route, then at each terminus the train reverses and continues on a real route that departs from that station, and so on. Route data (100+ active routes, calling points, timings, operator colours) is scraped from the [SCR Unofficial Wiki](https://scr.fandom.com/wiki/List_of_Routes). In **Real time** mode it follows your actual driving from the Roblox client log and lays it over the shift.

Runs on Windows, Linux and macOS. The planner also works as a plain website (no real time there).

## Stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Desktop framework | Tauri 2 | Windows, Linux and macOS application |
| Frontend | React 19 + TypeScript 6 | UI and application logic |
| Build tooling | Vite 8 | Development and production builds |
| UI library | MUI 9 | Components and theme |
| Native backend | Rust | Roblox log access and file monitoring |
| File monitoring | Rust `notify` crate | Detect new logs and appended data |
| Frontend ↔ backend | Tauri commands + events | Talk to the native backend |
| Persistence | Tauri Store plugin | Settings and saved shift progress |
| Updates | Tauri Updater | Application updates |
| Testing | Node tests + Rust tests + Playwright | Logic, native backend and UI |

## Commands

| Command | What it does |
| --- | --- |
| `npm run app` | Run the desktop app in development (Vite + Tauri, hot reload) |
| `npm run app:build` | Build installers for this OS into `src-tauri/target/release/bundle/` |
| `npm run dev` | Frontend only, in a browser at http://localhost:5173 (planner; no real time) |
| `npm run build` | Type-check and build the frontend (`dist/`) |
| `npm test` | Node tests + Rust tests |
| `npm run test:unit` | Generator, real-time logic and log-parser tests (Node) |
| `npm run test:rust` | Native backend tests (log discovery, watcher, process check, settings) |
| `npm run test:e2e` | Playwright UI tests (`npx playwright install chromium` once) |
| `npm run lint` / `npm run typecheck` | oxlint / `tsc -b` |
| `npm run scrape` | Refresh `src/data/routes.json` from the wiki, then check it |
| `npm run package:data` | Check the bundled route data and its corrections |
| `npm run release` | Version, tag and push a release; CI builds and publishes it (see below) |

**First-time setup:** Node.js 24+, Rust (stable, via [rustup](https://rustup.rs)) and the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. On Fedora:

```bash
sudo dnf install webkit2gtk4.1-devel libsoup3-devel javascriptcoregtk4.1-devel gtk3-devel librsvg2-devel libappindicator-gtk3-devel openssl-devel libxdo-devel
```

On Debian/Ubuntu: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`. Windows needs
WebView2 (built into Windows 10/11) and the MSVC build tools; macOS the Xcode command line tools.

## How shifts work

- A shift stays within **one operator** (like the real game); pick one or hit Random.
- Length is a target **duration** or a number of **legs**.
- Optionally pin the **sign-on station**; otherwise the shift starts anywhere on the operator's network.
- Next leg must depart from the terminus where the previous leg ended. The same route is only run back when nothing else leaves the station (dead-end termini).
- **One train for the whole shift**: every leg is restricted to routes the running train is allowed on (parsed from each route's `rolling_stock` — some routes are exclusive to certain classes or bar longer/double variants). The driver signs off if no onward route fits the train.
- **Turnaround** between legs is fixed at **1 min**. SCR has no enforced turnaround: you terminate, pick "Change route" and take the next service from the same platform straight away, so the only gap is loading passengers. Real-time mode assumes the same.
- Each leg shows every calling point with times as minutes from sign-on (`+h:mm`), taken from the wiki's per-station cumulative timings. The planner has no clock: start, end and running late only exist in Real-time mode.

Hand-made corrections for where the wiki disagrees with the game live in
[src/data/route-overrides.ts](src/data/route-overrides.ts) and survive re-scrapes.

## Shift links and saved progress

The app keeps its place as `/planner` or `/realtime`; a real-time shift is `/realtime/<id>` (e.g.
`112-037r-039`: route numbers, `r` = reversed, see [src/core/shifts/shiftId.ts](src/core/shifts/shiftId.ts)).
Reloading restores the shift, and its real-time progress is saved per shift id (the last 10) with the
Tauri Store (`app-data.json` in the app's data folder; `localStorage` in a browser).

## Real-time mode

The **Real time** switch follows your actual driving and overlays it on the generated shift: pending
legs show chained estimates, and when you take the planned service in-game the leg goes **live** —
platforms, scheduled times and delays (green = calls still to come, orange = running late, blue =
already passed) — then freezes as done at the terminus, one leg after the next. All real-time clocks
are UK time, because that's what SCR runs on.

SCR's client scripts print every announcement they play to the output log, and Roblox mirrors that
log to disk:

```
[FLog::CreatorOutput] Playing station announcement on Beechley: Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay/./CallingAt/,/Cadoxton/,/And/Stepford Bay/./3Car
[FLog::CreatorOutput] Playing onboard announcement on {718996f4-…}: ThisIs/Beechley/./TrainFor/Stepford Bay/./NextStation/Cadoxton
[FLog::CreatorOutput] Playing onboard announcement on {718996f4-…}: TrainToM/Stepford Bay/./CallingAt/Cadoxton/,/And/Stepford Bay/./NextStation/Cadoxton
[FLog::CreatorOutput] Playing onboard announcement on {718996f4-…}: Approaching/Cadoxton/./MindTheGap
```

How the pieces fit:

1. **Native backend** ([src-tauri/src/realtime/](src-tauri/src/realtime/)) — finds the newest Roblox
   player log ([log_discovery.rs](src-tauri/src/realtime/log_discovery.rs)), follows it as Roblox
   writes ([log_watcher.rs](src-tauri/src/realtime/log_watcher.rs): `notify` change events plus a
   1-second polling fallback, switching when Roblox opens a newer log) and checks whether the Roblox
   client is running ([process.rs](src-tauri/src/realtime/process.rs)). It keeps the relevant lines
   of the current log and sends new ones to the frontend.
2. **Commands and events** ([src-tauri/src/commands/roblox.rs](src-tauri/src/commands/roblox.rs)) —
   `rt_start` / `rt_stop` / `rt_status` / `rt_lines` / `open_log_folder`; new lines arrive as
   `rt:lines` events and status changes as `rt:status`. Each batch carries a generation (bumped on
   a new or rewritten log) and the position of its first line, so the frontend never applies a line
   twice and catches up with `rt_lines` if it missed some.
3. **Parsing** ([src/core/realtime/parser.ts](src/core/realtime/parser.ts)) folds the lines into
   **journeys** — onboard announcements arrive for *every* train in the server, keyed by a stable
   per-train id: "This is X" = standing at X, "Approaching X" = arriving, "This train is for D…" =
   just departed; a new destination or a reversal at the terminus starts a new journey — and
   **station boards**, which only play for stations near the local player: platform, scheduled time
   ("Number21/Number10" = 21:10), destination, alterations and cancellations.
4. **Matching** ([src/core/realtime/matching.ts](src/core/realtime/matching.ts)) — the log never says
   which train is yours, so the app picks the journey whose announced destination is the planned
   leg's terminus and whose stops are the leg's calling points in order, preferring one that starts at
   the leg's origin and one with station boards playing around you. Once a leg is live it stays locked
   to that train, and when the same train reverses onto the next planned leg it carries straight on.
   Scheduled times come from the boards, so delays are measured against SCR's own timetable.
   Estimates for legs still to come are in [estimation.ts](src/core/realtime/estimation.ts).

Things the log doesn't carry — headcode, unit, speed, dispatcher, the train class — aren't shown, and
driving something off-plan just leaves the plan waiting.

Where the log lives (found automatically; **Settings → Roblox log folder** or `RT_LOG_DIR` overrides):

| Platform | Roblox log folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Roblox\logs` |
| Linux ([Sober](https://sober.vinegarhq.org)) | `~/.var/app/org.vinegarhq.Sober/data/sober/appData/logs` |
| macOS | `~/Library/Logs/Roblox` |

The app has to run **on the PC where you play**. The status line under the banner says what the
watcher sees (*In SCR - live*, *Roblox closed*, *Roblox open, not in SCR*, *In SCR, log idle*,
*No Roblox log found*) and **Roblox logs** opens the folder.

## Settings and updates

Settings (theme, Roblox log folder, update check at start-up) are kept by the native side
([commands/settings.rs](src-tauri/src/commands/settings.rs), Tauri Store `settings.json`) so the log
watcher sees the same log folder as the UI.

The app checks for a newer version at start-up (unless turned off) and from **Settings → Check now**,
using the Tauri Updater against
`https://github.com/maksimts-kool/scrshift2/releases/latest/download/latest.json`. An update is
downloaded, verified against the public key in [tauri.conf.json](src-tauri/tauri.conf.json),
installed, and the app restarts.

## Releasing

Versions have two parts, `MAJOR.MINOR` (`3.1`): that's the git tag (`v3.1`), the release name and
what the app shows. npm, Cargo and Tauri only accept three-part versions, so `package.json` (which
Tauri reads) and `src-tauri/Cargo.toml` carry it as `MAJOR.MINOR.0`. With a clean `main` and `gh`
signed in:

```bash
npm run release                     # package.json's version if unreleased, else next minor
npm run release -- 3.2              # a given version (or --major for the next major)
npm run release -- --notes "Fixes the log watcher on Sober"
npm run release -- --dry-run        # check and show what it would do, change nothing
```

It sets the version, checks the route data, runs the tests, commits `Release vX.Y`, tags `vX.Y`
(the tag message is the release notes) and pushes. The push starts
[.github/workflows/release.yml](.github/workflows/release.yml), which builds Windows, Linux and macOS
(universal) installers with signed updater bundles and publishes the GitHub release with
`latest.json` once every platform is done.

**One-time signing setup** — updates must be signed:

```bash
npx tauri signer generate -w ~/.tauri/scrshift2.key
```

Put the **public** key into `plugins.updater.pubkey` in [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json)
(it ships with the placeholder `REPLACE_WITH_TAURI_SIGNING_PUBLIC_KEY`), and add the private key
and its password as the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep the private key safe: losing it means existing installs
can't verify further updates.

## Project layout

```
src/                       React frontend
  app/                     App shell: App.tsx, router.tsx (address ↔ state), providers.tsx (settings + theme)
  features/
    planner/               ShiftGenerator, ShiftView, ShiftLeg, TrainSelector + the form hook
    realtime/              RealtimeDashboard, RealtimeBanner, CallTimeline, ConnectionStatus,
                           useRealtime (watcher → parser → matching), services/tauri.ts (commands/events)
    settings/              SettingsDialog, UpdateNotice, useSettings, useUpdater, store (Tauri Store)
  components/              shared layout (header, footer) and UI (TractionIcon, ExternalLink)
  core/                    pure logic, no UI or I/O — what the Node tests run against
    generator/             generateShift.ts, buildShift.ts, overrides.ts, types.ts
    realtime/              parser.ts, matching.ts, estimation.ts, clock.ts, types.ts
    shifts/                shiftId.ts (shift links), progress.ts (saved progress)
  data/                    routes.json (scraped), route-overrides.ts (corrections), index.ts
  theme/                   MUI theme and colours
src-tauri/                 native backend (Rust)
  src/commands/            roblox.rs, settings.rs, app.rs — the Tauri commands
  src/realtime/            log_discovery.rs, log_watcher.rs, process.rs
  src/state.rs, lib.rs     shared state, plugins and command registration
  capabilities/            what the window may call
  tauri.conf.json          app, bundle and updater config
scripts/                   scrape.mjs, package-data.mjs, release.mjs
tests/                     unit/ and integration/ (Node), e2e/ (Playwright, with a Tauri IPC mock)
```

Not affiliated with SCR or Roblox.
