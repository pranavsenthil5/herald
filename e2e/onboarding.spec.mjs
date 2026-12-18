import { freshTest as test, expect } from "./support/fixtures.mjs";
import { readyEnvironment } from "./support/journeys.mjs";

test("S1–S10: first run validates every step and saves setup", async ({ page, request }) => {
  await readyEnvironment(page);
  await page.goto("/#/pipeline");
  await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
  await page.getByRole("button", { name: "Get started" }).click();
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(page.getByText("Fixture ready")).toBeVisible();
  await next.click();
  await next.click();
  await expect(page.getByText("Upload at least one CV to continue.")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "Ada.txt", mimeType: "text/plain", buffer: Buffer.from("Ada Lovelace\nTypeScript engineer") });
  await expect(page.getByRole("list", { name: "Uploaded CVs" })).toContainText("Ada");
  await next.click();
  await next.click();
  await expect(page.getByText("First name is required.")).toBeVisible();
  for (const [label, value] of [["First name", "Ada"], ["Last name", "Lovelace"], ["Email", "invalid"], ["Phone", "5551234567"], ["Where are you based?", "Detroit, MI"]]) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await next.click();
  await expect(page.getByRole("heading", { name: "Tell us about you" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("ada@example.test");
  await next.click();
  await next.click();
  await expect(page.getByText("Choose your current work status.")).toBeVisible();
  await page.getByLabel("Current status", { exact: true }).selectOption("citizen");
  await page.getByLabel("Country you work in", { exact: true }).fill("United States");
  for (const [label, answer] of [["Authorized to work there?", "Yes"], ["Need sponsorship now?", "No"], ["Need sponsorship in the future?", "No"]]) {
    await page.getByRole("radiogroup", { name: label, exact: true }).getByRole("radio", { name: answer, exact: true }).click();
  }
  await next.click();
  await next.click();
  await expect(page.getByText("Add at least one job title.")).toBeVisible();
  await page.getByLabel("Job titles", { exact: true }).fill("Platform Engineer");
  await page.getByLabel("Job titles", { exact: true }).press("Enter");
  await next.click();
  await expect(page.getByText("Add at least one location.")).toBeVisible();
  await page.getByLabel("Locations", { exact: true }).fill("Remote");
  await page.getByLabel("Locations", { exact: true }).press("Enter");
  await next.click();
  await next.click();
  await expect(page.getByText("Import the starter list to continue.")).toBeVisible();
  await page.getByRole("button", { name: "Import the starter list", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(/Added \d+ career pages/);
  await next.click();
  await page.getByRole("tab", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await next.click();
  await next.click();
  await expect(page.getByText("Add your ChatGPT API key to continue.")).toBeVisible();
  await page.getByRole("tab", { name: "Codex CLI", exact: true }).click();
  await next.click();
  await expect(page.getByRole("heading", { name: "You're all set, Ada" })).toBeVisible();
  await page.getByRole("checkbox", { name: /Run my first scan/ }).uncheck();
  await page.getByRole("checkbox", { name: /Show me around/ }).uncheck();
  await page.getByRole("button", { name: "Enter Herald" }).click();
  await page.getByRole("button", { name: "Open pipeline", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  const state = await (await request.get("/api/profile")).json();
  expect(state).toMatchObject({ onboardingCompleted: true, profile: { firstName: "Ada", email: "ada@example.test", authorization: { status: "citizen", futureSponsorship: "no" } } });
  const prefs = await (await request.get("/api/portals")).json();
  expect(prefs.title_filter.positive).toContain("Platform Engineer");
  expect(prefs.location_filter.allow).toContain("Remote");
});

test("S2: failed system checks gate setup and offer an install link", async ({ page }) => {
  await readyEnvironment(page, false);
  await page.goto("/");
  await page.getByRole("button", { name: "Get started" }).click();
  await expect(page.getByRole("link", { name: "Install", exact: true })).toHaveAttribute("href", "https://nodejs.org");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("Install the required tools above, then continue.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "System check" })).toBeVisible();
});

test("S11: a saved setup step and profile resume after reload", async ({ page, request }) => {
  await expect(await request.put("/api/profile", { data: { firstName: "Ada", lastName: "Lovelace" } })).toBeOK();
  await expect(await request.put("/api/onboarding/step", { data: { step: 3 } })).toBeOK();
  await page.goto("/");
  await expect(page.getByLabel("First name", { exact: true })).toHaveValue("Ada");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Tell us about you" })).toBeVisible();
  await expect(page.getByLabel("Last name", { exact: true })).toHaveValue("Lovelace");
});
