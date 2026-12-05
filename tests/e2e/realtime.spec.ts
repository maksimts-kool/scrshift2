import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { buildShift } from "../../src/core/generator/buildShift.ts";
import type { RoutesData } from "../../src/core/generator/types.ts";
import { shiftId } from "../../src/core/shifts/shiftId.ts";
import { emitTauri, mockTauri } from "./tauri-mock.ts";

// a real route from the bundled data, driven forward as a one-leg shift
const data: RoutesData = JSON.parse(
  readFileSync(new URL("../../src/data/routes.json", import.meta.url), "utf8"),
);
const route = data.routes.find((r) => r.calls.length >= 3 && r.origin !== r.destination)!;
const shift = buildShift(data, [{ code: route.code, reversed: false }])!;
const leg = shift.legs[0];

const TRAIN = "718996f4-31cf-4859-88fe-1215607f2549";
const line = (msg: string, at = new Date()) =>
  `${at.toISOString()},52.0,d13176c0,6,Info [FLog::CreatorOutput] ${msg}`;
const joined = [
  `${new Date(Date.now() - 60_000).toISOString()},2.3,d13176c0,6 [FLog::Output] ! Joining game 'c41e2f7a' place 696347899 at 10.34.1.142`,
  line("[SCR_SETUP]: Initialisation Started", new Date(Date.now() - 50_000)),
];

test("follows the player's train from the Roblox log", async ({ page }) => {
  await mockTauri(page, { lines: joined });
  await page.goto(`/realtime/${shiftId(shift)}`);

  // in SCR, waiting for the first leg
  await expect(page.getByText(`Next: leg 1, ${route.code} ${leg.from} → ${leg.to}`)).toBeVisible();
  await expect(page.getByText("In SCR - live")).toBeVisible();
  await expect(page.getByText("Est.", { exact: true })).toBeVisible();

  // the player's train announces it's at the origin, for the leg's terminus
  await emitTauri(page, "rt:lines", {
    generation: 1,
    logFile: "/logs/0.701_Player_last.log",
    from: joined.length,
    lines: [
      line(
        `Playing onboard announcement on {${TRAIN}}: ThisIs/${leg.from}/./TrainFor/${leg.to}/./NextStation/${leg.calls[1].name}`,
      ),
    ],
  });

  await expect(page.getByText(`Live on leg 1: ${route.code} ${leg.from} → ${leg.to}`)).toBeVisible();
  await expect(page.getByText("LIVE", { exact: true })).toBeVisible();
  await expect(page.getByText(`At ${leg.from}`, { exact: true })).toBeVisible();
});

test("asks for the log folder when there is no Roblox log", async ({ page }) => {
  await mockTauri(page);
  await page.addInitScript(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: Function } })
      .__TAURI_INTERNALS__;
    const invoke = internals.invoke;
    internals.invoke = async (cmd: string, args: unknown) =>
      cmd === "rt_start" || cmd === "rt_status"
        ? { watching: true, logFile: null, logDirs: ["/no/logs"], mtimeMs: null, roblox: null, error: null, generation: 0 }
        : invoke(cmd, args);
  });
  await page.goto("/realtime");
  await expect(page.getByText(/No Roblox log in \/no\/logs/)).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).last().click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await expect(page.getByPlaceholder("/logs")).toBeVisible();
  // versions are shown as MAJOR.MINOR, though the app carries 3.0.0
  await expect(page.getByText("SCR Shift Generator 3.0 · linux x86_64")).toBeVisible();
});
