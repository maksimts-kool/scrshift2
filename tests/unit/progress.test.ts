// Saved real-time progress (src/core/shifts/progress.ts): kept per shift id,
// newest first, capped, and only reused when the shift still has as many legs.

import {
  PROGRESS_KEEP,
  asProgressList,
  findProgress,
  withProgress,
} from "../../src/core/shifts/progress.ts";
import type { LiveShift } from "../../src/core/realtime/types.ts";

let fails = 0;
const eq = (a: unknown, b: unknown, msg: string) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    fails++;
    console.log(`FAIL: ${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
  }
};

const live = (legs: number, status: "pending" | "done" = "pending"): LiveShift => ({
  legs: Array.from({ length: legs }, () => ({ status, service: null })),
  offPlan: null,
  idleState: null,
  idleDescription: null,
});

eq(asProgressList(undefined), [], "nothing stored");
eq(asProgressList({ not: "a list" }), [], "junk stored");
eq(asProgressList([{ id: "1" }, null, 3, { live: {} }]).length, 1, "junk entries dropped");

let list = withProgress([], "112-037r", live(2, "done"));
eq(findProgress(list, "112-037r", 2)?.legs[0].status, "done", "saved and found");
eq(findProgress(list, "112-037r", 3), null, "leg count changed: not reused");
eq(findProgress(list, "999", 2), null, "other shift");

list = withProgress(list, "001", live(1));
eq(list.map((e) => e.id), ["001", "112-037r"], "newest first");
list = withProgress(list, "112-037r", live(2));
eq(list.map((e) => e.id), ["112-037r", "001"], "updating moves it to the front");
list = withProgress(list, "112-037r", null);
eq(list.map((e) => e.id), ["001"], "null forgets it");

for (let i = 0; i < PROGRESS_KEEP + 5; i++) list = withProgress(list, String(i), live(1));
eq(list.length, PROGRESS_KEEP, "capped");
eq(list[0].id, String(PROGRESS_KEEP + 4), "keeps the most recent");

if (fails) {
  console.log(`progress: ${fails} failure(s)`);
  process.exit(1);
}
console.log("progress: all assertions passed");
