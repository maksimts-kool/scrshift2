/**
 * Small persistent key-value storage for the website, in localStorage.
 * Everything is read once at start-up (`initStore`, before the first render)
 * so reads afterwards are synchronous; writes update the cache and storage.
 */

/** localStorage keys are prefixed so they don't clash with anything else */
const LOCAL_PREFIX = "scrshift:";

const cache = new Map<string, unknown>();

export function initStore(): void {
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
  try {
    localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(value));
  } catch {
    // storage full or blocked: it just won't survive a reload
  }
}
