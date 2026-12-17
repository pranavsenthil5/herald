import { test, expect } from "./support/fixtures.mjs";
import { jobs } from "./support/journeys.mjs";
test.use({ fixtureScanners: true });
const offer = { title: "Platform Engineer", company: "Fixture Labs", url: "https://jobs.example.test/scan", location: "Remote" };

async function start(page) {
  await page.getByRole("button", { name: /^Scan now/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Scan type").selectOption("hn");
  await dialog.getByRole("button", { name: /^Start scan/ }).click();
}

for (const dryRun of [false, true]) {
  test(`D1–D6: fixture scan ${dryRun ? "dry run adds only on request" : "streams jobs into Inbox and history"}`, async ({ app, page, request, mcp }) => {
    await app.scanner({ offers: [offer] });
    await page.goto("/#/discover/scans");
    if (dryRun) {
      await mcp.call("start_scan", { scanType: "hn", dryRun: true });
      await page.goto("/#/discover/run/active");
    } else await start(page);
    await expect(page).toHaveURL(/#\/discover\/run\/active$/);
    await expect(page.getByRole("link", { name: "Platform Engineer" })).toBeVisible();
    await expect.poll(async () => (await (await request.get("/api/scan/active")).json()).session?.exitCode).toBe(0);
    expect(await jobs(request)).toHaveLength(dryRun ? 0 : 1);
    if (dryRun) {
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect.poll(async () => (await jobs(request)).length).toBe(1);
    }
    await page.reload();
    await expect(page.getByRole("link", { name: "Platform Engineer" })).toBeVisible();
    const history = await (await request.get("/api/scan/history")).json();
    expect(history.runs).toHaveLength(1);
    await page.goto(`/#/discover/run/${history.runs[0].id}`);
    await expect(page.getByRole("main")).toContainText("completed");
    expect(history.runs[0]).toMatchObject({ found: 1, errors: 0 });
  });
}

test("D7: stopping a running fixture scan clears the active run", async ({ app, page, request }) => {
  await app.scanner({ offers: [offer], hold: true });
  await page.goto("/#/discover/scans");
  await start(page);
  await expect(page.getByRole("link", { name: "Platform Engineer" })).toBeVisible();
  await page.getByRole("button", { name: /Stop/ }).click();
  await expect.poll(async () => (await (await request.get("/api/scan/active")).json()).active).toBeNull();
  expect(await jobs(request)).toHaveLength(1);
});

test("D10/D11: schedule CRUD and pause retain scan parameters", async ({ page, request }) => {
  await page.goto("/#/discover/schedules");
  await page.getByRole("button", { name: "New schedule" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Morning scan");
  await dialog.getByLabel("Scan type").selectOption("hn");
  await dialog.getByRole("button", { name: "Add schedule", exact: true }).click();
  let row = page.getByRole("row").filter({ hasText: "Morning scan" });
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Name", { exact: true }).fill("Evening scan");
  await dialog.getByRole("button", { name: "Save schedule", exact: true }).click();
  await page.getByRole("button", { name: "Pause scans", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Run due now", exact: true })).toBeDisabled();
  row = page.getByRole("row").filter({ hasText: "Evening scan" });
  await expect(row).toBeVisible();
  await page.getByRole("button", { name: "Continue scans", exact: true }).click();
  page.on("dialog", d => d.accept());
  await row.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
  expect((await (await request.get("/api/schedules")).json()).schedules).toEqual([]);
});
