# SCR Virtual Shift Generator

Fan-made website for [Stepford County Railway](https://www.roblox.com/games/698448796/) on Roblox. It builds a realistic driver **shift**: a random first route, then at each terminus the train reverses and continues on a real route that departs from that station, and so on. Route data (100+ active routes, calling points, timings, operator colours) is scraped from the [SCR Unofficial Wiki](https://scr.fandom.com/wiki/List_of_Routes). In **Real time** mode it follows your actual driving from the Roblox client log and lays it over the shift.

The planner runs in any browser. Real time also needs the **SCR Shift Helper**, a tray app for
Windows, Linux and macOS that reads the Roblox log on the PC you play on.

## Stack

The project has two parts: the **website** (planner and real-time UI, deployed on Vercel) and the
**SCR Shift Helper** ([helper/](helper/)), a small tray app that reads the Roblox log on the
player's PC and serves it to the website over a local, paired HTTP API.

| Component | Technology |
| --- | --- |
| Website | React 19 + TypeScript 6, Vite 8, MUI 9, on Vercel |
| Desktop runtime | Tauri 2 (tray-only, no window) |
| Backend | Rust |
| Local API | Axum + Tokio, on `127.0.0.1:8788` |
| File monitoring | `notify` (plus a 1-second polling fallback) |
| Process detection | `sysinfo` |
| Serialization | Serde |
| Logging | `tracing` |
| System tray | Tauri Tray API |
| Updates | Tauri Updater |
| Testing | Node tests + Rust tests + Playwright |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Website at http://localhost:5173 (real time works with a running helper) |
| `npm run build` | Type-check and build the website (`dist/`) |
| `npm run helper` | Run the helper in development (tray icon, API on 127.0.0.1:8788) |
| `npm run helper:build` | Build helper installers for this OS into `helper/src-tauri/target/release/bundle/` |
| `npm test` | Node tests + helper (Rust) tests |
| `npm run test:unit` | Generator, real-time logic and log-parser tests (Node) |
| `npm run test:helper` | Helper tests: log discovery, watcher, API security and routes, settings |
| `npm run test:e2e` | Playwright UI tests against a mocked helper (`npx playwright install chromium` once) |
| `npm run lint` / `npm run typecheck` | oxlint / `tsc -b` |
| `npm run scrape` | Refresh `src/data/routes.json` from the wiki, then check it |
| `npm run package:data` | Check the bundled route data and its corrections |
| `npm run release` | Version, tag and push a helper release; CI builds and publishes it (see below) |

**First-time setup:** Node.js 24+. For the helper also Rust (stable, via [rustup](https://rustup.rs))
and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. On Fedora:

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
Reloading restores the shift, and its real-time progress is saved per shift id (the last 10) in
`localStorage`.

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

1. **Helper** ([helper/src-tauri/src/roblox/](helper/src-tauri/src/roblox/)) — finds the newest Roblox
   player log ([discovery.rs](helper/src-tauri/src/roblox/discovery.rs)), follows it as Roblox writes
   ([watcher.rs](helper/src-tauri/src/roblox/watcher.rs): `notify` change events plus a 1-second
   polling fallback, switching when Roblox opens a newer log), keeps the relevant lines
   ([parser.rs](helper/src-tauri/src/roblox/parser.rs)) and checks whether the Roblox client is
   running ([process.rs](helper/src-tauri/src/roblox/process.rs), `sysinfo`).
2. **Local API** ([helper/src-tauri/src/api/](helper/src-tauri/src/api/)) — `GET /api/status`,
   `GET /api/lines`, and `GET /api/events` (server-sent `status` / `lines` events). Each batch of
   lines carries a generation (bumped on a new or rewritten log) and the position of its first line,
   so the site never applies a line twice and catches up with `/api/lines` if it missed some. The
   site's side is [companion-api.ts](src/features/realtime/services/companion-api.ts) and
   [useRealtime.ts](src/features/realtime/hooks/useRealtime.ts).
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

Where the log lives (found automatically; **Settings → Roblox log folder**, which the helper keeps, or
`RT_LOG_DIR` overrides):

| Platform | Roblox log folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Roblox\logs` |
| Linux ([Sober](https://sober.vinegarhq.org)) | `~/.var/app/org.vinegarhq.Sober/data/sober/appData/logs` |
| macOS | `~/Library/Logs/Roblox` |

The helper has to run **on the PC where you play**. The status line under the banner (and the
helper's tray menu) says what the watcher sees (*In SCR - live*, *Roblox closed*, *Roblox open, not in SCR*, *In SCR, log idle*,
*No Roblox log found*) and **Roblox logs** opens the folder.

## The helper and its security

The helper has no window: its tray menu shows what the log watcher sees and has **Open Shift
Generator**, **Connect website to this helper**, **Open Roblox log folder**, **Check for updates**,
**Disconnect paired websites** and **Quit**. Its API hands out the player's live position and can
change where logs are read from, so every request has to clear all of this
([security.rs](helper/src-tauri/src/api/security.rs)):

- **Loopback only.** It binds `127.0.0.1:8788`; there is no option to bind anything else.
- **Host header** must be `127.0.0.1:8788` or `localhost:8788`, which defeats DNS rebinding.
- **Strict Origin.** The `Origin` header must be present and exactly match an allowed origin:
  `https://scrshift2.vercel.app`, plus `http://localhost:5173` / `http://127.0.0.1:5173` in debug
  builds and anything listed in `SCRSHIFT_ALLOWED_ORIGINS`. No wildcards; a missing or `null` Origin
  is refused. The check runs before any handler, so a refused request has no effect (CORS on its own
  only stops a page from *reading* the answer).
- **Pairing token, not CORS, is the authentication.** Every endpoint except `/api/health` needs
  `Authorization: Bearer <token>`: 256 random bits kept in `helper.json` (readable only by the user)
  and compared in constant time. **Connect website to this helper** opens the site at
  `/realtime#pair=<token>`; the fragment never reaches a server, and the site stores the token and
  removes it from the address. **Disconnect paired websites** makes a new token. This also keeps out
  local programs and extensions, which can forge an Origin.
- **Private Network Access.** A public https page calling a loopback address gets a Chrome PNA
  preflight; the helper answers `Access-Control-Allow-Private-Network: true` only for allowed
  origins, and only allows the methods (`GET`, `POST`, `PUT`) and headers (`Authorization`,
  `Content-Type`) it uses. Newer Chrome asks the player for "local network access" permission
  instead, which the site's message mentions. Loopback counts as a secure context, so the https site
  may call `http://127.0.0.1` without mixed-content blocking in Chrome, Edge and Firefox.

The helper's settings (Roblox log folder, update checks) are in `helper.json` in its config folder
and are changed from the website's **Settings** while it's connected. The site's own setting (theme)
is in `localStorage`. The helper logs to `helper.log` in its log folder.

The helper looks for a newer version at start-up and every 6 hours (unless turned off), from the
tray, or from the site's Settings, using the Tauri Updater against
`https://github.com/maksimts-kool/scrshift2/releases/latest/download/latest.json`. An update is
downloaded, verified against the public key in [tauri.conf.json](helper/src-tauri/tauri.conf.json),
installed, and the helper restarts.

## Releasing

The website deploys on Vercel from `main`; releases are for the helper. Versions have two parts,
`MAJOR.MINOR` (`5.1`): that's the git tag (`v5.1`), the release name and what the helper shows.
Cargo and Tauri only accept three-part versions, so
[helper/src-tauri/Cargo.toml](helper/src-tauri/Cargo.toml) (which Tauri reads) carries it as
`MAJOR.MINOR.0`. With a clean `main` and `gh` signed in:

```bash
npm run release                     # package.json's version if unreleased, else next minor
npm run release -- 5.2              # a given version (or --major for the next major)
npm run release -- --notes "Fixes the log watcher on Sober"
npm run release -- --dry-run        # check and show what it would do, change nothing
```

It sets the version, checks the route data, runs the tests, commits `Release vX.Y`, tags `vX.Y`
(the tag message is the release notes: commits that touched `helper/`) and pushes. The push starts
[.github/workflows/release.yml](.github/workflows/release.yml), which builds Windows, Linux and macOS
(universal) helper installers with signed updater bundles and publishes the GitHub release with
`latest.json` once every platform is done.

**One-time signing setup** — updates must be signed:

```bash
npx tauri signer generate -w ~/.tauri/scrshift2.key
```

Put the **public** key into `plugins.updater.pubkey` in
[helper/src-tauri/tauri.conf.json](helper/src-tauri/tauri.conf.json), and add the private key
and its password as the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep the private key safe: losing it means existing installs
can't verify further updates.

## Project layout

```
src/                       Website (Vercel)
  app/                     App shell: App.tsx, router.tsx (address ↔ state), providers.tsx (settings + theme)
  features/
    planner/               ShiftGenerator, ShiftView, ShiftLeg, TrainSelector + the form hook
    realtime/              RealtimeDashboard, RealtimeBanner, CallTimeline, ConnectionStatus,
                           HelperUpdateNotice, hooks/useRealtime.ts (helper → parser → matching),
                           services/companion-api.ts (the helper's API, pairing)
    settings/              SettingsDialog, useSettings, store (localStorage)
  components/              shared layout (header, footer) and UI (TractionIcon, ExternalLink)
  core/                    pure logic, no UI or I/O — what the Node tests run against
    generator/             generateShift.ts, buildShift.ts, overrides.ts, types.ts
    realtime/              parser.ts, matching.ts, estimation.ts, clock.ts, types.ts
    shifts/                shiftId.ts (shift links), progress.ts (saved progress)
  data/                    routes.json (scraped), route-overrides.ts (corrections), index.ts
  theme/                   MUI theme and colours
helper/                    SCR Shift Helper (separate desktop companion, see helper/README.md)
  src-tauri/src/
    api/                   server.rs (Axum, 127.0.0.1), routes.rs, security.rs (Host/Origin/token/PNA)
    roblox/                discovery.rs, watcher.rs, parser.rs, process.rs
    tray.rs, updates.rs    tray menu, Tauri Updater
    state.rs, lib.rs       settings + pairing token (helper.json), start-up
  src-tauri/capabilities/  (none needed beyond core: the helper has no window)
  src-tauri/tauri.conf.json  bundle and updater config
  ui/                      placeholder page Tauri embeds
scripts/                   scrape.mjs, package-data.mjs, release.mjs
tests/                     unit/ and integration/ (Node), e2e/ (Playwright, with a mocked helper API)
```

Not affiliated with SCR or Roblox.
