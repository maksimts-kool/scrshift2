import type { Route, RoutesData, Shift, ShiftLeg } from "./types.ts";
import { MAX_LEGS, TURNAROUND_MIN, assembleShift, intersect, makeLeg } from "./buildShift.ts";

export interface ShiftOptions {
  operator: string;
  mode: "legs" | "minutes";
  target: number;
  /** minutes added at each terminus; defaults to TURNAROUND_MIN (tests only) */
  turnaroundMin?: number;
  /** force the shift to sign on at this station; null/undefined = anywhere */
  startStation?: string | null;
  /** require every leg to be legal for this train (Train.name); null = any */
  train?: string | null;
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Build a shift: sign on at a chosen (or random) station, then repeatedly
 * reverse at the terminus and continue with a route that departs from it.
 * A route back the way we came is only chosen when nothing else leaves the
 * station (dead-end termini like Hampton Hargate on Connect).
 *
 * A driver keeps ONE train for the whole shift, so every leg is restricted to
 * routes whose allowed rolling stock still shares a train with the legs so far.
 * When no connecting route can be run by the running train, the driver signs
 * off (the shift ends) even if the leg/duration target isn't reached.
 */
export function generateShift(data: RoutesData, opts: ShiftOptions): Shift | null {
  const wantTrain = opts.train ?? null;
  const pool = data.routes.filter(
    (r) =>
      r.operator === opts.operator &&
      (wantTrain == null || r.allowedTrains.includes(wantTrain)),
  );
  if (pool.length === 0) return null;

  const turnaroundMin = opts.turnaroundMin ?? TURNAROUND_MIN;
  const legs: ShiftLeg[] = [];
  let clock = 0;
  let station: string | null = null;
  let prevCode: string | null = null;
  // Trains still legal on every leg driven so far (running intersection).
  let trains: Set<string> = new Set();

  const done = () =>
    opts.mode === "legs" ? legs.length >= opts.target : clock >= opts.target;

  while (!done() && legs.length < MAX_LEGS) {
    let route: Route;
    let reversed: boolean;
    if (station === null) {
      let starters = pool;
      if (opts.startStation) {
        starters = pool.filter(
          (r) => r.origin === opts.startStation || r.destination === opts.startStation,
        );
        if (starters.length === 0) return null; // nothing signs on here
      }
      route = pick(starters);
      reversed =
        route.origin === route.destination || !opts.startStation
          ? Math.random() < 0.5
          : route.destination === opts.startStation;
      trains = new Set(route.allowedTrains);
    } else {
      const here = pool.filter(
        (r) => r.origin === station || r.destination === station,
      );
      // Keep the running train legal: only routes it can still work. With a
      // requested train, insist every onward route allows it specifically, so
      // it survives in the intersection (the roster stays the full common set).
      const compat = here.filter((r) =>
        wantTrain != null
          ? r.allowedTrains.includes(wantTrain)
          : intersect(trains, r.allowedTrains).size > 0,
      );
      if (compat.length === 0) break; // sign off — no onward route for this train
      const fresh = compat.filter((r) => r.code !== prevCode);
      route = pick(fresh.length > 0 ? fresh : compat);
      reversed =
        route.origin === route.destination
          ? Math.random() < 0.5
          : route.destination === station;
      trains = intersect(trains, route.allowedTrains);
    }

    if (legs.length > 0) clock += turnaroundMin;
    const leg = makeLeg(route, reversed, clock);
    legs.push(leg);
    clock += leg.durationMin;
    station = reversed ? route.origin : route.destination;
    prevCode = route.code;
  }

  if (legs.length === 0) return null;

  const roster = [...trains];
  // the picked train if one was requested, else any that works every leg
  const train = wantTrain ?? (roster.length > 0 ? pick(roster) : null);
  return assembleShift(opts.operator, legs, roster, train, turnaroundMin);
}
