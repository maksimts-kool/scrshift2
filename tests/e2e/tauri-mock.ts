import type { Page } from "@playwright/test";

/**
 * A stand-in for the desktop app's native side, installed into the page
 * before it loads: answers the app's Tauri commands (src-tauri/src/commands)
 * and the plugin calls the frontend makes, and lets a test emit events.
 *
 *   await mockTauri(page, { lines: [...] });
 *   await emitTauri(page, "rt:lines", { generation: 1, from: 2, lines: [...] });
 */
export interface MockOptions {
  /** relevant Roblox log lines already read when real time starts */
  lines?: string[];
}

export async function mockTauri(page: Page, opts: MockOptions = {}): Promise<void> {
  await page.addInitScript((initial: string[]) => {
    const w = window as unknown as Record<string, unknown>;
    const callbacks = new Map<number, (payload: unknown) => void>();
    const listeners = new Map<string, number[]>();
    let nextId = 1;
    const lines = [...initial];
    const watcher = () => ({
      watching: true,
      logFile: "/logs/0.701_Player_last.log",
      logDirs: ["/logs"],
      mtimeMs: Date.now(),
      roblox: true,
      error: null,
      generation: 1,
    });
    const settings = { logDir: null, checkUpdates: false, theme: "light" };

    w.isTauri = true;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener(event: string, id: number) {
        listeners.set(event, (listeners.get(event) ?? []).filter((x) => x !== id));
      },
    };
    w.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { windowLabel: "main", label: "main" },
      },
      transformCallback(cb: (payload: unknown) => void) {
        const id = nextId++;
        callbacks.set(id, cb);
        return id;
      },
      async invoke(cmd: string, args: Record<string, unknown> = {}) {
        switch (cmd) {
          case "get_settings":
            return settings;
          case "save_settings":
            return args.settings;
          case "app_info":
            return {
              name: "SCR Shift Generator",
              version: "3.0.0",
              os: "linux",
              arch: "x86_64",
              defaultLogDirs: ["/logs"],
            };
          case "rt_start":
          case "rt_status":
            return watcher();
          case "rt_stop":
            return null;
          case "rt_lines":
            return { generation: 1, logFile: watcher().logFile, from: 0, lines };
          case "plugin:event|listen": {
            const event = args.event as string;
            listeners.set(event, [...(listeners.get(event) ?? []), args.handler as number]);
            return args.handler;
          }
          case "plugin:event|unlisten":
            return null;
          case "plugin:store|load":
            return 1;
          case "plugin:store|entries":
            return [];
          case "plugin:store|set":
          case "plugin:store|save":
            return null;
          default:
            throw new Error(`mock: no command ${cmd}`);
        }
      },
    };
    w.__mockEmit = (event: string, payload: unknown) => {
      if (event === "rt:lines") lines.push(...((payload as { lines: string[] }).lines ?? []));
      for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, id, payload });
    };
  }, opts.lines ?? []);
}

export async function emitTauri(page: Page, event: string, payload: unknown): Promise<void> {
  await page.evaluate(
    ([e, p]) => (window as unknown as { __mockEmit: (e: string, p: unknown) => void }).__mockEmit(e, p),
    [event, payload] as const,
  );
}
