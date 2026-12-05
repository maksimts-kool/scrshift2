import type { LiveShift } from "../realtime/types.ts";

/**
 * Real-time progress, kept per shift id so reopening a shift picks up the legs
 * already driven. Pure list handling: where the list is stored (the Tauri
 * Store in the desktop app, localStorage in a browser) is up to the caller.
 */

/** how many shifts' progress to keep (most recent first) */
export const PROGRESS_KEEP = 10;

export interface StoredProgress {
  id: string;
  live: LiveShift;
}

/** a stored value read back as a progress list, whatever shape it arrives in */
export function asProgressList(value: unknown): StoredProgress[] {
  return Array.isArray(value)
    ? value.filter(
        (e): e is StoredProgress =>
          e != null && typeof e === "object" && typeof (e as StoredProgress).id === "string",
      )
    : [];
}

/** progress saved for this shift, if its leg count still matches */
export function findProgress(list: StoredProgress[], id: string, legs: number): LiveShift | null {
  const hit = list.find((e) => e.id === id)?.live;
  return hit && Array.isArray(hit.legs) && hit.legs.length === legs ? hit : null;
}

/** the list with this shift's progress first (null forgets it), capped at PROGRESS_KEEP */
export function withProgress(
  list: StoredProgress[],
  id: string,
  live: LiveShift | null,
): StoredProgress[] {
  const rest = list.filter((e) => e.id !== id);
  return (live ? [{ id, live }, ...rest] : rest).slice(0, PROGRESS_KEEP);
}
