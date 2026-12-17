import { test, expect } from "./support/fixtures.mjs";
import { capture, jobs, setStatus } from "./support/journeys.mjs";
test.use({ fixtureScanners: true });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("px.tours", JSON.stringify({ apply: true })));
});

async function application(request, provider, suffix = "one") {
  provider.route("GET", "/favicon.ico", () => ({ status: 204, raw: "" }));
  provider.route("GET", `/ats/${suffix}`, () => ({ contentType: "text/html", raw: `<!doctype html><html><body>
    <h1>Platform Engineer application</h1>
    <form id="application">
      <label>First name<input name="first_name" autocomplete="given-name" required></label>
      <label>Last name<input name="last_name" autocomplete="family-name" required></label>
      <label>Email<input type="email" name="email" required></label>
      <label>Location<select name="location"><option value="">Choose</option><option>Detroit</option><option>Remote</option></select></label>
      <label>Resume<input type="file" name="resume"></label>
      <label>Password<input type="password" name="password"></label>
      <button type="submit">Submit application</button>
    </form>
    <script>document.querySelector('form').onsubmit = async e => {
      e.preventDefault(); const form = e.target;
      await fetch('/ats/submit', { method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify(Object.fromEntries([...new FormData(form)].map(([k,v])=>[k, typeof v === 'string' ? v : v.name]))) });
      document.body.innerHTML = '<h1>Application submitted</h1><p>Thank you for applying.</p>';
    };</script></body></html>` }));
  provider.route("POST", "/ats/submit", () => ({ ok: true }));
  return capture(request, { url: `${provider.url}/ats/${suffix}`, role: `Engineer ${suffix}` });
}

test("A1/A4/A8/A9: fill a real ATS form, confirm submission and mark applied", async ({ page, request, provider }) => {
  const job = await application(request, provider);
  await expect(await request.put("/api/profile", { data: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.test", location: "Detroit" } })).toBeOK();
  await expect(await request.post("/api/profile/cvs", { data: { name: "Ada.txt", base64: Buffer.from("Ada CV").toString("base64") } })).toBeOK();
  await page.goto(`/#/apply/${job.id}`);
  await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
  await page.getByRole("button", { name: "Fill", exact: true }).click();
  const submit = page.getByRole("button", { name: "Submit application", exact: true });
  await expect(submit).toBeEnabled();
  expect(provider.requests.filter(r => r.key === "POST /ats/submit")).toHaveLength(0);
  await submit.click();
  const confirm = page.getByRole("alertdialog", { name: "Confirm submission" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  expect(provider.requests.filter(r => r.key === "POST /ats/submit")).toHaveLength(0);
  await submit.click();
  await confirm.getByRole("button", { name: "Confirm submit", exact: true }).click();
  await expect(page.getByText("Application submitted", { exact: true })).toBeVisible();
  const sent = provider.requests.filter(r => r.key === "POST /ats/submit");
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toMatchObject({ first_name: "Ada", last_name: "Lovelace", email: "ada@example.test", password: "" });
  expect(sent[0].body.resume).not.toBe("");
  await page.getByRole("button", { name: "Mark as applied", exact: true }).click();
  await expect.poll(async () => (await jobs(request))[0].status).toBe("applied");
});

test("A11: Focused Apply resumes after reload, advances and finishes the queue", async ({ page, request, provider }) => {
  const one = await application(request, provider, "one");
  const two = await application(request, provider, "two");
  for (const job of [one, two]) await setStatus(request, job, "ready");
  await page.goto("/#/pipeline/ready");
  await page.getByTestId("focused-apply-fab").click();
  await expect(page.getByLabel("Focused Apply 1 of 2", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Focused Apply 1 of 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Applied · next (1/2)", exact: true }).click();
  await expect(page.getByLabel("Focused Apply 2 of 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Skip · finish run", exact: true }).click();
  await expect(page).toHaveURL(/#\/pipeline\/ready$/);
  expect((await jobs(request)).map(j => j.status).sort()).toEqual(["applied", "skip"]);
  expect(await page.evaluate(() => sessionStorage.getItem("herald:apply-run"))).toBeNull();
  expect(provider.requests.filter(r => r.key === "POST /ats/submit")).toHaveLength(0);
});

test("A12/A14: Apply selected uses only checked jobs and exit clears the queue", async ({ page, request, provider }) => {
  await application(request, provider, "one");
  await application(request, provider, "two");
  await page.goto("/#/pipeline/inbox");
  await page.getByRole("checkbox", { name: "Select Engineer two", exact: true }).check();
  await page.getByRole("button", { name: "Apply selected (1)", exact: true }).click();
  await expect(page.getByLabel("Apply selected 1 of 1", { exact: true })).toBeVisible();
  expect(JSON.parse(await page.evaluate(() => sessionStorage.getItem("herald:apply-run")))).toMatchObject({ kind: "selected" });
  await page.getByRole("button", { name: "Back to pipeline", exact: true }).click();
  await expect(page).toHaveURL(/#\/pipeline\/inbox$/);
  expect(await page.evaluate(() => sessionStorage.getItem("herald:apply-run"))).toBeNull();
  expect((await jobs(request)).every(j => j.status === "inbox")).toBe(true);
});
