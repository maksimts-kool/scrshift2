import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { buildShift } from "../../src/core/generator/buildShift.ts";
import type { RoutesData } from "../../src/core/generator/types.ts";
import { shiftId } from "../../src/core/shifts/shiftId.ts";
import { TOKEN, mockHelper } from "./helper-mock.ts";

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
  const helper = await mockHelper(page, { lines: joined });
  await page.goto(`/realtime/${shiftId(shift)}`);

  // in SCR, waiting for the first leg
  await expect(page.getByText(`Next: leg 1, ${route.code} ${leg.from} → ${leg.to}`)).toBeVisible();
  await expect(page.getByText("In SCR - live")).toBeVisible();
  await expect(page.getByText("Est.", { exact: true })).toBeVisible();

  // the player's train announces it's at the origin, for the leg's terminus
  helper.lines.push(
    line(
      `Playing onboard announcement on {${TRAIN}}: ThisIs/${leg.from}/./TrainFor/${leg.to}/./NextStation/${leg.calls[1].name}`,
    ),
  );

  await expect(page.getByText(`Live on leg 1: ${route.code} ${leg.from} → ${leg.to}`)).toBeVisible();
  await expect(page.getByText("LIVE", { exact: true })).toBeVisible();
  await expect(page.getByText(`At ${leg.from}`, { exact: true })).toBeVisible();
});

test("asks for the log folder when there is no Roblox log", async ({ page }) => {
  const helper = await mockHelper(page);
  helper.status.logFile = null;
  helper.status.logDirs = ["/no/logs"];
  await page.goto("/realtime");
  await expect(page.getByText(/No Roblox log in \/no\/logs/)).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).last().click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  // versions are shown as MAJOR.MINOR, though the helper carries 5.0.0
  await expect(page.getByText("SCR Shift Helper 5.0 · linux x86_64")).toBeVisible();

  // the log folder is the helper's setting, saved through its API
  await page.getByPlaceholder("/logs").fill("/my/logs");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeHidden();
  expect(helper.settings.logDir).toBe("/my/logs");
});

test("tells the player to start the helper, and connects once it runs", async ({ page }) => {
  const helper = await mockHelper(page, { running: false, lines: joined });
  await page.goto("/realtime");
  await expect(page.getByText(/Install and start the/)).toBeVisible();
  await expect(page.getByRole("link", { name: "SCR Shift Helper" })).toBeVisible();

  helper.running = true;
  await expect(page.getByText("In SCR - live")).toBeVisible();
});

test("needs pairing: the tray's link carries the token and it leaves the address", async ({ page }) => {
  const helper = await mockHelper(page, { paired: false, lines: joined });
  await page.goto("/realtime");
  await expect(page.getByText(/isn't connected to it yet/)).toBeVisible();
  // nothing but /api/health was answered without the token
  expect(helper.calls).toEqual([]);

  // "Connect website to this helper" opens the site like this
  await page.goto(`/realtime#pair=${TOKEN}`);
  await expect(page.getByText("In SCR - live")).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  expect(await page.evaluate(() => localStorage.getItem("scrshift:helperToken"))).toBe(
    JSON.stringify(TOKEN),
  );
});
