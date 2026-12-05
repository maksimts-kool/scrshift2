import rawData from "./routes.json";
import { routeOverrides } from "./route-overrides";
import { applyRouteOverrides } from "../core/generator/overrides";
import type { RoutesData, Train } from "../core/generator/types";

/** the bundled route snapshot with the hand-made corrections merged in */
export const data: RoutesData = applyRouteOverrides(
  rawData as unknown as RoutesData,
  routeOverrides,
);

/** the operator picker's "Random" choice */
export const RANDOM_OPERATOR = "__random__";

export const trainByName = new Map(data.trains.map((t) => [t.name, t]));

export function operatorColor(name: string): string {
  return data.operators.find((o) => o.name === name)?.color ?? "#888";
}

/** Stations you can sign on at for an operator (all origins/destinations). */
export function stationsForOperator(operator: string): string[] {
  const set = new Set<string>();
  for (const r of data.routes) {
    if (operator === RANDOM_OPERATOR || r.operator === operator) {
      set.add(r.origin);
      set.add(r.destination);
    }
  }
  return [...set].sort();
}

/** Numeric part of a class name so "Class 43" sorts before "Class 350". */
export function classNum(name: string): number {
  const m = name.match(/\d+/);
  return m ? Number(m[0]) : 9999;
}

export const byClass = (a: Train, b: Train) =>
  classNum(a.name) - classNum(b.name) || a.name.localeCompare(b.name);

/** Trains this operator can run, sorted by class — for the pre-generate picker. */
export function trainsForOperator(operator: string): Train[] {
  return data.trains
    .filter((t) => operator === RANDOM_OPERATOR || t.operators.includes(operator))
    .sort(byClass);
}
