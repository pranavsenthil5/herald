import { test, expect } from "./support/fixtures.mjs";
import { capture, jobs, readyEnvironment } from "./support/journeys.mjs";

for (const kind of ["pages", "boards"]) {
  test(`P2: ${kind} create, edit, disable, search and delete persist`, async ({ page, request }) => {
    await page.goto(`/#/sources/${kind}`);
    await page.getByRole("button", { name: "Add N", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill("Fixture Source");
    await dialog.getByLabel(/Careers URL/).fill("https://jobs.example.test/careers");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("button", { name: "Edit Fixture Source", exact: true }).click();
    await dialog.getByLabel("Name", { exact: true }).fill("Renamed Source");
    await dialog.getByRole("switch").click();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await page.reload();
    await page.getByLabel("Search portals").fill("Renamed");
    await expect(page.getByRole("button", { name: "Edit Renamed Source", exact: true })).toBeVisible();
    const config = await (await request.get("/api/portals")).json();
    expect(config[kind === "pages" ? "tracked_companies" : "job_boards"]).toMatchObject([{ name: "Renamed Source", enabled: false }]);
    page.on("dialog", d => d.accept());
    await page.getByRole("button", { name: "Delete Renamed Source", exact: true }).click();
    await expect(page.getByRole("button", { name: "Edit Renamed Source", exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Edit Renamed Source", exact: true })).toHaveCount(0);
  });
}

test("S12: redo setup keeps profile and jobs", async ({ page, request }) => {
  await capture(request);
  await expect(await request.put("/api/profile", { data: { firstName: "Ada" } })).toBeOK();
  await readyEnvironment(page);
  await page.goto("/#/settings/data");
  await page.getByRole("button", { name: "Redo setup", exact: true }).click();
  await expect(page.getByRole("button", { name: "Get started", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Get started", exact: true })).toBeVisible();
  expect(await jobs(request)).toHaveLength(1);
  expect((await (await request.get("/api/profile")).json()).profile.firstName).toBe("Ada");
});

test("G2: appearance mode persists after reload", async ({ page }) => {
  await page.goto("/#/settings/appearance");
  await page.getByRole("radio", { name: "Dark", exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByRole("radio", { name: "Dark", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "Light", exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});

test("G9: clearing jobs can be cancelled and keeps the profile on confirmation", async ({ page, request }) => {
  await capture(request);
  await expect(await request.put("/api/profile", { data: { firstName: "Ada" } })).toBeOK();
  await page.goto("/#/settings/data");
  const action = page.getByRole("listitem").filter({ hasText: "Clear all jobs" });
  await action.getByRole("button", { name: "Clear…", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await jobs(request)).toHaveLength(1);
  await action.getByRole("button", { name: "Clear…", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect.poll(async () => (await jobs(request)).length).toBe(0);
  expect((await (await request.get("/api/profile")).json()).profile.firstName).toBe("Ada");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Data and reset", exact: true })).toBeVisible();
});

test("G9: reset everything requires the exact confirmation and reopens setup", async ({ page, request }) => {
  await capture(request);
  await page.goto("/#/settings/data");
  await page.getByRole("button", { name: "Reset…", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Reset everything", exact: true });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Confirmation").fill("reset");
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Confirmation").fill("RESET");
  await confirm.click();
  await expect(page.getByRole("button", { name: "Get started", exact: true })).toBeVisible();
  expect(await jobs(request)).toHaveLength(0);
});

test("H1: assistant without a key directs the user to AI settings", async ({ page }) => {
  await page.goto("/#/pipeline");
  await page.getByRole("button", { name: "Open assistant", exact: true }).click();
  await page.getByLabel("Message the assistant").fill("What is my profile?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByRole("button", { name: "Open AI settings", exact: true }).click();
  await expect(page).toHaveURL(/#\/settings\/ai$/);
});

test("C2: answer bank create, edit and delete autosave across reload", async ({ page, request }) => {
  await page.goto("/#/profile/answers");
  await page.getByRole("button", { name: "Add answer", exact: true }).click();
  await page.getByLabel("Question", { exact: true }).fill("Why this role?");
  await page.getByLabel("Answer", { exact: true }).fill("I build reliable services.");
  await expect.poll(async () => (await (await request.get("/api/profile")).json()).profile.answers[0]?.answer).toBe("I build reliable services.");
  await page.reload();
  await expect(page.getByLabel("Question", { exact: true })).toHaveValue("Why this role?");
  await page.getByLabel("Answer", { exact: true }).fill("I build compiler services.");
  await expect.poll(async () => (await (await request.get("/api/profile")).json()).profile.answers[0]?.answer).toBe("I build compiler services.");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(async () => (await (await request.get("/api/profile")).json()).profile.answers).toEqual([]);
  await page.reload();
  await expect(page.getByLabel("Question", { exact: true })).toHaveCount(0);
});

test("P7/F4: a saved company application cap prevents another applied status", async ({ page, request }) => {
  const first = await capture(request);
  const second = await capture(request, { url: "https://jobs.example.test/second", role: "Second role" });
  await page.goto("/#/settings/tracking");
  await page.getByLabel("Lifetime cap", { exact: true }).fill("1");
  await page.getByRole("button", { name: /Save/ }).click();
  await page.reload();
  await expect(page.getByLabel("Lifetime cap", { exact: true })).toHaveValue("1");
  await expect(await request.patch(`/api/jobs/${first.id}/status`, { data: { status: "applied" } })).toBeOK();
  const blocked = await request.patch(`/api/jobs/${second.id}/status`, { data: { status: "applied" } });
  expect(blocked.status()).toBe(409);
  await page.goto("/#/pipeline/inbox");
  await expect(page.getByRole("main")).toContainText(/limit 1|cap|remaining/);
  expect((await jobs(request)).find(j => j.id === second.id).status).toBe("inbox");
});
