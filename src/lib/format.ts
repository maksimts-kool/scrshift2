import rawData from "../data/routes.json";
import { routeOverrides } from "../data/route-overrides";
import { applyRouteOverrides } from "./overrides";
import type { RoutesData, Train } from "../types";

export const data = applyRouteOverrides(rawData as unknown as RoutesData, routeOverrides);

export const RANDOM_OPERATOR = "__random__";

export const trainByName = new Map(data.trains.map((t) => [t.name, t]));

export function operatorColor(name: string): string {
  return data.operators.find((o) => o.name === name)?.color ?? "#888888";
}

/**
 * Operator accent adjusted for legibility on dark surfaces (Waterline's #34495E
 * is dark navy and otherwise blends into dark card backgrounds).
 */
export function operatorAccent(name: string, darkMode: boolean): string {
  const base = operatorColor(name);
  if (darkMode && base.toLowerCase() === "#34495e") return "#6488ad";
  return base;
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

/** Trains this operator can run, sorted by class — for the pre-generate picker. */
export function trainsForOperator(operator: string): Train[] {
  return data.trains
    .filter((t) => operator === RANDOM_OPERATOR || t.operators.includes(operator))
    .sort((a, b) => classNum(a.name) - classNum(b.name) || a.name.localeCompare(b.name));
}

/** planner times are offsets from sign-on, not clock times: 72 -> "+1:12" */
export function fmtOffset(min: number): string {
  return `+${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
}

export function fmtDuration(min: number): string {
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** "12:05:30" -> "12:05" (site actuals carry seconds) */
export function fmtSite(t: string | null): string | null {
  const m = t?.match(/^\d{1,2}:\d{2}/);
  return m ? m[0] : (t ?? null);
}
