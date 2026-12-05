#!/usr/bin/env node
// Checks the route data the app bundles (src/data/routes.json, written by
// `npm run scrape`) together with the hand-made corrections
// (src/data/route-overrides.ts) before it ships. Runs after every scrape, in
// the release script and in CI.
//
//   node scripts/package-data.mjs        check, print a summary, exit 1 on problems
//
// What it checks: every route belongs to a known operator and lists known
// trains; its calling points run from its origin to its destination; timings
// are sane; every correction names a route and stations that exist; and the
// generator can actually build a leg from every route in both directions.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyRouteOverrides } from "../src/core/generator/overrides.ts";
import { buildShift } from "../src/core/generator/buildShift.ts";
import { routeOverrides } from "../src/data/route-overrides.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "src", "data", "routes.json");

const problems = [];
const problem = (msg) => problems.push(msg);

let raw;
try {
  raw = JSON.parse(readFileSync(file, "utf8"));
} catch (e) {
  console.error(`package-data: can't read ${path.relative(root, file)}: ${e.message}`);
  process.exit(1);
}

// ---------- shape ----------

for (const key of ["scrapedAt", "source", "operators", "trains", "routes"]) {
  if (!(key in raw)) problem(`missing top-level "${key}"`);
}
if (Number.isNaN(Date.parse(raw.scrapedAt))) problem(`scrapedAt "${raw.scrapedAt}" is not a date`);

const operators = new Set();
for (const o of raw.operators ?? []) {
  if (!o.name || !/^#[0-9a-f]{6}$/i.test(o.color ?? "")) problem(`operator ${JSON.stringify(o)} needs a name and a #rrggbb colour`);
  operators.add(o.name);
}

const trains = new Set();
const TRACTIONS = new Set(["diesel", "electric", "bimode"]);
for (const t of raw.trains ?? []) {
  if (trains.has(t.name)) problem(`train "${t.name}" listed twice`);
  trains.add(t.name);
  if (!TRACTIONS.has(t.traction)) problem(`train "${t.name}": unknown traction "${t.traction}"`);
  for (const op of t.operators ?? []) {
    if (!operators.has(op)) problem(`train "${t.name}": unknown operator "${op}"`);
  }
}

const codes = new Set();
for (const r of raw.routes ?? []) {
  const where = `route ${r.code}`;
  if (!/^R\d{3,4}$/.test(r.code ?? "")) problem(`${where}: code should look like R001`);
  if (codes.has(r.code)) problem(`${where}: listed twice`);
  codes.add(r.code);
  if (!operators.has(r.operator)) problem(`${where}: unknown operator "${r.operator}"`);
  if (!Array.isArray(r.calls) || r.calls.length < 2) {
    problem(`${where}: needs at least two calling points`);
    continue;
  }
  if (r.calls[0].name !== r.origin) problem(`${where}: first call "${r.calls[0].name}" is not the origin "${r.origin}"`);
  if (r.calls.at(-1).name !== r.destination) {
    problem(`${where}: last call "${r.calls.at(-1).name}" is not the destination "${r.destination}"`);
  }
  if (!(r.timeMin > 0) || r.timeMin > r.timeMax) problem(`${where}: timings ${r.timeMin}-${r.timeMax} min`);
  if (!Array.isArray(r.allowedTrains) || r.allowedTrains.length === 0) problem(`${where}: no train may run it`);
  for (const t of r.allowedTrains ?? []) {
    if (!trains.has(t)) problem(`${where}: unknown train "${t}"`);
  }
}

// ---------- corrections ----------

for (const [code, ov] of Object.entries(routeOverrides)) {
  const route = (raw.routes ?? []).find((r) => r.code === code);
  if (!route) {
    problem(`correction for unknown route ${code} (src/data/route-overrides.ts)`);
    continue;
  }
  const names = new Set(route.calls.map((c) => c.name));
  for (const station of Object.keys(ov.calls ?? {})) {
    if (!names.has(station)) problem(`correction ${code}: unknown station "${station}"`);
  }
}

// ---------- every route builds a leg both ways ----------

if (problems.length === 0) {
  // corrections warn about what they skip; those are already reported above
  const warn = console.warn;
  console.warn = () => {};
  const data = applyRouteOverrides(raw, routeOverrides);
  console.warn = warn;
  for (const r of data.routes) {
    for (const reversed of [false, true]) {
      const shift = buildShift(data, [{ code: r.code, reversed }]);
      const leg = shift?.legs[0];
      if (!leg) {
        problem(`route ${r.code}${reversed ? " reversed" : ""}: can't build a leg`);
        continue;
      }
      if (!(leg.durationMin > 0)) problem(`route ${r.code}${reversed ? " reversed" : ""}: leg lasts ${leg.durationMin} min`);
      const mins = leg.calls.map((c) => c.minutesIntoLeg);
      if (mins.some((m, i) => i > 0 && m < mins[i - 1])) {
        problem(`route ${r.code}${reversed ? " reversed" : ""}: calling times go backwards`);
      }
    }
  }
}

// ---------- report ----------

const scraped = new Date(raw.scrapedAt).toISOString().slice(0, 10);
console.log(
  `${path.relative(root, file)}: ${raw.routes?.length ?? 0} routes, ${operators.size} operators, ` +
    `${trains.size} trains, scraped ${scraped}, ${Object.keys(routeOverrides).length} correction(s)`,
);
if (problems.length) {
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`package-data: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log("package-data: route data OK");
