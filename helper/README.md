# SCR Shift Helper

The desktop companion of the [SCR Virtual Shift Generator](https://scrshift2.vercel.app). A website
can't read files on your PC, so this small tray app does: it follows the newest Roblox client log and
serves the lines real-time mode needs to the website, over a local API that only that website can
use once you've connected it.

**Using it:** install it from the [latest release](https://github.com/maksimts-kool/scrshift2/releases/latest),
start it (it sits in the tray), then pick **Connect website to this helper** from the tray menu. The
site opens in real-time mode and remembers the connection. Play SCR on the same PC.

## Build and run

From the repository root (`npm ci` once; Rust and the Tauri prerequisites, see the main README):

```bash
npm run helper          # development build, tray icon, API on 127.0.0.1:8788
npm run helper:build    # installers in helper/src-tauri/target/release/bundle/
npm run test:helper     # cargo test
```

With `npm run dev` the site at http://localhost:5173 talks to a debug helper (debug builds allow
that origin). For anything else, set the environment when starting the helper:

| Variable | |
| --- | --- |
| `SCRSHIFT_SITE_URL` | the site the tray opens (and allows), e.g. a preview deployment |
| `SCRSHIFT_ALLOWED_ORIGINS` | more allowed origins, comma-separated, exact (`https://host[:port]`) |
| `SCRSHIFT_PORT` | API port (default 8788; the site's `VITE_HELPER_URL` must match) |
| `RT_LOG_DIR` | Roblox log folder, replacing the platform default |
| `RUST_LOG` | log filter for `tracing` (default `info`) |

## API

Every request needs `Host: 127.0.0.1:<port>` (or `localhost`) and an allowed `Origin`; every route
but `/api/health` also needs `Authorization: Bearer <token>`. See
[src-tauri/src/api/security.rs](src-tauri/src/api/security.rs) for why, and
[src-tauri/src/api/routes.rs](src-tauri/src/api/routes.rs) for the routes:

| Route | |
| --- | --- |
| `GET /api/health` | `{ name, version, api, authorized }` |
| `GET /api/info` | version, platform, default log folders, settings, update state |
| `PUT /api/settings` | `{ logDir, checkUpdates }` |
| `GET /api/status` | the log watcher's status |
| `GET /api/lines` | every relevant line of the current log so far |
| `GET /api/events` | server-sent events: `status`, `lines`, `lagged` |
| `POST /api/open-log-folder` | show the Roblox log folder |
| `POST /api/update/check` | look for a newer helper |
| `POST /api/update/install` | install it and restart |

Files: `helper.json` (settings and pairing token, user-only) in the app's config folder, `helper.log`
in its log folder. Identifier `io.github.maksimts-kool.scrshift2.helper`.
