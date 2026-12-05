#!/usr/bin/env node
// Standalone real-time companion for a deployed (static) frontend.
//
// Run it on the PC where you play:   npm run rt
// The deployed site knocks on http://127.0.0.1:8788 when "Real time" is
// switched on and connects to this process, which tails the Roblox client
// log on this PC (see roblox-log.mjs) — no login, no browser.
//
// Env:
//   RT_PORT          port to listen on (default 8788 — the frontend probes
//                    this exact port, so only change it together with
//                    VITE_RT_API_BASE)
//   RT_HOST          bind address (default 127.0.0.1; keep it loopback unless
//                    you really mean to expose your SCR activity)
//   RT_ALLOW_ORIGIN  comma-separated allowed origins; replaces the default
//                    https://*.vercel.app wildcard (localhost always works)
//   RT_LOG_DIR       Roblox log folder, when it isn't in the usual place
//                    (Windows %LOCALAPPDATA%\Roblox\logs, macOS
//                    ~/Library/Logs/Roblox, Linux Sober's appData/logs)
//   RT_APP_LOG       where the companion writes its own log (applog.mjs)
//   RT_NO_UPDATE_CHECK=1  don't ask GitHub for newer companion releases
//
// It also ships as a portable package for non-dev users (npm run
// package:companion), started from a tray icon (tray.ps1 / tray.py).
import http from "node:http";
import { createRtApi } from "./api.mjs";
import { createAppLog } from "./applog.mjs";
import { createUpdateChecker } from "./updates.mjs";
import { COMPANION_VERSION } from "./version.mjs";

const appLog = createAppLog();
const log = appLog.log;
log(`SCR real-time companion v${COMPANION_VERSION} (Node ${process.versions.node}, ${process.platform})`);

process.on("uncaughtException", (e) => {
  log("Crashed:", e);
  process.exit(1);
});
process.on("unhandledRejection", (e) => log("Unhandled error:", e));

const updates = createUpdateChecker({ current: COMPANION_VERSION, log });
const UPDATE_EVERY_MS = 6 * 60 * 60 * 1000;

const port = Number(process.env.RT_PORT || 8788);
const host = process.env.RT_HOST || "127.0.0.1";
const allowOrigins = process.env.RT_ALLOW_ORIGIN
  ? process.env.RT_ALLOW_ORIGIN.split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean)
  : undefined;

const api = createRtApi({
  logDirs: process.env.RT_LOG_DIR ? [process.env.RT_LOG_DIR] : undefined,
  allowOrigins,
  log,
  onQuit: () => {
    log("Quit requested");
    shutdown();
  },
  info: () => ({ version: COMPANION_VERSION, appLog: appLog.file, update: updates.get() }),
  checkUpdate: () => updates.check(),
});

function shutdown() {
  log("Shutting down");
  server.close();
  void api.close().finally(() => process.exit(0));
}

const server = http.createServer((req, res) => {
  void api.handle(req, res).then(
    (handled) => {
      if (!handled) {
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain");
        res.end("scrshift2 real-time companion — endpoints live under /api/rt/");
      }
    },
    (e) => {
      res.statusCode = 500;
      res.end(String(e?.message ?? e));
    },
  );
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    log(`Port ${port} is already in use — the companion is probably running`);
    log("in another window already. This one can be closed.");
  } else {
    log(`Could not start: ${e.message ?? e}`);
  }
  process.exitCode = 1;
});

server.listen(port, host, () => {
  if (appLog.open()) log(`App log: ${appLog.file}`);
  log(`Listening on http://${host}:${port}`);
  console.log(`Open the site and switch "Real time" on — it connects by itself.`);
  console.log("It reads the Roblox log on this PC, so play SCR on this PC too.");
  console.log("Keep this window open while you play. Closing it stops real time.");
  if (!process.env.RT_NO_UPDATE_CHECK) {
    void updates.check();
    setInterval(() => void updates.check(), UPDATE_EVERY_MS).unref();
  }
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    log(`Got ${sig}`);
    shutdown();
  });
}
