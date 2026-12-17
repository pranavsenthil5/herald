import { test, expect } from "./support/fixtures.mjs";

for (const [legacy, target, tab] of [
  ["jobs", "pipeline/inbox", "Inbox"],
  ["pipeline/evaluate", "pipeline/inbox", "Inbox"],
  ["scan", "discover/scans", "Scans"],
  ["filters", "discover/preferences", "Job preferences"],
  ["activity", "discover/activity", "Activity"],
  ["companies", "sources/companies", "Companies"],
]) {
  test(`N3: legacy #/${legacy} opens ${target}`, async ({ page }) => {
    await page.goto(`/#/${legacy}`);
    await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute("aria-selected", "true");
    await page.reload();
    await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute("aria-selected", "true");
  });
}

test("N1: dock links open each workspace", async ({ page }) => {
  await page.goto("/#/pipeline");
  const dock = page.getByRole("navigation", { name: "Primary" });
  for (const [name, route] of [["Discover", "discover"], ["Sources", "sources"], ["CVs", "cvs"], ["Profile", "profile"], ["Settings", "settings"], ["Pipeline", "pipeline"]]) {
    await dock.getByRole("button", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#/${route}`));
    await expect(dock.getByRole("button", { name, exact: true })).toHaveAttribute("aria-current", "page");
  }
});
