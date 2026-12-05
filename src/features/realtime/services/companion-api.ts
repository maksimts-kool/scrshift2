import type { LogLines, WatcherStatus } from "../../../core/realtime/types";

/**
 * The SCR Shift Helper's local API (helper/src-tauri/src/api/). A website
 * can't read files on the player's PC, so the helper, a small tray app,
 * follows the Roblox log there and serves it on http://127.0.0.1:8788.
 *
 * The helper only answers this site's origin, and every call but
 * /api/health needs the pairing token: the helper's tray menu ("Connect
 * website to this helper") opens the site with `#pair=<token>`, which
 * consumePairingFragment() stores and strips from the address.
 */

export const HELPER_URL = (import.meta.env.VITE_HELPER_URL ?? "http://127.0.0.1:8788").replace(
  /\/+$/,
  "",
);
/** the API version this site speaks (helper `api::API_VERSION`) */
export const HELPER_API_VERSION = 1;
export const HELPER_DOWNLOAD_URL = "https://github.com/maksimts-kool/scrshift2/releases/latest";

/** localStorage, not the in-memory store: a token saved in another tab counts at once */
const TOKEN_KEY = "scrshift:helperToken";
const TOKEN_RE = /^[0-9a-f]{64}$/;
const TIMEOUT_MS = 5000;

export interface HelperHealth {
  name: string;
  version: string;
  api: number;
  /** our token was accepted */
  authorized: boolean;
}

export interface HelperSettings {
  /** Roblox log folder; null = the platform default */
  logDir: string | null;
  /** the helper looks for its own updates */
  checkUpdates: boolean;
}

export interface HelperUpdate {
  current: string;
  available: string | null;
  checking: boolean;
  installing: boolean;
  error: string | null;
  checkedAtMs: number | null;
}

export interface HelperInfo {
  name: string;
  version: string;
  os: string;
  arch: string;
  /** where Roblox logs are looked for unless logDir says otherwise */
  defaultLogDirs: string[];
  settings: HelperSettings;
  update: HelperUpdate;
}

/**
 * A version as releases are named: MAJOR.MINOR ("5.0"). The helper and its
 * update feed carry it as MAJOR.MINOR.0 because Tauri needs three parts.
 */
export function shortVersion(v: string): string {
  return v.replace(/^v/, "").replace(/^(\d+\.\d+)\.0$/, "$1");
}

/** why a call failed: helper not reachable, not paired, or it answered with an error */
export class HelperError extends Error {
  readonly kind: "offline" | "unpaired" | "http";
  constructor(kind: HelperError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

export function helperToken(): string | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? "null");
    return typeof t === "string" && TOKEN_RE.test(t) ? t : null;
  } catch {
    return null;
  }
}

function setHelperToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage blocked: pairing won't survive a reload
  }
}

/**
 * Takes a pairing token from the address (`#pair=<token>`, put there by the
 * helper's tray menu), keeps it and removes it from the address and history.
 * Call before the first render. True when a token was found.
 */
export function consumePairingFragment(): boolean {
  const m = /^#pair=([0-9a-f]{64})$/.exec(window.location.hash);
  if (!m) return false;
  setHelperToken(m[1]);
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, "", pathname + search);
  return true;
}

function headers(json: boolean): HeadersInit {
  const h: Record<string, string> = {};
  const token = helperToken();
  if (token) h.Authorization = `Bearer ${token}`;
  if (json) h["Content-Type"] = "application/json";
  return h;
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(HELPER_URL + path, {
      method,
      headers: headers(body !== undefined),
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new HelperError("offline", "the SCR Shift Helper isn't running");
  }
  if (res.status === 401) throw new HelperError("unpaired", "this site isn't connected to the helper");
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new HelperError("http", err?.error ?? `the helper answered ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Is a helper running, and does it accept our token? null = not reachable. */
export async function probeHelper(): Promise<HelperHealth | null> {
  try {
    return await call<HelperHealth>("/api/health");
  } catch (e) {
    if (e instanceof HelperError && e.kind === "offline") return null;
    throw e;
  }
}

export const helperStatus = () => call<WatcherStatus>("/api/status");
/** every relevant line read from the current log so far */
export const helperLines = () => call<LogLines>("/api/lines");
export const helperInfo = () => call<HelperInfo>("/api/info");
export const saveHelperSettings = (s: HelperSettings) => call<HelperSettings>("/api/settings", "PUT", s);
/** show the Roblox log folder on the player's PC */
export const openLogFolder = () => call<void>("/api/open-log-folder", "POST");
export const checkHelperUpdate = () => call<HelperUpdate>("/api/update/check", "POST");
export const installHelperUpdate = () => call<HelperUpdate>("/api/update/install", "POST");

export interface HelperEvents {
  onStatus: (st: WatcherStatus) => void;
  onLines: (batch: LogLines) => void;
  /** events were dropped: re-read /api/lines */
  onLagged: () => void;
  /** the stream ended or failed (not called after unsubscribing) */
  onClose: (e: HelperError) => void;
}

/**
 * The helper's event stream (server-sent events), read with fetch because
 * EventSource can't send the Authorization header. Returns an unsubscribe.
 */
export function subscribeHelper(on: HelperEvents): () => void {
  const abort = new AbortController();
  const dispatch = (event: string, data: string) => {
    try {
      if (event === "status") on.onStatus(JSON.parse(data) as WatcherStatus);
      else if (event === "lines") on.onLines(JSON.parse(data) as LogLines);
      else if (event === "lagged") on.onLagged();
    } catch (e) {
      console.warn("bad helper event:", e);
    }
  };
  void (async () => {
    let res: Response;
    try {
      res = await fetch(`${HELPER_URL}/api/events`, {
        headers: headers(false),
        cache: "no-store",
        credentials: "omit",
        signal: abort.signal,
      });
    } catch {
      if (!abort.signal.aborted) on.onClose(new HelperError("offline", "lost the helper"));
      return;
    }
    if (res.status === 401) return on.onClose(new HelperError("unpaired", "not connected"));
    if (!res.ok || !res.body) return on.onClose(new HelperError("http", `the helper answered ${res.status}`));
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value.replace(/\r\n?/g, "\n");
        let end: number;
        while ((end = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, end);
          buf = buf.slice(end + 2);
          let event = "message";
          const data: string[] = [];
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
          }
          if (data.length) dispatch(event, data.join("\n"));
        }
      }
    } catch {
      // aborted or the connection dropped
    }
    if (!abort.signal.aborted) on.onClose(new HelperError("offline", "the helper closed the connection"));
  })();
  return () => abort.abort();
}
