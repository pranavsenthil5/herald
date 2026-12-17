import { test, expect } from "./support/fixtures.mjs";
import { capture, jobs, setStatus, configureAI, evaluationReport } from "./support/journeys.mjs";
test.use({ fixtureScanners: true });

test("E1/E2/E7/E9: browse, search and triage with keyboard shortcuts", async ({ page, request }) => {
  const first = await capture(request);
  await capture(request, { role: "Compiler Engineer", url: "https://jobs.example.test/compiler", company: "Compiler Co" });
  await page.goto("/#/pipeline/inbox");
  await page.getByLabel("Search jobs").fill("Platform");
  await expect(page.getByRole("checkbox", { name: "Select Compiler Engineer" })).toHaveCount(0);
  await page.getByRole("button", { name: /Platform Engineer/ }).click();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Job details", { exact: true })).toContainText("Build reliable TypeScript services");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Job details", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Platform Engineer/ }).click();
  await page.keyboard.press("y");
  await expect.poll(async () => (await jobs(request)).find(j => j.id === first.id)?.status).toBe("ready");
  await page.getByRole("tab", { name: "Filtered 1", exact: true }).click();
  await page.getByRole("button", { name: /Platform Engineer/ }).click();
  await page.keyboard.press("x");
  await expect.poll(async () => (await jobs(request)).find(j => j.id === first.id)?.status).toBe("skip");
  await page.reload();
  await page.getByRole("tab", { name: "Skipped 1", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Select Platform Engineer" })).toBeVisible();
});

test("E3/E5/E11: evaluate, auto-filter, then re-evaluate after a profile change", async ({ page, request, provider }) => {
  let score = 4.5;
  await configureAI(request, provider, () => evaluationReport(score));
  const job = await capture(request);
  await page.goto("/#/pipeline/inbox");
  await page.getByRole("checkbox", { name: "Select Platform Engineer" }).check();
  await page.getByRole("button", { name: "Evaluate (1)", exact: true }).click();
  await expect.poll(async () => (await (await request.get(`/api/jobs/${job.id}/evaluation`)).json()).evaluation?.score).toBe(4.5);
  await expect(page.getByRole("button", { name: /^Auto-filter/ })).toBeEnabled();
  await page.getByRole("button", { name: /^Auto-filter/ }).click();
  await expect.poll(async () => (await jobs(request)).find(j => j.id === job.id)?.status).toBe("ready");
  await setStatus(request, job, "inbox");
  await expect(await request.put("/api/profile", { data: { headline: "Updated candidate" } })).toBeOK();
  score = 2;
  await page.reload();
  await page.getByRole("checkbox", { name: "Select Platform Engineer" }).check();
  await page.getByRole("button", { name: "Evaluate (1)", exact: true }).click();
  await expect.poll(() => provider.requests.length).toBe(2);
  await expect(page.getByRole("button", { name: /^Auto-filter/ })).toBeEnabled();
  await page.getByRole("button", { name: /^Auto-filter/ }).click();
  await expect.poll(async () => (await jobs(request)).find(j => j.id === job.id)?.status).toBe("skip");
});

test("E5: auto-filter leaves unscored jobs in Inbox", async ({ page, request }) => {
  await capture(request);
  await page.goto("/#/pipeline/inbox");
  await page.getByRole("button", { name: "Auto-filter", exact: true }).click();
  await expect(page.getByLabel("Dismiss auto-filter summary")).toBeVisible();
  expect((await jobs(request)).map(j => j.status)).toEqual(["inbox"]);
  await page.getByLabel("Dismiss auto-filter summary").click();
  await expect(page.getByLabel("Dismiss auto-filter summary")).toHaveCount(0);
});

for (const outcome of ["Reject", "Accept"]) {
  test(`F1–F3/F5: Applied → Interview → ${outcome} → Inbox persists and records activity`, async ({ page, request }) => {
    const job = await capture(request);
    await setStatus(request, job, "applied");
    await page.goto("/#/pipeline/applied");
    await page.getByRole("checkbox", { name: "Select Platform Engineer" }).check();
    await page.getByRole("button", { name: "Interview (1)", exact: true }).click();
    await page.getByRole("tab", { name: "Interview 1", exact: true }).click();
    await page.getByRole("checkbox", { name: "Select Platform Engineer" }).check();
    await page.getByRole("button", { name: `${outcome} (1)`, exact: true }).click();
    const terminal = outcome === "Reject" ? "Rejected" : "Accepted";
    await page.getByRole("tab", { name: `${terminal} 1`, exact: true }).click();
    await page.reload();
    await page.getByRole("checkbox", { name: "Select Platform Engineer" }).check();
    await page.getByRole("button", { name: "Inbox (1)", exact: true }).click();
    await expect.poll(async () => (await jobs(request))[0].status).toBe("inbox");
    await page.goto("/#/discover/activity");
    await expect(page.getByRole("main")).toContainText("Platform Engineer");
  });
}

for (const gate of ["years shortfall", "missing required skill"]) {
  test(`E10: ${gate} overrides an optimistic AI score before auto-filtering`, async ({ page, request, provider }) => {
    const report = evaluationReport(4.5);
    await configureAI(request, provider, () => gate === "years shortfall"
      ? report.replace("years_required: null", "years_required: { min: 8, max: 8 }")
      : report.replace("match: matched", "match: missing").replace("candidate_evidence: Built TypeScript APIs", "candidate_evidence: null"));
    const job = await capture(request);
    await page.goto("/#/pipeline/inbox");
    await page.getByRole("checkbox", { name: "Select Platform Engineer" }).check();
    await page.getByRole("button", { name: "Evaluate (1)", exact: true }).click();
    await expect.poll(async () => (await (await request.get(`/api/jobs/${job.id}/evaluation`)).json()).evaluation?.score).toBe(gate === "years shortfall" ? 2 : 3.9);
    await expect(page.getByRole("button", { name: /^Auto-filter/ })).toBeEnabled();
    await page.getByRole("button", { name: /^Auto-filter/ }).click();
    await expect.poll(async () => (await jobs(request))[0].status).toBe(gate === "years shortfall" ? "skip" : "inbox");
  });
}

test("E10: an empty master CV surfaces an evaluation error without invoking AI", async ({ page, request, provider }) => {
  await configureAI(request, provider);
  await expect(await request.put("/api/cv/master", { data: { summary: "", experience: [] } })).toBeOK();
  await capture(request);
  await page.goto("/#/pipeline/inbox");
  await page.getByRole("checkbox", { name: "Select Platform Engineer" }).check();
  await page.getByRole("button", { name: "Evaluate (1)", exact: true }).click();
  await expect(page.getByTestId("eval-progress").getByRole("alert")).toContainText("Master CV is empty");
  expect(provider.requests).toEqual([]);
  expect((await jobs(request))[0].status).toBe("inbox");
});
