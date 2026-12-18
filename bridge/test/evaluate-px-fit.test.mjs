import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { withTempDataRoot } from "./helpers.mjs";

describe("px-fit slim evaluate prompt", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../evaluate.mjs")} */
  let evaluate;
  /** @type {typeof import("../paths.mjs")} */
  let paths;

  before(async () => {
    env = await withTempDataRoot();
    paths = await import("../paths.mjs");
    await paths.ensureDataLayout();
    evaluate = await import("../evaluate.mjs");
  });

  after(async () => {
    await env.cleanup();
  });

  it("ships modes/px-fit.md under overlay (or synced codeRoot)", () => {
    const fit = paths.resolveCodeOrOverlay("modes", "px-fit.md");
    assert.equal(existsSync(fit), true);
    assert.equal(evaluate.PX_FIT_MODE_FILE, "modes/px-fit.md");
  });

  it("buildCodexEvalPrompt uses px-fit and omits oferta/_shared", async () => {
    const prompt = await evaluate.buildCodexEvalPrompt({
      jdText: "Build APIs in Go.\nMust have: Go, PostgreSQL.",
      job: {
        company: "Acme",
        role: "Backend Engineer",
        url: "https://jobs.example.com/1",
      },
    });
    assert.match(prompt, /--- modes\/px-fit\.md ---/);
    assert.match(prompt, /slim job-fit evaluator/i);
    assert.match(prompt, /Build APIs in Go/);
    assert.match(prompt, /Years of experience/i);
    assert.match(prompt, /Technicality/i);
    assert.match(prompt, /Evidence density/i);
    assert.match(prompt, /Applied AI vs research ML/i);
    assert.match(prompt, /Work authorization \/ EAD \/ sponsorship/i);
    assert.match(prompt, /Defense and security-sensitive roles/i);
    assert.match(prompt, /temporary visa\/EAD\/OPT/);
    assert.match(prompt, /without EAD or sponsorship/i);
    assert.match(prompt, /years_candidate/);
    assert.match(prompt, /technicality_fit/);
    assert.match(prompt, /minimum above candidate YOE/i);
    assert.match(prompt, /including \*\*3\+\*\*/);
    assert.match(prompt, /work, project, or internship evidence/i);
    assert.match(prompt, /skills-line mention with no supporting work/i);
    assert.match(prompt, /Skill inventory/i);
    assert.match(prompt, /--- skill-inventory.md ---/);
    assert.match(prompt, /Comfortable, Strong, or Expert/);
    assert.match(prompt, /professional years/);
    assert.match(prompt, /model development|benchmarking|supervised/i);
    assert.doesNotMatch(prompt, /--- modes\/oferta\.md ---/);
    assert.doesNotMatch(prompt, /--- modes\/_shared\.md ---/);
    assert.doesNotMatch(prompt, /## Block F/i);
    assert.doesNotMatch(prompt, /## Block G/i);
  });

  it("buildCodexEvalPrompt includes applied-AI confidence from profile when present", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(paths.dataRoot(), "modes"), { recursive: true });
    await writeFile(
      join(paths.dataRoot(), "modes", "_profile.md"),
      "# User Profile Context\n\n## Applied AI confidence (evaluation)\nThin LLM/agent/MCP bullets still recommend Apply.\n",
      "utf8",
    );
    const prompt = await evaluate.buildCodexEvalPrompt({
      jdText: "Build LLM agents and MCP tools.",
      job: { company: "Acme", role: "Applied AI Engineer" },
    });
    assert.match(prompt, /--- modes\/_profile\.md ---/);
    assert.match(prompt, /Applied AI confidence/i);
    assert.match(prompt, /Thin LLM\/agent\/MCP bullets still recommend Apply/);
  });

  it("formatParsedJdYearsLine formats ranges", () => {
    assert.equal(
      evaluate.formatParsedJdYearsLine({ min: 3, max: 5 }),
      "Parsed JD years (heuristic): 3–5",
    );
    assert.equal(
      evaluate.formatParsedJdYearsLine({ min: 5, max: 5 }),
      "Parsed JD years (heuristic): 5+",
    );
    assert.equal(evaluate.formatParsedJdYearsLine(null), null);
  });

  it("buildCodexEvalPrompt injects parsed JD years when provided", async () => {
    const prompt = await evaluate.buildCodexEvalPrompt({
      jdText: "3+ years of Go experience.\nBuild APIs.",
      job: {
        company: "Acme",
        role: "Backend Engineer",
        url: "https://jobs.example.com/1",
      },
      parsedYears: { min: 3, max: 5 },
    });
    assert.match(prompt, /Parsed JD years \(heuristic\): 3–5/);
  });

  it("buildCodexEvalPrompt includes location and JD facts", async () => {
    const prompt = await evaluate.buildCodexEvalPrompt({
      jdText: "Build LLM agents and ship product features.",
      job: {
        company: "Acme",
        role: "Applied AI Engineer",
        location: "Remote, US",
        url: "https://jobs.example.com/ai",
      },
      parsedYears: { min: 2, max: 4 },
      facts: {
        workplace: "remote",
        employmentType: "full_time",
        compensation: ["$120,000 - $150,000"],
        yearsExperience: { min: 2, max: 4 },
      },
    });
    assert.match(
      prompt,
      /Context: Acme \| Applied AI Engineer \| Remote, US \| https:\/\/jobs\.example\.com\/ai/,
    );
    assert.match(prompt, /Parsed JD years \(heuristic\): 2–4/);
    assert.match(prompt, /Parsed JD facts \(heuristic\):/);
    assert.match(prompt, /- workplace: remote/);
    assert.match(prompt, /- employment_type: full_time/);
    assert.match(prompt, /- compensation: \$120,000 - \$150,000/);
    assert.doesNotMatch(prompt, /yearsExperience/);
    assert.match(prompt, /Build LLM agents and ship product features/);
  });

  it("formatJobContextHeader and formatJdFactsBlock helpers", () => {
    assert.equal(
      evaluate.formatJobContextHeader({
        company: "Acme",
        role: "Eng",
        location: "NYC",
        url: "https://x.test/1",
      }),
      "Acme | Eng | NYC | https://x.test/1",
    );
    assert.equal(evaluate.formatJdFactsBlock(null), null);
    assert.equal(
      evaluate.formatJdFactsBlock({ yearsExperience: { min: 3, max: 3 } }),
      null,
    );
    assert.match(
      evaluate.formatJdFactsBlock({ workplace: "hybrid" }),
      /workplace: hybrid/,
    );
  });
});

describe("resolveJdForEvaluation", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../evaluate.mjs")} */
  let evaluate;
  /** @type {typeof import("../db.mjs")} */
  let db;

  before(async () => {
    env = await withTempDataRoot();
    const paths = await import("../paths.mjs");
    await paths.ensureDataLayout();
    db = await import("../db.mjs");
    evaluate = await import("../evaluate.mjs");
  });

  after(async () => {
    await env.cleanup();
  });

  it("uses explicit jdText without fetching", async () => {
    let fetched = false;
    const resolved = await evaluate.resolveJdForEvaluation({
      job: { id: 99 },
      jdText: "  Must have Go and PostgreSQL.  ",
      getDetail: async () => {
        fetched = true;
        return { state: "ok" };
      },
      getCachedFacts: () => ({ workplace: "remote" }),
    });
    assert.equal(fetched, false);
    assert.equal(resolved.jdBody, "Must have Go and PostgreSQL.");
    assert.equal(resolved.detailState, "provided");
    assert.equal(resolved.facts?.workplace, "remote");
  });

  it("fetches via getDetail and returns cached body", async () => {
    const phases = [];
    const logs = [];
    const resolved = await evaluate.resolveJdForEvaluation({
      job: { id: 7 },
      getDetail: async (id, opts) => {
        assert.equal(id, 7);
        assert.deepEqual(opts, {});
        return {
          state: "ok",
          facts: { employmentType: "full_time" },
        };
      },
      getCachedText: (id) => {
        assert.equal(id, 7);
        return "About the role\nShip APIs in TypeScript.";
      },
      onStatus: (phase) => phases.push(phase),
      onLine: (_stream, line) => logs.push(line),
    });
    assert.deepEqual(phases, ["fetching_jd"]);
    assert.match(logs.join("\n"), /Fetching job description/);
    assert.equal(resolved.detailState, "ok");
    assert.match(resolved.jdBody, /Ship APIs in TypeScript/);
    assert.equal(resolved.facts?.employmentType, "full_time");
  });

  it("fails closed/miss without treating header as JD", async () => {
    await assert.rejects(
      () =>
        evaluate.resolveJdForEvaluation({
          job: { id: 1, company: "Acme", role: "Eng", url: "https://x.test" },
          getDetail: async () => ({ state: "closed", evidence: "HTTP 404" }),
          getCachedText: () => null,
        }),
      (err) =>
        err?.code === "JD_UNAVAILABLE" &&
        err?.detailState === "closed" &&
        /closed/i.test(err.message),
    );

    await assert.rejects(
      () =>
        evaluate.resolveJdForEvaluation({
          job: { id: 2 },
          getDetail: async () => ({ state: "miss" }),
          getCachedText: () => null,
        }),
      (err) =>
        err?.code === "JD_UNAVAILABLE" &&
        err?.detailState === "miss" &&
        /Could not fetch job description/i.test(err.message),
    );

    await assert.rejects(
      () => evaluate.resolveJdForEvaluation({}),
      (err) => err?.code === "JD_UNAVAILABLE",
    );
  });

  it("evaluateJob fails JD_UNAVAILABLE before spawning the model", async () => {
    db.upsertInboxJobs([
      {
        url: "https://jobs.example.com/eval-jd-miss",
        company: "Acme",
        role: "Engineer",
        location: "Remote",
      },
    ]);
    const job = db
      .listInboxJobs()
      .find((j) => j.url === "https://jobs.example.com/eval-jd-miss");
    assert.ok(job?.id);

    await assert.rejects(
      () =>
        evaluate.evaluateJob({
          jobId: job.id,
          provider: "chatgpt",
          skipGates: true,
          moveToEvaluate: false,
          getDetail: async () => ({ state: "miss" }),
        }),
      (err) => err?.code === "JD_UNAVAILABLE",
    );
  });
});
