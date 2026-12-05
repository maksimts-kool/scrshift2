import type { LiveShift } from "../../../core/realtime/types";
import { asProgressList, findProgress, withProgress } from "../../../core/shifts/progress";
import { readValue, writeValue } from "../../settings/services/store";

/** stored under the key the web version used, so browser progress carries over */
const KEY = "live";

/** real-time progress saved for this shift, if any */
export function loadProgress(id: string, legs: number): LiveShift | null {
  return findProgress(asProgressList(readValue(KEY)), id, legs);
}

/** save progress (null forgets it, e.g. when the same id is generated afresh) */
export function saveProgress(id: string, live: LiveShift | null): void {
  writeValue(KEY, withProgress(asProgressList(readValue(KEY)), id, live));
}
