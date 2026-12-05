import { isTauri } from "@tauri-apps/api/core";
import { LazyStore } from "@tauri-apps/plugin-store";

/**
 * Small persistent key-value storage for the frontend: the Tauri Store
 * (`app-data.json` in the app's data folder) in the desktop app, localStorage
 * in a plain browser. Everything is read once at start-up (`initStore`, before
 * the first render) so reads afterwards are synchronous; writes update the
 * cache at once and reach the disk in the background.
 */

const FILE = "app-data.json";
/** localStorage keys are prefixed so they don't clash with anything else */
const LOCAL_PREFIX = "scrshift:";

const cache = new Map<string, unknown>();
let store: LazyStore | null = null;

export async function initStore(): Promise<void> {
  if (isTauri()) {
    store = new LazyStore(FILE, { defaults: {}, autoSave: 200 });
    try {
      for (const [key, value] of await store.entries<unknown>()) cache.set(key, value);
    } catch (e) {
      console.warn("couldn't read saved data, starting fresh:", e);
    }
    return;
  }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(LOCAL_PREFIX)) continue;
      cache.set(key.slice(LOCAL_PREFIX.length), JSON.parse(localStorage.getItem(key) ?? "null"));
    }
  } catch {
    // storage blocked (private mode) or a value that isn't JSON: start empty
  }
}

export function readValue(key: string): unknown {
  return cache.get(key);
}

export function writeValue(key: string, value: unknown): void {
  cache.set(key, value);
  if (store) {
    store.set(key, value).catch((e: unknown) => console.warn(`couldn't save ${key}:`, e));
    return;
  }
  try {
    localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(value));
  } catch {
    // storage full or blocked: it just won't survive a reload
  }
}
