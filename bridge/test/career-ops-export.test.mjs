import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { withTempDataRoot } from "./helpers.mjs";
import {
  buildProfileYml,
  exportCareerOpsUserLayer,
  exportSummaryLine,
  isoToMonth,
  masterToCareerOpsMd,
} from "../career-ops-export.mjs";
import { normalizeMaster } from "../cv-master.mjs";

const FIXTURE_MASTER = normalizeMaster({
  summary: "Engineer who likes engines.",
  skills: [{ category: "Languages", items: ["Python", "C++", "SQL"] }],
  experience: [
    {
      company: "Analytical Engines Ltd",
      role: "Senior Engineer",
      location: "London, UK",
      start: "2025-02",
      end: "",
      current: true,
      bullets: [{ text: "Built the first program." }],
    },
  ],
  education: [
    {
      school: "University of London",
      degree: "Bachelor of Science",
      field: "Mathematics",
      graduation: "2024-12",
      gpa: "3.9",
      details: "Relevant coursework: Logic.",
    },
  ],
});

const FIXTURE_PROFILE = {
  firstName: "Ada",
  middleName: "",
  lastName: "Lovelace",
  email: "ada@example.com",
  linkedin: "https://linkedin.com/in/ada",
  github: "https://github.com/ada",
  location: "London",
  authorization: {
    authorizedToWork: "yes",
    workCountry: "United States",
    requiresSponsorship: "no",
    futureSponsorship: "yes",
    status: "f1-stem-opt",
  },
  address: { country: "USA", city: "East Lansing", region: "MI" },
};

const FIXTURE_PREFS = {
  titlesMustMatch: ["Software Engineer", "Backend Engineer"],
  minSalaryUSD: 80000,
};

describe("career-ops-export", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;

  before(async () => {
    env = await withTempDataRoot();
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

  it("isoToMonth formats YYYY-MM", () => {
    assert.equal(isoToMonth("2025-02"), "Feb 2025");
    assert.equal(isoToMonth("2024-12-01"), "Dec 2024");
    assert.equal(isoToMonth("Present"), "Present");
  });

  it("masterToCareerOpsMd emits career-ops layout", () => {
    const md = masterToCareerOpsMd(FIXTURE_MASTER, FIXTURE_PROFILE);
    assert.match(md, /^# Ada Lovelace/m);
    assert.match(md, /ada@example.com/);
    assert.match(md, /## Professional Summary/);
    assert.match(md, /Engineer who likes engines/);
    assert.match(md, /\*\*Languages:\*\* Python, C\+\+, SQL/);
    assert.match(md, /### Analytical Engines Ltd/);
    assert.match(md, /\*\*Senior Engineer\*\* — London, UK/);
    assert.match(md, /Feb 2025 – Present/);
    assert.match(md, /- Built the first program/);
    assert.match(md, /### University of London/);
  });

  it("buildProfileYml includes auth, salary floor, and titles", () => {
    const yml = buildProfileYml(FIXTURE_PROFILE, FIXTURE_PREFS);
    assert.match(yml, /full_name: "Ada Lovelace"|full_name: Ada Lovelace/);
    assert.match(yml, /authorized_in:/);
    assert.match(yml, /- "United States"|- United States/);
    assert.match(yml, /needs_sponsorship: false/);
    assert.match(yml, /needs_future_sponsorship: true/);
    assert.match(yml, /on_ead: true/);
    assert.match(yml, /minimum: "?80000"?/);
    assert.match(yml, /- "Software Engineer"|- Software Engineer/);
    assert.match(yml, /STEM OPT|visa_status:/);
    assert.match(yml, /without EAD or without sponsorship/i);
  });

  it("writes cv.md and profile.yml under data root", async () => {
    const result = await exportCareerOpsUserLayer({
      master: FIXTURE_MASTER,
      profile: FIXTURE_PROFILE,
      prefs: FIXTURE_PREFS,
    });
    assert.ok(existsSync(result.cvPath));
    assert.ok(existsSync(result.profileYmlPath));
    const cv = await readFile(result.cvPath, "utf8");
    const yml = await readFile(result.profileYmlPath, "utf8");
    assert.match(cv, /# Ada Lovelace/);
    assert.match(cv, /Analytical Engines Ltd/);
    assert.doesNotMatch(cv, /Skill inventory/);
    const inventory = await readFile(join(env.dataRoot, "skill-inventory.md"), "utf8");
    assert.match(inventory, /None recorded/);
    assert.match(yml, /80000/);
    assert.match(yml, /Backend Engineer/);
    assert.match(exportSummaryLine(result), /Exported career-ops user layer/);
    assert.match(exportSummaryLine(result), /skill-inventory.md/);
  });

  it("seeds _profile.md once and leaves hand edits alone", async () => {
    const modes = join(env.dataRoot, "modes");
    await mkdir(modes, { recursive: true });
    // Force stub path: no sibling copy when we write after first export.
    const first = await exportCareerOpsUserLayer({
      master: FIXTURE_MASTER,
      profile: FIXTURE_PROFILE,
      prefs: FIXTURE_PREFS,
    });
    assert.ok(existsSync(first.profileMdPath));
    const edited = "# Hand edited profile\n\nDo not overwrite me.\n";
    await writeFile(first.profileMdPath, edited, "utf8");

    const second = await exportCareerOpsUserLayer({
      master: FIXTURE_MASTER,
      profile: FIXTURE_PROFILE,
      prefs: FIXTURE_PREFS,
    });
    const after = await readFile(second.profileMdPath, "utf8");
    assert.equal(after, edited);
    // cv.md still refreshes
    const cv = await readFile(second.cvPath, "utf8");
    assert.match(cv, /Ada Lovelace/);
  });

  it("throws when master CV is empty", async () => {
    await assert.rejects(
      () =>
        exportCareerOpsUserLayer({
          master: normalizeMaster({}),
          profile: FIXTURE_PROFILE,
          prefs: FIXTURE_PREFS,
        }),
      (err) => {
        assert.equal(err.code, "EMPTY_MASTER_CV");
        assert.match(err.message, /Master CV is empty/);
        return true;
      },
    );
  });
});
