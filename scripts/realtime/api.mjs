// The real-time companion's HTTP surface (/api/rt/*), shared between the Vite
// dev-server plugin (same origin, `npm run dev`) and the standalone companion
// server (server.mjs) that a deployed frontend calls cross-origin.
//
//   GET  /api/rt/status    -> { phase, logFile, logDirs, userId, inGame, stale, lastLineAt, error }
//   POST /api/rt/start     -> start tailing the Roblox log (idempotent)
//   POST /api/rt/stop      -> stop tailing
//   GET  /api/rt/feed      -> { status, feed }: every train's journey + the
//                             station boards near the player (roblox-log.mjs)
//
// The data source is the Roblox client log on THIS machine (the SCR Hub site
// it used to scrape shut down in October 2026), so the companion has to run
// on the PC where the game runs.

// Browsers only stop a disallowed origin from *reading* the response — the
// request itself still runs — so disallowed origins are rejected outright
// (the feed is the player's live position). Localhost (any port) is always
// allowed; *.vercel.app covers the deployed frontend unless an explicit
// allowOrigins list replaces it.
const LOCAL_ORIGINS = [
  /^https?:\/\/localhost(:\d+)?$/i,
  /^https?:\/\/127\.0\.0\.1(:\d+)?$/i,
];
const VERCEL_ORIGIN = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/i;

import { createLogWatcher, defaultLogDirs } from "./roblox-log.mjs";

export function createRtApi({ logDirs, allowOrigins } = {}) {
  const watcher = createLogWatcher({ dirs: logDirs ?? defaultLogDirs() });

  const originAllowed = (origin) =>
    LOCAL_ORIGINS.some((re) => re.test(origin)) ||
    (allowOrigins ? allowOrigins.includes(origin) : VERCEL_ORIGIN.test(origin));

  const json = (res, status, body) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(body));
  };

  return {
    /** Handles /api/rt/* requests; false = not ours (caller should 404/next). */
    async handle(req, res) {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!url.pathname.startsWith("/api/rt/")) return false;

      const origin = req.headers.origin;
      if (origin) {
        if (!originAllowed(origin)) {
          json(res, 403, { error: `origin ${origin} not allowed` });
          return true;
        }
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
      }
      if (req.method === "OPTIONS") {
        // CORS preflight; Chrome adds a private-network round when a public
        // (https) page calls a localhost companion
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.setHeader(
          "Access-Control-Allow-Headers",
          req.headers["access-control-request-headers"] ?? "Content-Type",
        );
        if (req.headers["access-control-request-private-network"] === "true") {
          res.setHeader("Access-Control-Allow-Private-Network", "true");
        }
        res.setHeader("Access-Control-Max-Age", "600");
        res.statusCode = 204;
        res.end();
        return true;
      }

      try {
        if (url.pathname === "/api/rt/status" && req.method === "GET") {
          json(res, 200, watcher.getStatus());
        } else if (url.pathname === "/api/rt/start" && req.method === "POST") {
          watcher.start();
          json(res, 200, watcher.getStatus());
        } else if (url.pathname === "/api/rt/stop" && req.method === "POST") {
          watcher.stop();
          json(res, 200, watcher.getStatus());
        } else if (url.pathname === "/api/rt/feed" && req.method === "GET") {
          json(res, 200, { status: watcher.getStatus(), feed: watcher.getFeed() });
        } else {
          json(res, 404, { error: "unknown /api/rt endpoint" });
        }
      } catch (e) {
        json(res, 500, { error: e?.message ?? String(e) });
      }
      return true;
    },

    async close() {
      watcher.stop();
    },
  };
}
