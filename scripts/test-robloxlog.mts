// Tests for the Roblox-log real-time source: the companion's line parser and
// journey folding (scripts/realtime/roblox-log.mjs) plus the frontend's
// train picking (activityFromFeed in src/lib/realtime.ts). The fixture is a
// real SCR session: the player drives the Metro Beechley -> Stepford Bay
// (train 718996f4), reverses, and heads back, while other trains announce
// around the map. Run with `npm run test:log`.

import {
  applyEvent,
  createLogState,
  parseLogLine,
  parseOnboard,
  parseStation,
  snapshot,
  statusSummary,
} from "./realtime/roblox-log.mjs";
import { compareVersions, createUpdateChecker, newestCompanionRelease } from "./realtime/updates.mjs";
import {
  activityFromFeed,
  advanceLiveShift,
  initialLiveShift,
  type LiveShift,
  type LogFeed,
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
const out = (t: string, msg: string) =>
  `${P}${t}Z,52.036461,d13176c0,6,Info [FLog::CreatorOutput] ${msg}`;
const onboard = (t: string, id: string, a: string) =>
  out(t, `Playing onboard announcement on {${id}}: ${a}`);
const station = (t: string, st: string, a: string) =>
  out(t, `Playing station announcement on ${st}: ${a}`);

const ME = "718996f4-31cf-4859-88fe-1215607f2549";
const OTHER = "21c4c15f-5e72-495a-aa89-a3bc0c3501cf";
const FAR = "0580656c-707c-49f7-9b4f-f24bdef4c5e2";

const LOG = [
  `${P}21:08:48.392Z,2.392131,d13176c0,6 [FLog::Output] ! Joining game 'c41e2f7a-8c1d-450a-8bf2-32133610731b' place 696347899 at 10.34.1.142`,
  out("21:08:52.440", "[SCR_SETUP]: Initialisation Started"),
  onboard("21:09:28.046", FAR, "Approaching/Coxly/./MindTheGap"),
  station("21:09:38.036", "Beechley", "Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay/./CallingAt/,/Cadoxton/,/And/Stepford Bay/./3Car"),
  onboard("21:10:22.520", ME, "ThisIs/Beechley/./TrainFor/Stepford Bay/./NextStation/Cadoxton"),
  // an unclaimed slot to the same destination, announced closer in time than
  // the player's own board — must not be taken for the player's service
  station("21:10:30.000", "Beechley", "AttentionPleaseOn/Platform2/./The/Number21/Number08/MetroTo/Stepford Bay/HasBeenCancelled/./ThisIsDueTo/TraincrewUnavailable"),
  onboard("21:11:04.850", ME, "TrainToM/Stepford Bay/./CallingAt/Cadoxton/,/And/Stepford Bay/./NextStation/Cadoxton"),
  onboard("21:11:08.809", OTHER, "Approaching/Beechley/./ChangeHereForServicesTo/Stepford Bay/./MindTheGap"),
  station("21:11:17.174", "Beechley", "PlatformAlteration/./The/Number21/Number12/ConnectTo/Llyn-by-the-Sea/NowDepartFrom/Platform2"),
  onboard("21:11:25.440", FAR, "Approaching/Bodin/./MindTheGap"),
  onboard("21:11:53.271", OTHER, "ThisIs/Beechley/./TrainFor/Llyn-by-the-Sea/./NextStation/Stepford Central"),
  station("21:12:12.679", "Beechley", "AttentionPleaseOn/Platform2/./The/Number21/Number16/MetroTo/Stepford Victoria/HasBeenCancelled/./ThisIsDueTo/TraincrewUnavailable"),
  onboard("21:12:34.231", OTHER, "TrainToC/Llyn-by-the-Sea/./NextStation/Stepford Central"),
  station("21:12:58.257", "City Hospital", "Approaching/Platform1/DoesNotStop"),
  onboard("21:13:35.942", ME, "Approaching/Cadoxton/./MindTheGap"),
  station("21:13:55.680", "Cadoxton", "Platform1/ForThe/Number21/Number12/MetroTo/Stepford Bay/./CallingAt/,/Stepford Bay/Only/./3Car"),
  onboard("21:14:23.054", ME, "ThisIs/Cadoxton/./TrainFor/Stepford Bay/./NextStation/Stepford Bay"),
  // distance-triggered: the next approach fires before the departure call
  onboard("21:14:44.522", ME, "Approaching/Stepford Bay/./MindTheGap/./Terminates"),
  onboard("21:14:59.596", ME, "TrainToM/Stepford Bay/./"),
  station("21:15:14.397", "Stepford Bay", "Approaching/Platform2/TerminatesHere/Beechley"),
  onboard("21:15:36.535", ME, "ThisIs/Stepford Bay/./TerminatesThankyou"),
  station("21:15:53.002", "Stepford Bay", "TrainAt/Platform2/IsThe/Number21/Number16/MetroTo/Beechley/./CallingAt/,/Cadoxton/,/And/Beechley/./3Car"),
  onboard("21:16:31.589", ME, "Approaching/Cadoxton/./MindTheGap"),
  onboard("21:16:40.000", ME, "TrainToM/Beechley/./CallingAt/Cadoxton/,/And/Beechley/./NextStation/Cadoxton"),
];

// ---- parsing ----

{
  const a = parseOnboard("ThisIs/Beechley/./TrainFor/Stepford Bay/./NextStation/Cadoxton");
  eq([a.kind, a.station, a.destination, a.nextStation], ["at", "Beechley", "Stepford Bay", "Cadoxton"], "ThisIs");
  const d = parseOnboard("TrainToM/Stepford Bay/./CallingAt/Cadoxton/,/And/Stepford Bay/./NextStation/Cadoxton");
  eq([d.kind, d.destination, d.operator, d.callingAt], ["departed", "Stepford Bay", "M", ["Cadoxton", "Stepford Bay"]], "TrainTo");
  const t = parseOnboard("Approaching/Leighton City/FinishesJourney/./ChangeHereForServicesTo/Edgemead/./MindTheGap");
  eq([t.kind, t.station, t.terminates], ["approaching", "Leighton City", true], "FinishesJourney");

  const b = parseStation("Beechley", "Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay/./CallingAt/,/Cadoxton/,/And/Stepford Bay/./3Car");
  eq([b.kind, b.platform, b.time, b.operator, b.destination, b.cars], ["departure", "3", "21:10", "Metro", "Stepford Bay", 3], "departure board");
  const alt = parseStation("Beechley", "PlatformAlteration/./The/Number21/Number12/ConnectTo/Llyn-by-the-Sea/NowDepartFrom/Platform2");
  eq([alt.kind, alt.platform, alt.time, alt.destination], ["alteration", "2", "21:12", "Llyn-by-the-Sea"], "platform alteration");
  const c = parseStation("Beechley", "AttentionPleaseOn/Platform2/./The/Number21/Number16/MetroTo/Stepford Victoria/HasBeenCancelled/./ThisIsDueTo/TraincrewUnavailable");
  eq([c.kind, c.time, c.reason], ["cancelled", "21:16", "TraincrewUnavailable"], "cancellation");
  eq(parseStation("X", "TrainAt/Platform2/IsThe/Number21/Number16/MetroTo/Beechley/./3Car").time, "21:16", "IsThe time");
  eq(parseStation("X", "Approaching/Platform1/DoesNotStop").kind, "passing", "through train");

  // Sober's own copy of the log carries a prefix
  const sober = parseLogLine(`info: Roblox: ${onboard("21:09:28.046", FAR, "Approaching/Coxly/./MindTheGap")}`);
  eq(sober?.type, "onboard", "Sober-prefixed line");
  // stock Windows layout without a severity column
  const win = parseLogLine(`${P}21:09:28.046Z,42.0,1a2b,6 [FLog::Output] Playing onboard announcement on {${FAR}}: Approaching/Coxly/./MindTheGap`);
  eq(win?.type, "onboard", "FLog::Output line");
  eq(parseLogLine("garbage"), null, "junk line");
}

// ---- folding into journeys ----

function feedUpTo(n: number): LogFeed {
  const st = createLogState();
  for (const line of LOG.slice(0, n)) {
    const e = parseLogLine(line);
    if (e) applyEvent(st, e);
  }
  const lastAt = Date.parse(LOG[n - 1].slice(0, 24));
  return snapshot(st, { mtimeMs: lastAt, nowMs: lastAt + 1000 }) as LogFeed;
}

{
  const feed = feedUpTo(LOG.length);
  eq(feed.inGame, true, "in SCR");
  const mine = feed.trains.filter((j) => j.trainId === ME);
  eq(mine.length, 2, "reversal at Stepford Bay starts a second journey");
  eq(mine[0].destination, "Stepford Bay", "first journey destination");
  eq(
    mine[0].events.map((e) => `${e.kind}:${e.station}`),
    [
      "at:Beechley",
      "departed:Beechley",
      "approaching:Cadoxton",
      "at:Cadoxton",
      "approaching:Stepford Bay",
      "departed:Cadoxton", // not Stepford Bay, despite the early approach
      "at:Stepford Bay",
    ],
    "first journey events",
  );
  eq(mine[1].destination, "Beechley", "second journey destination");
  eq(mine[1].events.at(-1)?.station, "Stepford Bay", "second journey departs the old terminus");

  const stale = snapshot(createLogState(), { mtimeMs: 0, nowMs: 10 * 60_000 });
  eq(stale.inGame, false, "stale log = not in game");
}

// ---- picking the player's train ----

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

{
  let live: LiveShift = initialLiveShift(shift);
  const step = (n: number) => {
    const act = activityFromFeed(feedUpTo(n), shift, live);
    live = advanceLiveShift(live, shift, act);
    return act;
  };
  const idx = (needle: string) => LOG.findIndex((l) => l.includes(needle)) + 1;

  // before the player's train says anything, nothing fits (OTHER heads elsewhere)
  eq(step(4).state, "unknown", "waiting before the first call");
  eq(live.legs[0].status, "pending", "leg 1 pending");

  // "This is Beechley, this train is for Stepford Bay" -> live
  step(idx("ThisIs/Beechley/./TrainFor/Stepford Bay"));
  eq(live.legs[0].status, "live", "leg 1 live after the origin call");
  eq(live.legs[0].service?.trainId?.startsWith(ME), true, "locked onto the player's train");
  const origin = live.legs[0].service!.calls[0];
  eq([origin.platform, origin.scheduled, origin.state], ["3", "21:10", "current"], "origin board");

  // departs 21:11:04 against 21:10 -> one minute late
  step(idx("TrainToM/Stepford Bay/./CallingAt"));
  const dep = live.legs[0].service!.calls[0];
  eq([dep.state, dep.departed, dep.delayMin], ["passed", "21:11:04", 1], "late departure");
  eq([dep.scheduled, dep.platform, dep.notes], ["21:10", "3", []], "cancelled slot ignored");
  eq(live.legs[0].service!.calls[1].estimated, "21:13", "next stop estimated late");

  // approaching Cadoxton: not arrived yet, so the delay carries as an estimate
  step(idx("Approaching/Cadoxton/./MindTheGap"));
  const near = live.legs[0].service!.calls[1];
  eq([near.state, near.arrived, near.estimated, near.delayMin], ["current", null, "21:13", 1], "approach is not arrival");

  // at Cadoxton: its own board (21:12) wins, arrived 21:14:23 -> +2
  step(idx("ThisIs/Cadoxton"));
  const cad = live.legs[0].service!.calls[1];
  eq([cad.state, cad.platform, cad.scheduled, cad.arrived, cad.delayMin], ["current", "1", "21:12", "21:14:23", 2], "Cadoxton");

  // early approach of the terminus doesn't finish the leg
  step(idx("Approaching/Stepford Bay/./MindTheGap/./Terminates"));
  eq(live.legs[0].status, "live", "early terminus approach keeps leg live");
  eq(live.legs[0].service!.calls[1].state, "current", "still standing at Cadoxton");

  step(idx("ThisIs/Stepford Bay/./TerminatesThankyou"));
  eq(live.legs[0].status, "done", "leg 1 done on arrival at the terminus");
  eq(live.legs[0].service!.calls[2].arrived, "21:15:36", "terminus arrival time");

  // reversal: the same train's next journey takes leg 2
  step(LOG.length);
  eq(live.legs[1].status, "live", "leg 2 live after reversing");
  eq(live.legs[1].service!.calls[0].scheduled, "21:16", "leg 2 board time");
  eq(live.legs[1].service!.calls[0].state, "passed", "left Stepford Bay");
}

{
  // a far-away train only logs approaches: even when they fit a leg's stops
  // in order, it's someone else (no destination call ever reached the log)
  const farLeg = mkLeg("R002", ["Coxly", "Bodin", "St Helens Bridge"], [0, 3, 6]);
  const far: Shift = { ...shift, legs: [farLeg] };
  const act = activityFromFeed(feedUpTo(LOG.length), far, initialLiveShift(far));
  eq(act.state, "unknown", "approach-only stranger is not the player");
}

{
  // not in SCR at all -> offline
  const feed = { ...feedUpTo(LOG.length), inGame: false };
  eq(activityFromFeed(feed, shift, initialLiveShift(shift)).state, "offline", "offline feed");
}

{
  // tray / app-log status line
  const base = { logFile: "x", logDirs: [], userId: null, inGame: false, lastLineAt: null, error: null };
  eq(statusSummary({ ...base, phase: "ready", stale: false }), "In SCR - live", "summary ready");
  eq(statusSummary({ ...base, phase: "waiting", stale: true }), "Roblox closed", "summary stale, no process info");
  eq(statusSummary({ ...base, phase: "waiting", stale: false, roblox: false }), "Roblox closed", "summary process gone");
  eq(statusSummary({ ...base, phase: "waiting", stale: true, roblox: true }), "Roblox open, not in SCR", "summary open");
  eq(statusSummary({ ...base, phase: "waiting", stale: true, roblox: true, inScr: true }), "In SCR, log idle", "summary idle");
  // a closed client drops out of the game before the log goes stale
  const st = createLogState();
  st.inGame = st.scr = true;
  eq(snapshot(st, { mtimeMs: 0, nowMs: 1000 }).inGame, true, "fresh log, in SCR");
  eq(snapshot(st, { mtimeMs: 0, nowMs: 1000, roblox: false }).inGame, false, "process gone = not in game");
}

{
  // companion update check
  eq(compareVersions("2.10.0", "2.9.1"), 1, "numeric, not string, compare");
  eq(compareVersions("2.1", "2.1.0"), 0, "missing parts are 0");
  eq(compareVersions("1.9.9", "2.0.0"), -1, "older");
  const releases = [
    { tag_name: "companion-v3.0.0", draft: false, prerelease: true, html_url: "pre" },
    { tag_name: "companion-v2.2.0", draft: true, prerelease: false, html_url: "draft" },
    { tag_name: "v9.0.0", draft: false, prerelease: false, html_url: "site" },
    { tag_name: "companion-v2.1.1", draft: false, prerelease: false, html_url: "u211" },
    { tag_name: "companion-v2.0.0", draft: false, prerelease: false, html_url: "u200" },
  ];
  eq(newestCompanionRelease(releases)?.version, "2.1.1", "skips drafts, pre-releases, other tags");
  const fakeFetch = (body: unknown, ok = true) => async () =>
    ({ ok, status: ok ? 200 : 403, json: async () => body }) as Response;
  const newer = await createUpdateChecker({ current: "2.1.0", fetchImpl: fakeFetch(releases) }).check();
  eq(newer.available, true, "update available");
  eq(newer.url, "u211", "links the newer release");
  const same = await createUpdateChecker({ current: "2.1.1", fetchImpl: fakeFetch(releases) }).check();
  eq(same.available, false, "up to date");
  const fail = await createUpdateChecker({ current: "2.1.1", fetchImpl: fakeFetch(null, false) }).check();
  eq(fail.error, "GitHub answered 403", "failed check reports why");
}

if (fails) {
  console.log(`test-robloxlog: ${fails} failure(s)`);
  process.exit(1);
}
console.log("test-robloxlog: all assertions passed");
