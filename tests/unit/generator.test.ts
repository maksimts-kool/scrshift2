// Sanity-checks the shift generator against the scraped data: run with
// `npm run test:unit`. Simulates shifts for every operator in both modes and asserts
// the chaining invariants hold.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateShift } from "../../src/core/generator/generateShift.ts";
import { TURNAROUND_MIN } from "../../src/core/generator/buildShift.ts";
import type { RoutesData } from "../../src/core/generator/types.ts";
import { parseShiftId, shiftFromId, shiftId } from "../../src/core/shifts/shiftId.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const data: RoutesData = JSON.parse(
  readFileSync(join(root, "src", "data", "routes.json"), "utf8"),
);

let fails = 0;
let backtracks = 0;
let legsTotal = 0;
let signOffs = 0;
const assert = (cond: boolean, msg: string) => {
  if (!cond) {
    fails++;
    console.log("FAIL:", msg);
  }
};

for (let i = 0; i < 1000; i++) {
  const op = data.operators[i % data.operators.length].name;
  const mode = i % 2 ? ("legs" as const) : ("minutes" as const);
  const target = mode === "legs" ? 2 + (i % 10) : 30 + (i % 8) * 30;
  const s = generateShift(data, { operator: op, mode, target });
  assert(s !== null && s.legs.length > 0, `${op} empty shift`);
  if (!s) continue;
  legsTotal += s.legs.length;
  // A shift may sign off early when no onward route fits the running train, so
  // it can be shorter than the target — but never longer.
  if (mode === "legs") {
    assert(s.legs.length <= target, `${op} wanted <=${target} legs got ${s.legs.length}`);
    if (s.legs.length < target) signOffs++;
  } else if (s.totalMin < target) {
    signOffs++;
  }
  // One train must be legal on every leg of the shift.
  assert(s.train !== null, `${op} shift has no train`);
  const common = s.legs.reduce<Set<string> | null>((acc, l) => {
    const set = new Set(l.route.allowedTrains);
    return acc === null ? set : new Set([...acc].filter((x) => set.has(x)));
  }, null)!;
  assert(common.size === s.trainOptions, `${op} trainOptions ${s.trainOptions} != ${common.size}`);
  assert(
    s.train !== null && common.has(s.train),
    `${op} chosen train ${s.train} not legal on every leg`,
  );
  let clock = 0;
  for (let j = 0; j < s.legs.length; j++) {
    const leg = s.legs[j];
    assert(leg.route.operator === op, `${op} leg ${j} wrong operator ${leg.route.operator}`);
    assert(
      leg.calls[0].name === leg.from && leg.calls.at(-1)!.name === leg.to,
      `${leg.route.code} calls don't match from/to`,
    );
    assert(
      leg.calls.every((c, k) => k === 0 || c.minutesIntoLeg >= leg.calls[k - 1].minutesIntoLeg),
      `${leg.route.code} non-monotonic call times`,
    );
    assert(leg.durationMin > 0, `${leg.route.code} zero duration`);
    if (j > 0) {
      assert(
        leg.from === s.legs[j - 1].to,
        `leg ${j} starts at ${leg.from} but previous ended at ${s.legs[j - 1].to}`,
      );
      clock += TURNAROUND_MIN;
      if (leg.route.code === s.legs[j - 1].route.code) backtracks++;
    }
    assert(leg.departOffsetMin === clock, `leg ${j} departs ${leg.departOffsetMin} expected ${clock}`);
    clock += leg.durationMin;
  }
  assert(clock === s.totalMin, `totalMin ${s.totalMin} != computed ${clock}`);
}

// A pinned train (opts.train) must be legal on every leg of the shift and stay
// in the roster — the pre-generate "Your train" picker relies on this.
let pinned = 0;
let pinnedEmpty = 0;
for (const t of data.trains) {
  for (const opName of t.operators) {
    const s = generateShift(data, { operator: opName, mode: "legs", target: 6, train: t.name });
    if (!s) {
      pinnedEmpty++;
      continue;
    }
    pinned++;
    assert(s.train === t.name, `${opName}/${t.name}: shift.train is ${s.train}`);
    assert(s.trainRoster.includes(t.name), `${opName}/${t.name}: roster missing pinned train`);
    assert(
      s.legs.every((l) => l.route.allowedTrains.includes(t.name)),
      `${opName}/${t.name}: a leg can't be worked by the pinned train`,
    );
  }
}

// Shift links: /realtime/<id> must rebuild exactly the generated shift.
let links = 0;
for (let i = 0; i < 500; i++) {
  const op = data.operators[i % data.operators.length].name;
  const s = generateShift(data, { operator: op, mode: "legs", target: 1 + (i % 12) });
  if (!s) continue;
  links++;
  const id = shiftId(s);
  const back = shiftFromId(data, id, s.train);
  assert(back != null, `link ${id} did not rebuild`);
  if (!back) continue;
  assert(shiftId(back) === id, `link ${id} rebuilt as ${shiftId(back)}`);
  assert(JSON.stringify(back) === JSON.stringify(s), `link ${id} rebuilt a different shift`);
}
// malformed or broken chains are refused rather than half-built
assert(parseShiftId("112-x") === null, "parseShiftId accepted junk");
assert(shiftFromId(data, "999", null) === null, "unknown route accepted");
{
  const s = generateShift(data, { operator: data.operators[0].name, mode: "legs", target: 3 });
  if (s && s.legs.length > 1) {
    const flipped = shiftId(s).split("-").map((p, i) => (i === 1 ? (p.endsWith("r") ? p.slice(0, -1) : p + "r") : p));
    const b = shiftFromId(data, flipped.join("-"), null);
    // flipping a leg's direction only survives when the route is a loop
    assert(b == null || s.legs[1].from === s.legs[1].to, "broken chain accepted");
  }
}
console.log(`shift links: ${links} round-tripped`);

console.log(
  `1000 shifts, ${legsTotal} legs, ${fails} assertion failures, ` +
    `${backtracks} same-route-back legs (dead ends), ${signOffs} early sign-offs (one-train limit)`,
);
console.log(`pinned-train: ${pinned} shifts checked, ${pinnedEmpty} train/operator pairs with no route`);
if (fails > 0) process.exit(1);
