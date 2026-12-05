import type { Page, Route } from "@playwright/test";

/**
 * A stand-in for the SCR Shift Helper's local API (helper/src-tauri/src/api/),
 * answering the site's requests to http://127.0.0.1:8788 inside the browser.
 * It enforces what the real helper does that the site depends on: the
 * pairing token (401 without it) and CORS for the page's origin.
 *
 *   const helper = await mockHelper(page, { lines: [...] });
 *   helper.lines.push(...);       // new log lines; the site picks them up
 *   helper.status.logFile = null; // change what the watcher reports
 *
 * The event stream answers with the current status and ends, so the site
 * reconnects about once a second and re-reads /api/lines each time.
 */
export const HELPER = "http://127.0.0.1:8788";
export const TOKEN = "ab".repeat(32);

export interface MockOptions {
  /** relevant Roblox log lines already read */
  lines?: string[];
  /** the site has the pairing token (default true) */
  paired?: boolean;
  /** the helper is running (default true) */
  running?: boolean;
}

export interface HelperMock {
  lines: string[];
  running: boolean;
  status: {
    watching: boolean;
    logFile: string | null;
    logDirs: string[];
    mtimeMs: number | null;
    roblox: boolean | null;
    error: string | null;
    generation: number;
    inScr: boolean;
  };
  settings: { logDir: string | null; checkUpdates: boolean };
  /** "METHOD /path" of every request that got past the token check */
  calls: string[];
}

export async function mockHelper(page: Page, opts: MockOptions = {}): Promise<HelperMock> {
  const mock: HelperMock = {
    lines: [...(opts.lines ?? [])],
    running: opts.running ?? true,
    status: {
      watching: true,
      logFile: "/logs/0.701_Player_last.log",
      logDirs: ["/logs"],
      mtimeMs: Date.now(),
      roblox: true,
      error: null,
      generation: 1,
      inScr: true,
    },
    settings: { logDir: null, checkUpdates: true },
    calls: [],
  };

  if (opts.paired ?? true) {
    await page.addInitScript((t) => localStorage.setItem("scrshift:helperToken", JSON.stringify(t)), TOKEN);
  }

  await page.route(`${HELPER}/**`, async (route: Route) => {
    if (!mock.running) return route.abort("connectionrefused");
    const req = route.request();
    const origin = req.headers()["origin"] ?? "";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET, POST, PUT",
      "Access-Control-Allow-Headers": "authorization, content-type",
    };
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });

    const path = new URL(req.url()).pathname;
    const authorized = req.headers()["authorization"] === `Bearer ${TOKEN}`;
    if (path === "/api/health") {
      return json({ name: "scrshift-helper", version: "5.0.0", api: 1, authorized });
    }
    if (!authorized) return json({ error: "not paired with this helper" }, 401);
    mock.calls.push(`${req.method()} ${path}`);
    mock.status.mtimeMs = Date.now();

    switch (`${req.method()} ${path}`) {
      case "GET /api/status":
        return json(mock.status);
      case "GET /api/lines":
        return json({
          generation: mock.status.generation,
          logFile: mock.status.logFile,
          from: 0,
          lines: mock.lines,
        });
      case "GET /api/events":
        return route.fulfill({
          status: 200,
          headers: { ...cors, "Cache-Control": "no-store" },
          contentType: "text/event-stream",
          body: `event: status\ndata: ${JSON.stringify(mock.status)}\n\n`,
        });
      case "GET /api/info":
        return json({
          name: "SCR Shift Helper",
          version: "5.0.0",
          os: "linux",
          arch: "x86_64",
          defaultLogDirs: ["/logs"],
          settings: mock.settings,
          update: {
            current: "5.0.0",
            available: null,
            checking: false,
            installing: false,
            error: null,
            checkedAtMs: null,
          },
        });
      case "PUT /api/settings":
        mock.settings = req.postDataJSON() as HelperMock["settings"];
        return json(mock.settings);
      case "POST /api/open-log-folder":
        return route.fulfill({ status: 204, headers: cors });
      default:
        return json({ error: "unknown endpoint" }, 404);
    }
  });
  return mock;
}
