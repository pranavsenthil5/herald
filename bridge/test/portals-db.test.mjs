import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { withTempDataRoot } from "./helpers.mjs";

describe("portals db APIs", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../portals.mjs")} */
  let portals;

  before(async () => {
    env = await withTempDataRoot();
    portals = await import("../portals.mjs");
  });

  after(async () => {
    await env.cleanup();
  });

  beforeEach(async () => {
    await env.cleanup();
    env = await withTempDataRoot();
    const { ensureDataLayout } = await import("../paths.mjs");
    await ensureDataLayout();
  });

  it("upserts tracked companies and lists counts", async () => {
    await portals.upsertPortal({
      entry: {
        name: "Acme",
        careers_url: "https://careers.acme.com",
      },
    });
    await portals.upsertPortal({
      entry: {
        name: "Beta",
        careers_url: "https://careers.beta.com",
        enabled: false,
      },
    });

    const listed = await portals.listPortals();
    assert.equal(listed.tracked_companies.length, 2);
    assert.deepEqual(listed.counts.tracked_companies, {
      total: 2,
      enabled: 1,
      disabled: 1,
    });
  });

  it("updates by index and merges fields", async () => {
    await portals.upsertPortal({
      entry: {
        name: "Acme",
        careers_url: "https://careers.acme.com",
        notes: "v1",
      },
    });
    const updated = await portals.upsertPortal({
      index: 0,
      entry: {
        name: "Acme Inc",
        careers_url: "https://careers.acme.com",
        notes: "v2",
      },
    });
    assert.equal(updated.tracked_companies.length, 1);
    assert.equal(updated.tracked_companies[0].name, "Acme Inc");
    assert.equal(updated.tracked_companies[0].notes, "v2");
  });

  it("toggles enabled, bulk-enables by query, and deletes", async () => {
    await portals.upsertPortal({
      entry: { name: "Alpha Co", careers_url: "https://a.example" },
    });
    await portals.upsertPortal({
      entry: { name: "Other", careers_url: "https://o.example" },
    });

    let listed = await portals.setPortalEnabled({ index: 0, enabled: false });
    assert.equal(listed.tracked_companies[0].enabled, false);

    listed = await portals.bulkSetEnabled({
      enabled: true,
      query: "alpha",
    });
    assert.equal(listed.bulk_changed, 1);
    assert.equal(listed.tracked_companies[0].enabled, true);

    listed = await portals.deletePortal({ index: 1 });
    assert.equal(listed.tracked_companies.length, 1);
    assert.equal(listed.tracked_companies[0].name, "Alpha Co");
  });

  it("updates filters", async () => {
    const listed = await portals.updateFilters({
      title_filter: { positive: ["engineer"], negative: ["intern"] },
      max_posting_age_days: 14,
    });
    assert.deepEqual(listed.title_filter, {
      positive: ["engineer"],
      negative: ["intern"],
    });
    assert.equal(listed.max_posting_age_days, 14);
  });

  it("upserts job boards with provider-only identity", async () => {
    const listed = await portals.upsertPortal({
      kind: "job_boards",
      entry: { name: "GH Board", provider: "greenhouse" },
    });
    assert.equal(listed.job_boards.length, 1);
    assert.equal(listed.job_boards[0].provider, "greenhouse");
  });

  it("source import preserves saved filters while an explicit filter file replaces them", async () => {
    const { dataRoot } = await import("../paths.mjs");
    const seedPath = join(dataRoot(), "fixture-seed.yml");
    const filtersPath = join(dataRoot(), "fixture-filters.yml");
    await writeFile(seedPath, "tracked_companies: []\njob_boards: []\ntitle_filter:\n  positive: [seed]\n");
    await writeFile(filtersPath, "location_filter:\n  allow: [London]\n");
    await portals.updateFilters({ location_filter: { allow: ["Remote"] }, title_filter: { positive: ["Platform Engineer"] } });
    const imported = await portals.importPortalsCatalog({ seedPath, backup: false });
    assert.deepEqual(imported.location_filter.allow, ["Remote"]);
    assert.deepEqual(imported.title_filter.positive, ["Platform Engineer"]);
    const replaced = await portals.importPortalsCatalog({ seedPath, filtersPath, backup: false });
    assert.deepEqual(replaced.location_filter.allow, ["London"]);
  });
});
