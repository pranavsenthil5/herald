import { test, expect } from "./support/fixtures.mjs";
import { startCatalogueScan } from "./support/catalogue.mjs";

test.use({ liveCatalogue: true });
test.skip(process.env.HERALD_E2E_LIVE_FREEHIRE !== "1", "Opt in to the public Freehire catalogue");

test("@live a real catalogue search reaches the browser and persists its result locally", async ({ page, request }) => {
  await page.goto("/#/discover");
  await startCatalogueScan(page, "software");
  const offer = page.getByRole("link").filter({ hasText: / · / }).first();
  await expect(offer).toBeVisible({ timeout: 30_000 });
  const { session } = await (await request.get("/api/scan/active")).json();
  expect(session.offers.length).toBeGreaterThan(0);
  expect(session.offers.length).toBeLessThanOrEqual(10);
  const first = session.offers[0];
  await expect(offer).toContainText(first.title);
  await expect(offer).toHaveAttribute("href", first.url);
  await page.getByRole("button", { name: "Open inbox", exact: true }).click();
  await expect(page.getByRole("tab", { name: /^Inbox/ })).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Select " + first.title, exact: true }).first()).toBeVisible();
});
