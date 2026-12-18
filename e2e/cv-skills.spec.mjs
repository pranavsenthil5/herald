import { test, expect } from "./support/fixtures.mjs";

test("skills inventory saves years and proficiency across reload", async ({ page }) => {
  await page.goto("/#/cvs/skills");
  await expect(page.getByRole("tab", { name: "Skills" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("combobox", { name: "Search technologies" }).fill("ts");
  await page.getByRole("option", { name: /TypeScript/i }).click();
  await expect(page.getByRole("rowheader", { name: /TypeScript/ })).toBeVisible();
  await page.getByLabel("TypeScript professional years").fill("2");
  await page.getByLabel("TypeScript total years").fill("3");
  await page.getByRole("checkbox", { name: "TypeScript: Strong" }).click();
  await page.getByRole("checkbox", { name: "TypeScript: Used in production" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("rowheader", { name: /TypeScript/ })).toBeVisible();
  await expect(page.getByLabel("TypeScript professional years")).toHaveValue("2");
  await expect(page.getByLabel("TypeScript total years")).toHaveValue("3");
  await expect(page.getByRole("checkbox", { name: "TypeScript: Strong" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "TypeScript: Used in production" })).toBeChecked();
});
