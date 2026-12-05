# SCR Virtual Shift Generator

Fan-made web app for [Stepford County Railway](https://www.roblox.com/games/698448796/) on Roblox. It builds a realistic driver **shift**: a random first route, then at each terminus the train reverses and continues on a real route that departs from that station, and so on. Route data (100 active routes, calling points, timings, operator colors) is scraped from the [SCR Unofficial Wiki](https://scr.fandom.com/wiki/List_of_Routes).

Built with React + Vite + TypeScript + Material UI.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app at http://localhost:5173 (includes the real-time companion) |
| `npm run rt` | Standalone real-time companion for the deployed site (see below) |
| `npm run package:companion` | Build the portable companion for non-dev users (`-- windows linux` for both; default: this OS) |
| `npm run release` | Build both companion archives and publish them as a GitHub release (see below) |
| `npm run build` | Type-check and build for production (`dist/`) |
| `npm run scrape` | Refresh `src/data/routes.json` from the wiki (run after game updates) |
| `npm test` | Simulate 1000 shifts + unit-test the real-time and simulate logic |
| `npm run test:rt` | Just the real-time matching/estimation tests |
| `npm run test:sim` | Just the simulate-mode clock/delay tests |
| `npm run test:log` | Just the Roblox-log parser + train-picking tests |

## How shifts work

- A shift stays within **one operator** (like the real game); pick one or hit Random.
- Length is a target **duration** or a number of **legs**.
- Optionally pin the **sign-on station**; otherwise the shift starts anywhere on the operator's network.
- Next leg must depart from the terminus where the previous leg ended. The same route is only run back when nothing else leaves the station (dead-end termini).
- **One train for the whole shift**: every leg is restricted to routes the running train is allowed on (parsed from each route's `rolling_stock` — some routes are exclusive to certain classes or bar longer/double variants). The driver signs off if no onward route fits the train.
- **Turnaround** between legs is an adjustable layover (0–10 min). It's realism flavor, not a game rule — SCR has no enforced turnaround; drivers terminate and take up the next service almost immediately.
- Each leg shows every calling point with clock times, taken from the wiki's per-station cumulative timings. The start time can be re-timed on the result without regenerating the route.

## Simulate mode

For anyone who can't run the real-time companion — on a phone or another
device than the one playing — the **Simulate** mode replays the generated shift against the real
clock from the chosen start time, reading nothing from the game. A station
shows as *arrived* during its scheduled minute and turns *passed* once that
minute is over. Colours mirror real time except green: passed is blue,
running late is orange, but upcoming stays **grey**, because nothing is
actually live. The delay buttons are event-sourced
([src/lib/simulate.ts](src/lib/simulate.ts)): each click is stamped with the
minute it happened and only moves stations still in the future, so times
behind you never rewrite, and the total is clamped at on-time (a sim can fall
behind but never run early). Simulate runs on the player's local clock, same
as the planner's Start field.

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

**For players (no dev tools):** the same standalone companion ships as a
portable download — no login, no browser automation, no npm dependencies —
and the site's Real time banner links the right one for the visitor's OS:

- **Windows** — `SCR-Companion-v<version>-windows.zip` ([releases](https://github.com/maksimts-kool/scrshift2/releases)):
  `node.exe` + the scripts; unzip, double-click **Start Companion.bat**. It
  runs as a tray icon ([tray.ps1](scripts/realtime/tray.ps1), plain Windows
  Forms); `Start Companion (console).bat` runs it in a window for
  troubleshooting.
- **Linux** — `SCR-Companion-v<version>-linux.tar.gz` ([releases](https://github.com/maksimts-kool/scrshift2/releases)):
  the scripts + `start-companion.sh`, which runs on the system's Node.js 18+
  (`sudo dnf install nodejs` / `sudo apt install nodejs`) as a tray icon
  ([tray.py](scripts/realtime/tray.py): StatusNotifierItem over D-Bus via
  python3-gi, so KDE Plasma, Cinnamon, XFCE, GNOME with the AppIndicator
  extension). With no tray host it opens a terminal window instead. KDE
  note: the panel needs a **System Tray** widget for the icon to show.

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

It sets `COMPANION_VERSION`, runs the tests, builds
`SCR-Companion-v<version>-windows.zip` and `-linux.tar.gz` (the Windows build
works from Linux: it downloads the official `node.exe` for the running Node
version, checks it against nodejs.org's SHASUMS256.txt and caches it in
`~/.cache/scr-companion`), commits, tags `companion-v<version>`, pushes, and
publishes the release **"v<version> (Windows, Linux)"** with notes from the
commit subjects since the last release. The site's Download button asks the
GitHub API for the newest release with an archive for the visitor's OS.

## Project layout

- [`scripts/scrape.mjs`](scripts/scrape.mjs) — wiki scraper (MediaWiki API, parses the route list + each route's page)
- [`scripts/realtime/`](scripts/realtime/) — real-time companion (Roblox log tailer + announcement parser + shared API + Vite plugin + standalone server + tray front ends)
- [`src/data/routes.json`](src/data/routes.json) — bundled route snapshot (generated; date shown in the app footer)
- [`src/lib/generator.ts`](src/lib/generator.ts) — shift-chaining logic
- [`src/lib/realtime.ts`](src/lib/realtime.ts) — real-time client, picking your train from the log feed, leg matching + estimation
- [`src/lib/simulate.ts`](src/lib/simulate.ts) — simulate-mode clock states + event-sourced delay
- [`src/App.tsx`](src/App.tsx) — the whole UI
- [`scripts/test-generator.mts`](scripts/test-generator.mts), [`scripts/test-realtime.mts`](scripts/test-realtime.mts), [`scripts/test-robloxlog.mts`](scripts/test-robloxlog.mts), [`scripts/test-simulate.mts`](scripts/test-simulate.mts) — tests

Not affiliated with SCR or Roblox.
