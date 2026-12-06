// Tests for frontend train-picking from the companion's LogFeed
// (activityFromFeed / advanceLiveShift in src/lib/realtime.ts).
// The companion's own log parsing & folding is tested in Go (`npm run test:companion`).
// Run with `npm run test:log`.

import {
  activityFromFeed,
  advanceLiveShift,
  initialLiveShift,
  type LiveShift,
  type LogBoard,
  type LogFeed,
  type LogJourney,
  type LogTrainEvent,
} from "../src/lib/realtime.ts";
import type { Route, Shift, ShiftLeg } from "../src/types.ts";

let fails = 0;
const assert = (cond: boolean, msg: string) => {
  if (!cond) {
    fails++;
    console.log("FAIL:", msg);
  }
};
const eq = (a: unknown, b: unknown, msg: string) =>
  assert(
    JSON.stringify(a) === JSON.stringify(b),
    `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`,
  );

const P = "2026-12-03T";
const ts = (t: string, prefix = P) => `${prefix}${t}Z`;

const ME = "718996f4-31cf-4859-88fe-1215607f2549";
const OTHER = "21c4c15f-5e72-495a-aa89-a3bc0c3501cf";
const FAR = "0580656c-707c-49f7-9b4f-f24bdef4c5e2";

function mkJourney(
  trainId: string,
  events: LogTrainEvent[],
  extra: Partial<LogJourney> = {},
): LogJourney {
  const firstAt = events[0]?.at ?? ts("21:09:00.000");
  const lastAt = events.at(-1)?.at ?? firstAt;
  return {
    id: `${trainId}@${firstAt}`,
    trainId,
    destination: null,
    operator: null,
    callingAt: null,
    nextStation: null,
    terminus: null,
    events,
    firstAt,
    lastAt,
    ...extra,
  };
}

function mkBoard(
  at: string,
  station: string,
  kind: LogBoard["kind"],
  extra: Partial<LogBoard> = {},
): LogBoard {
  return {
    at,
    station,
    kind,
    platform: null,
    time: null,
    operator: null,
    destination: null,
    via: null,
    callingAt: [],
    cars: null,
    reason: null,
    raw: "",
    ...extra,
  };
}

function mkFeed(trains: LogJourney[], boards: LogBoard[], capturedAt: string, inGame = true): LogFeed {
  return {
    logFile: null,
    inGame,
    stale: false,
    placeId: 696347899,
    userId: null,
    lastLineAt: capturedAt,
    capturedAt,
    trains,
    boards,
  };
}

function mkLeg(code: string, names: string[], mins: number[]): ShiftLeg {
  const route: Route = {
    code,
    operator: "Metro",
    origin: names[0],
    destination: names[names.length - 1],
    timeMin: 5,
    timeMax: 6,
    cost: "",
    points: 50,
    xp: 100,
    calls: [],
    rollingStock: "",
    allowedTrains: [],
  };
  return {
    route,
    reversed: false,
    from: names[0],
    to: names[names.length - 1],
    departOffsetMin: 0,
    durationMin: mins[mins.length - 1],
    calls: names.map((name, i) => ({ name, minutesIntoLeg: mins[i] })),
  };
}

const shift: Shift = {
  operator: "Metro",
  train: null,
  trainOptions: 1,
  trainRoster: [],
  legs: [
    mkLeg("R095", ["Beechley", "Cadoxton", "Stepford Bay"], [0, 2, 4]),
    mkLeg("R095", ["Stepford Bay", "Cadoxton", "Beechley"], [0, 2, 4]),
  ],
  turnaroundMin: 1,
  totalMin: 9,
  totalPoints: 100,
  totalXp: 200,
};

// Real SCR session boards (Beechley -> Cadoxton -> Stepford Bay -> reversal)
const bBeechley = mkBoard(ts("21:09:38.036"), "Beechley", "departure", {
  platform: "3",
  time: "21:10",
  operator: "Metro",
  destination: "Stepford Bay",
  callingAt: ["Cadoxton", "Stepford Bay"],
  cars: 3,
});
const bCancelled = mkBoard(ts("21:10:30.000"), "Beechley", "cancelled", {
  platform: "2",
  time: "21:08",
  operator: "Metro",
  destination: "Stepford Bay",
  reason: "TraincrewUnavailable",
});
const bCadoxton = mkBoard(ts("21:13:55.680"), "Cadoxton", "departure", {
  platform: "1",
  time: "21:12",
  operator: "Metro",
  destination: "Stepford Bay",
  callingAt: ["Stepford Bay"],
  cars: 3,
});
const bBayReturn = mkBoard(ts("21:15:53.002"), "Stepford Bay", "departure", {
  platform: "2",
  time: "21:16",
  operator: "Metro",
  destination: "Beechley",
  callingAt: ["Cadoxton", "Beechley"],
  cars: 3,
});

const farJourney = mkJourney(FAR, [
  { at: ts("21:09:28.046"), kind: "approaching", station: "Coxly" },
  { at: ts("21:11:25.440"), kind: "approaching", station: "Bodin" },
]);
const otherJourney = mkJourney(
  OTHER,
  [
    { at: ts("21:11:08.809"), kind: "approaching", station: "Beechley" },
    { at: ts("21:11:53.271"), kind: "at", station: "Beechley" },
    { at: ts("21:12:34.231"), kind: "departed", station: "Beechley" },
  ],
  { destination: "Llyn-by-the-Sea", operator: "C", nextStation: "Stepford Central" },
);

{
  let live: LiveShift = initialLiveShift(shift);
  const step = (feed: LogFeed) => {
    const act = activityFromFeed(feed, shift, live);
    live = advanceLiveShift(live, shift, act);
    return act;
  };

  // before the player's train says anything, nothing fits
  eq(step(mkFeed([farJourney], [bBeechley], ts("21:09:39.036"))).state, "unknown", "waiting before the first call");
  eq(live.legs[0].status, "pending", "leg 1 pending");

  // "This is Beechley, this train is for Stepford Bay" -> live
  const meEvents: LogTrainEvent[] = [{ at: ts("21:10:22.520"), kind: "at", station: "Beechley" }];
  step(
    mkFeed(
      [farJourney, mkJourney(ME, [...meEvents], { destination: "Stepford Bay", nextStation: "Cadoxton" })],
      [bBeechley],
      ts("21:10:23.520"),
    ),
  );
  eq(live.legs[0].status, "live", "leg 1 live after the origin call");
  eq(live.legs[0].service?.trainId?.startsWith(ME), true, "locked onto the player's train");
  const origin = live.legs[0].service!.calls[0];
  eq([origin.platform, origin.scheduled, origin.state], ["3", "21:10", "current"], "origin board");

  // departs 21:11:04 against 21:10 -> one minute late; cancelled board ignored
  meEvents.push({ at: ts("21:11:04.850"), kind: "departed", station: "Beechley" });
  step(
    mkFeed(
      [
        farJourney,
        otherJourney,
        mkJourney(ME, [...meEvents], {
          destination: "Stepford Bay",
          operator: "M",
          callingAt: ["Cadoxton", "Stepford Bay"],
          nextStation: "Cadoxton",
        }),
      ],
      [bBeechley, bCancelled],
      ts("21:11:05.850"),
    ),
  );
  const dep = live.legs[0].service!.calls[0];
  eq([dep.state, dep.departed, dep.delayMin], ["passed", "21:11:04", 1], "late departure");
  eq([dep.scheduled, dep.platform, dep.notes], ["21:10", "3", []], "cancelled slot ignored");
  eq(live.legs[0].service!.calls[1].estimated, "21:13", "next stop estimated late");

  // approaching Cadoxton: not arrived yet, delay carries as estimate
  meEvents.push({ at: ts("21:13:35.942"), kind: "approaching", station: "Cadoxton" });
  step(
    mkFeed(
      [
        farJourney,
        otherJourney,
        mkJourney(ME, [...meEvents], {
          destination: "Stepford Bay",
          operator: "M",
          callingAt: ["Cadoxton", "Stepford Bay"],
          nextStation: "Cadoxton",
        }),
      ],
      [bBeechley, bCancelled],
      ts("21:13:36.942"),
    ),
  );
  const near = live.legs[0].service!.calls[1];
  eq([near.state, near.arrived, near.estimated, near.delayMin], ["current", null, "21:13", 1], "approach is not arrival");

  // at Cadoxton: its own board (21:12) wins, arrived 21:14:23 -> +2
  meEvents.push({ at: ts("21:14:23.054"), kind: "at", station: "Cadoxton" });
  step(
    mkFeed(
      [
        farJourney,
        otherJourney,
        mkJourney(ME, [...meEvents], {
          destination: "Stepford Bay",
          operator: "M",
          callingAt: ["Cadoxton", "Stepford Bay"],
          nextStation: "Stepford Bay",
        }),
      ],
      [bBeechley, bCancelled, bCadoxton],
      ts("21:14:24.054"),
    ),
  );
  const cad = live.legs[0].service!.calls[1];
  eq([cad.state, cad.platform, cad.scheduled, cad.arrived, cad.delayMin], ["current", "1", "21:12", "21:14:23", 2], "Cadoxton");

  // early approach of the terminus doesn't finish the leg
  meEvents.push({ at: ts("21:14:44.522"), kind: "approaching", station: "Stepford Bay" });
  step(
    mkFeed(
      [
        farJourney,
        otherJourney,
        mkJourney(ME, [...meEvents], {
          destination: "Stepford Bay",
          operator: "M",
          callingAt: ["Cadoxton", "Stepford Bay"],
          nextStation: "Stepford Bay",
          terminus: "Stepford Bay",
        }),
      ],
      [bBeechley, bCancelled, bCadoxton],
      ts("21:14:45.522"),
    ),
  );
  eq(live.legs[0].status, "live", "early terminus approach keeps leg live");
  eq(live.legs[0].service!.calls[1].state, "current", "still standing at Cadoxton");

  // arrival at terminus closes leg 1
  meEvents.push(
    { at: ts("21:14:59.596"), kind: "departed", station: "Cadoxton" },
    { at: ts("21:15:36.535"), kind: "at", station: "Stepford Bay" },
  );
  const meLeg1 = mkJourney(ME, [...meEvents], {
    destination: "Stepford Bay",
    operator: "M",
    callingAt: ["Cadoxton", "Stepford Bay"],
    nextStation: "Stepford Bay",
    terminus: "Stepford Bay",
  });
  step(mkFeed([farJourney, otherJourney, meLeg1], [bBeechley, bCancelled, bCadoxton], ts("21:15:37.535")));
  eq(live.legs[0].status, "done", "leg 1 done on arrival at the terminus");
  eq(live.legs[0].service!.calls[2].arrived, "21:15:36", "terminus arrival time");

  // reversal: the same train's next journey takes leg 2
  const meLeg2 = mkJourney(
    ME,
    [
      { at: ts("21:16:31.589"), kind: "approaching", station: "Cadoxton" },
      { at: ts("21:16:40.000"), kind: "departed", station: "Stepford Bay" },
    ],
    {
      destination: "Beechley",
      operator: "M",
      callingAt: ["Cadoxton", "Beechley"],
      nextStation: "Cadoxton",
    },
  );
  step(
    mkFeed(
      [farJourney, otherJourney, meLeg1, meLeg2],
      [bBeechley, bCancelled, bCadoxton, bBayReturn],
      ts("21:16:41.000"),
    ),
  );
  eq(live.legs[1].status, "live", "leg 2 live after reversing");
  eq(live.legs[1].service!.calls[0].scheduled, "21:16", "leg 2 board time");
  eq(live.legs[1].service!.calls[0].state, "passed", "left Stepford Bay");
}

{
  // a far-away train only logs approaches: even when they fit a leg's stops
  // in order, it's someone else (no destination call ever reached the log)
  const farLeg = mkLeg("R002", ["Coxly", "Bodin", "St Helens Bridge"], [0, 3, 6]);
  const far: Shift = { ...shift, legs: [farLeg] };
  const act = activityFromFeed(mkFeed([farJourney], [], ts("21:12:00.000")), far, initialLiveShift(far));
  eq(act.state, "unknown", "approach-only stranger is not the player");
}

{
  // Reversal gap (seen live, 5 Dec 2026): the player terminates leg 1 at
  // Stepford Central and takes two minutes to depart on leg 2. Meanwhile a
  // stranger heading for leg 2's terminus was heard mid-route — it must not
  // be taken for the player, whose own train is still right there.
  const P2 = "2026-12-05T";
  const STRANGER = "294ae1aa-0000-4000-8000-000000000000";
  const rev: Shift = {
    ...shift,
    legs: [
      mkLeg("R077", ["Northshore", "Leighton City", "Stepford Central"], [0, 12, 25]),
      mkLeg("R078", ["Stepford Central", "Benton", "Leighton City", "Westwyvern", "Llyn-by-the-Sea"], [0, 5, 10, 16, 21]),
    ],
  };

  const meLeg1 = mkJourney(
    ME,
    [
      { at: ts("19:30:16.000", P2), kind: "at", station: "Northshore" },
      { at: ts("19:30:50.000", P2), kind: "departed", station: "Northshore" },
      { at: ts("19:42:04.000", P2), kind: "at", station: "Leighton City" },
      { at: ts("19:42:42.000", P2), kind: "departed", station: "Leighton City" },
      { at: ts("19:55:01.000", P2), kind: "approaching", station: "Stepford Central" },
      { at: ts("19:56:12.000", P2), kind: "at", station: "Stepford Central" },
    ],
    {
      destination: "Stepford Central",
      operator: "E",
      callingAt: ["Leighton City", "Stepford Central"],
      nextStation: "Stepford Central",
      terminus: "Stepford Central",
    },
  );
  const strangerJourney = mkJourney(
    STRANGER,
    [{ at: ts("19:42:22.000", P2), kind: "at", station: "Leighton City" }],
    { destination: "Llyn-by-the-Sea", nextStation: "Westwyvern" },
  );
  const meLeg2 = mkJourney(
    ME,
    [{ at: ts("19:58:16.000", P2), kind: "departed", station: "Stepford Central" }],
    {
      destination: "Llyn-by-the-Sea",
      operator: "E",
      callingAt: ["Benton", "Leighton City", "Westwyvern", "Llyn-by-the-Sea"],
      nextStation: "Benton",
    },
  );

  let live: LiveShift = initialLiveShift(rev);
  const step = (feed: LogFeed) => {
    live = advanceLiveShift(live, rev, activityFromFeed(feed, rev, live));
  };

  step(mkFeed([meLeg1, strangerJourney], [], ts("19:56:13.000", P2)));
  step(mkFeed([meLeg1, strangerJourney], [], ts("19:57:00.000", P2))); // poll in the gap
  eq(live.legs.map((l) => l.status), ["done", "pending"], "leg 2 waits for the player's own train");

  const finalFeed = mkFeed([meLeg1, strangerJourney, meLeg2], [], ts("19:58:17.000", P2));
  step(finalFeed);
  eq(live.legs[1].status, "live", "leg 2 live once the player departs");
  eq(live.legs[1].service?.trainId?.startsWith(ME), true, "leg 2 on the player's train");

  // a leg already locked onto the stranger switches over once the player's own train starts it
  const stuck: LiveShift = {
    ...live,
    legs: [live.legs[0], { status: "live", service: { ...live.legs[1].service!, trainId: strangerJourney.id } }],
  };
  const fixed = advanceLiveShift(stuck, rev, activityFromFeed(finalFeed, rev, stuck));
  eq(fixed.legs.map((l) => l.status), ["done", "live"], "relock keeps leg 2 live");
  eq(fixed.legs[1].service?.trainId?.startsWith(ME), true, "relocked onto the player's train");
}

{
  // not in SCR at all -> offline
  const act = activityFromFeed(mkFeed([], [], ts("21:16:00.000"), false), shift, initialLiveShift(shift));
  eq(act.state, "offline", "offline feed");
}

if (fails) {
  console.log(`test-robloxlog: ${fails} failure(s)`);
  process.exit(1);
}
console.log("test-robloxlog: all assertions passed");
