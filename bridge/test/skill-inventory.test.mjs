import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import {
  emptyInventory,
  inventoryToMarkdown,
  normalizeInventory,
  readInventory,
  writeInventory,
  writeInventoryMarkdown,
} from "../skill-inventory.mjs";
import { searchTechCatalog, matchTechName } from "../../shared/tech-catalog.mjs";
import { handleTechLogoRequest } from "../tech-logo.mjs";

let root;
let prev;

beforeEach(async () => {
  prev = process.env.HERALD_DATA;
  root = await mkdtemp(join(tmpdir(), "px-skills-"));
  process.env.HERALD_DATA = root;
  delete process.env.CAREER_OPS_ROOT;
});

afterEach(async () => {
  if (prev === undefined) delete process.env.HERALD_DATA;
  else process.env.HERALD_DATA = prev;
  await rm(root, { recursive: true, force: true });
});

describe("normalizeInventory", () => {
  it("turns junk into an empty inventory", () => {
    for (const bad of [null, undefined, "x", 4, [], {}]) {
      assert.deepEqual(normalizeInventory(bad), emptyInventory());
    }
  });

  it("clamps years, drops unknown capabilities, and keeps names unique", () => {
    const inv = normalizeInventory({
      skills: [
        {
          id: "keep",
          name: " TypeScript ",
          catalogId: "TypeScript",
          years: 3.26,
          proficiency: "STRONG",
          can: ["production", "nope", "production"],
          limits: ["rusty", "docs"],
          note: "  side compiler  ",
        },
        { name: "typescript", years: 9 },
        { name: "", years: 2 },
        { name: "Go", years: 99, proficiency: "wizard" },
      ],
    });
    assert.equal(inv.skills.length, 2);
    assert.equal(inv.skills[0].id, "keep");
    assert.equal(inv.skills[0].name, "TypeScript");
    assert.equal(inv.skills[0].catalogId, "typescript");
    assert.equal(inv.skills[0].professionalYears, 3.5);
    assert.equal(inv.skills[0].totalYears, 3.5);
    assert.equal(inv.skills[0].years, 3.5);
    assert.equal(inv.skills[0].proficiency, "strong");
    assert.deepEqual(inv.skills[0].can, ["production"]);
    assert.deepEqual(inv.skills[0].limits, ["rusty", "docs"]);
    assert.equal(inv.skills[0].note, "side compiler");
    assert.equal(inv.skills[1].professionalYears, 15);
    assert.equal(inv.skills[1].totalYears, 15);
    assert.equal(inv.skills[1].proficiency, "");
  });

  it("keeps professional years from exceeding total years", () => {
    const inv = normalizeInventory({
      skills: [{ name: "Go", professionalYears: 4, totalYears: 2 }],
    });
    assert.equal(inv.skills[0].professionalYears, 4);
    assert.equal(inv.skills[0].totalYears, 4);
  });
});

describe("inventory persistence", () => {
  it("round-trips a saved inventory", async () => {
    const missing = await readInventory();
    assert.equal(missing.exists, false);
    const saved = await writeInventory({
      skills: [{ name: "Rust", catalogId: "rust", years: 2, proficiency: "comfortable", can: ["side_projects"] }],
    });
    const loaded = await readInventory();
    assert.equal(loaded.exists, true);
    assert.equal(loaded.inventory.skills[0].name, "Rust");
    assert.equal(saved.skills[0].id, loaded.inventory.skills[0].id);
  });

  it("writes evaluator markdown including the empty case", async () => {
    const empty = inventoryToMarkdown(emptyInventory());
    assert.match(empty, /None recorded/);
    const { markdown } = await writeInventoryMarkdown({
      skills: [{ name: "Go", professionalYears: 2, totalYears: 4, proficiency: "strong", can: ["independent"], limits: ["rusty"] }],
    });
    assert.match(markdown, /## Go/);
    assert.match(markdown, /Professional years: 2 years/);
    assert.match(markdown, /Total years: 4 years/);
    assert.match(markdown, /Strong/);
    assert.match(markdown, /ship independently/);
    assert.match(markdown, /rusty/);
  });
});

describe("tech catalog", () => {
  it("matches aliases and names", () => {
    assert.equal(searchTechCatalog("ts")[0]?.id, "typescript");
    assert.equal(searchTechCatalog("k8s")[0]?.id, "kubernetes");
    assert.equal(matchTechName("PostgreSQL")?.id, "postgresql");
    assert.equal(matchTechName("not-a-real-tool-xyz"), null);
  });
});

describe("tech logo", () => {
  it("rejects unknown slugs without fetching", async () => {
    const bad = await handleTechLogoRequest({ slug: "../etc" });
    assert.equal(bad.status, 400);
    const missing = await handleTechLogoRequest({ slug: "notarealskill" });
    assert.equal(missing.status, 404);
  });
});
