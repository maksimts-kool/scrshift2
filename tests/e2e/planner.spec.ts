import { expect, test } from "@playwright/test";
import { mockHelper } from "./helper-mock.ts";

test("generates a shift in the planner", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/planner$/);
  await expect(page.getByText("Pick an operator and length")).toBeVisible();

  await page.getByRole("button", { name: "Generate shift" }).click();

  await expect(page.getByText("Leg 1", { exact: true })).toBeVisible();
  await expect(page.getByText(/ shift$/).first()).toBeVisible();
  await expect(page.getByText(/sign on at/)).toBeVisible();
  // planner times are offsets from sign-on
  await expect(page.getByText(/^\+0:00 → \+\d+:\d\d$/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate another shift" })).toBeVisible();
});

test("opens the calling points of a leg", async ({ page }) => {
  await page.goto("/planner");
  await page.getByRole("button", { name: "Generate shift" }).click();
  await page.getByRole("button", { name: "Calling points" }).first().click();
  await expect(page.getByText("+0:00", { exact: true }).first()).toBeVisible();
});

test("real time without the helper points to it", async ({ page }) => {
  // whatever runs on this PC, the site sees no helper
  await mockHelper(page, { running: false });
  await page.goto("/planner");
  await page.getByRole("button", { name: "Real time" }).click();
  await expect(page).toHaveURL(/\/realtime$/);
  await expect(page.getByText(/a website can't read\s+by itself/)).toBeVisible();
  await expect(page.getByRole("link", { name: "SCR Shift Helper" })).toBeVisible();
});

test("settings dialog opens and closes", async ({ page }) => {
  await page.goto("/planner");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page.getByRole("button", { name: "Dark" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});
