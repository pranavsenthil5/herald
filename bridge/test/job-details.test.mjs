import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { withTempDataRoot } from "./helpers.mjs";
import {
  classifyHeading,
  parseJd,
  parseSections,
} from "../job-details.mjs";

const GREENHOUSE_STYLE = `About the role
We are building the payments platform for the next decade.

What you'll do
- Design and ship backend services
- Own reliability of the ledger
- Mentor other engineers

What we're looking for
5+ years of experience building distributed systems
Strong Go or Python
Experience with PostgreSQL

Nice to have
Kubernetes
Rust

Benefits
Salary range: $150,000 - $190,000 per year
Health, dental and vision
Unlimited PTO

About Acme
Acme is a fintech company.

Equal Opportunity Employer
We do not discriminate.`;

function keys(text) {
  return parseSections(text).sections.map((s) => s.key);
}

describe("classifyHeading", () => {
  it("matches whole-line headings across phrasings", () => {
    const cases = [
      ["Requirements", "requirements"],
      ["## Basic Qualifications", "requirements"],
      ["**What We're Looking For**", "requirements"],
      ["What we’re looking for:", "requirements"],
      ["YOU HAVE:", "requirements"],
      ["Who you are", "requirements"],
      ["Minimum Qualifications", "requirements"],
      ["Preferred Qualifications", "preferred"],
      ["Nice-to-haves", "preferred"],
      ["Bonus points", "preferred"],
      ["What you'll do", "responsibilities"],
      ["Key Responsibilities", "responsibilities"],
      ["A day in the life", "responsibilities"],
      ["Benefits & Perks", "benefits"],
      ["What we offer", "benefits"],
      ["About the role", "overview"],
      ["Job Description", "overview"],
      ["About Acme", "about_company"],
      ["About us", "about_company"],
      ["Equal Opportunity Employer", "legal"],
      ["How to apply", "apply"],
      ["Requisitos", "requirements"],
      ["Beneficios", "benefits"],
      ["Funções", "responsibilities"],
      ["岗位职责", "responsibilities"],
      ["任职要求", "requirements"],
      ["応募資格", "requirements"],
    ];
    for (const [line, key] of cases) {
      assert.equal(classifyHeading(line)?.key, key, line);
    }
  });

  it("does not treat prose lines that start with a keyword as headings", () => {
    for (const line of [
      "Requirements include Python and Kubernetes.",
      "Gather and document requirements with stakeholders",
      "You will have the chance to work on many things and grow quickly",
      "Benefits are reviewed annually and may change.",
      "We offer competitive pay.",
      "About you, we know you love shipping things quickly and safely",
    ]) {
      assert.equal(classifyHeading(line), null, line);
    }
  });

  it("keeps 'about you' and 'about the role' out of about_company", () => {
    assert.equal(classifyHeading("About you")?.key, "requirements");
    assert.equal(classifyHeading("About the role")?.key, "overview");
  });
});

describe("parseSections", () => {
  it("splits a Greenhouse-style posting into canonical sections", () => {
    const { sections } = parseSections(GREENHOUSE_STYLE);
    assert.deepEqual(
      sections.map((s) => s.key),
      [
        "overview",
        "responsibilities",
        "requirements",
        "preferred",
        "benefits",
        "about_company",
        "legal",
      ],
    );
    const byKey = Object.fromEntries(sections.map((s) => [s.key, s]));
    assert.equal(byKey.legal.collapsed, true);
    assert.equal(byKey.about_company.collapsed, true);
    assert.equal(byKey.requirements.collapsed, false);
  });

  it("keeps explicit bullets as list items", () => {
    const { sections } = parseSections(GREENHOUSE_STYLE);
    const resp = sections.find((s) => s.key === "responsibilities");
    assert.equal(resp.blocks[0].type, "ul");
    assert.deepEqual(resp.blocks[0].items, [
      "Design and ship backend services",
      "Own reliability of the ledger",
      "Mentor other engineers",
    ]);
  });

  it("turns runs of plain short lines in list-like sections into a list", () => {
    const { sections } = parseSections(GREENHOUSE_STYLE);
    const req = sections.find((s) => s.key === "requirements");
    assert.equal(req.blocks[0].type, "ul");
    assert.equal(req.blocks[0].items.length, 3);
    // Overview is prose, never converted.
    const overview = sections.find((s) => s.key === "overview");
    assert.equal(overview.blocks[0].type, "p");
  });

  it("does not turn an intro line ending in a colon into a bullet", () => {
    const text = `Requirements
You should have:
Python
SQL
Docker

Benefits
Great team`;
    const req = parseSections(text).sections.find((s) => s.key === "requirements");
    assert.equal(req.blocks[0].type, "p");
    assert.equal(req.blocks[0].text, "You should have:");
    assert.equal(req.blocks[1].type, "ul");
  });

  it("handles bullet glyph variants and numbering", () => {
    const text = `Requirements
• Python
· SQL
1. Docker
2) Linux

Benefits
- Health`;
    const req = parseSections(text).sections.find((s) => s.key === "requirements");
    assert.deepEqual(req.blocks[0].items, ["Python", "SQL", "Docker", "Linux"]);
  });

  it("falls back to a single Description section with fewer than two headings", () => {
    const text = `We are hiring a designer.

Requirements
Portfolio of work.
Some more prose here.`;
    const { sections, recognized } = parseSections(text);
    assert.equal(recognized, 1);
    assert.deepEqual(
      sections.map((s) => s.key),
      ["description"],
    );
  });

  it("keeps unrecognised bold headings as sub-headings inside the section", () => {
    const text = `Requirements
**Technical**
- Python
**Soft skills**
- Communication

Benefits
- Health`;
    const req = parseSections(text).sections.find((s) => s.key === "requirements");
    assert.deepEqual(
      req.blocks.map((b) => (b.type === "h" ? `h:${b.text}` : b.type)),
      ["h:Technical", "ul", "h:Soft skills", "ul"],
    );
  });

  it("merges repeated headings into one section", () => {
    const text = `Requirements
- A

Benefits
- B

Requirements
- C`;
    const secs = parseSections(text).sections;
    assert.equal(secs.filter((s) => s.key === "requirements").length, 1);
    assert.deepEqual(secs.find((s) => s.key === "requirements").blocks[0].items, ["A", "C"]);
  });

  it("recognises Spanish headings", () => {
    assert.deepEqual(
      keys(`Funciones\n- Programar\n\nRequisitos\n- Python\n\nBeneficios\n- Seguro`),
      ["responsibilities", "requirements", "benefits"],
    );
  });

  it("returns no sections for empty text", () => {
    assert.deepEqual(parseSections("").sections, []);
  });
});

describe("parseJd facts", () => {
  it("extracts workplace, employment type, years and compensation", () => {
    const { facts } = parseJd(
      `${GREENHOUSE_STYLE}\nThis is a fully remote, full-time role.`,
    );
    assert.equal(facts.workplace, "remote");
    assert.equal(facts.employmentType, "Full-time");
    assert.equal(facts.yearsExperience.min, 5);
    assert.ok(facts.compensation[0].includes("150,000"));
  });

  it("prefers labelled key/value lines", () => {
    const { facts } = parseJd(
      "Work model: Hybrid\nEmployment type: Contract\nWe like remote teams.",
    );
    assert.equal(facts.workplace, "hybrid");
    assert.equal(facts.employmentType, "Contract");
  });

  it("uses the stored location when it names the workplace", () => {
    const { facts } = parseJd("Build things.", { known: { location: "Remote - US" } });
    assert.equal(facts.workplace, "remote");
  });

  it("does not infer remote from incidental wording", () => {
    const { facts } = parseJd("You will collaborate with remote teams on code.");
    assert.equal(facts.workplace, undefined);
  });

  it("uses an injected comp extractor when provided", () => {
    const { facts } = parseJd("Pay is competitive.", {
      extractComp: () => ({ annual: [{ raw: "USD 100k-120k", nonSalary: false }], nonAnnual: null }),
    });
    assert.deepEqual(facts.compensation, ["USD 100k-120k"]);
  });

  it("strips control characters and CRLF", () => {
    const { text } = parseJd("Hello\r\nWorld\u0007\n\n\n\nEnd");
    assert.equal(text, "Hello\nWorld\n\nEnd");
  });
});

describe("getJobDetail cache", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../db.mjs")} */
  let db;
  /** @type {typeof import("../job-details.mjs")} */
  let jd;

  before(async () => {
    env = await withTempDataRoot();
    db = await import("../db.mjs");
    jd = await import("../job-details.mjs");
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

  function seedJob() {
    db.upsertInboxJobs([
      { url: "https://jobs.example.com/1", company: "Acme", role: "Engineer", location: "Remote" },
    ]);
    return db.listInboxJobs()[0];
  }

  it("fetches once, then serves from cache", async () => {
    const job = seedJob();
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { state: "ok", text: GREENHOUSE_STYLE };
    };
    const a = await jd.getJobDetail(job.id, { fetcher, extractComp: null });
    const b = await jd.getJobDetail(job.id, { fetcher, extractComp: null });
    assert.equal(calls, 1);
    assert.equal(a.state, "ok");
    assert.ok(a.sections.length >= 5);
    assert.deepEqual(a.sections, b.sections);
    assert.equal(jd.getCachedJdText(job.id)?.startsWith("About the role"), true);
  });

  it("refresh bypasses the cache", async () => {
    const job = seedJob();
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { state: "ok", text: GREENHOUSE_STYLE };
    };
    await jd.getJobDetail(job.id, { fetcher, extractComp: null });
    await jd.getJobDetail(job.id, { fetcher, extractComp: null, refresh: true });
    assert.equal(calls, 2);
  });

  it("maps a closed posting and caches it", async () => {
    const job = seedJob();
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { state: "closed", evidence: "HTTP 404" };
    };
    const a = await jd.getJobDetail(job.id, { fetcher });
    await jd.getJobDetail(job.id, { fetcher });
    assert.equal(a.state, "closed");
    assert.equal(a.evidence, "HTTP 404");
    assert.equal(calls, 1);
    assert.equal(jd.getCachedJdText(job.id), null);
  });

  it("caches a miss only for the TTL, then retries", async () => {
    const job = seedJob();
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return calls === 1 ? { state: "miss" } : { state: "ok", text: GREENHOUSE_STYLE };
    };
    const a = await jd.getJobDetail(job.id, { fetcher, extractComp: null });
    assert.equal(a.state, "miss");
    const b = await jd.getJobDetail(job.id, { fetcher, extractComp: null });
    assert.equal(b.state, "miss");
    assert.equal(calls, 1);
    const c = await jd.getJobDetail(job.id, { fetcher, extractComp: null, missTtlMs: -1 });
    assert.equal(c.state, "ok");
    assert.equal(calls, 2);
  });

  it("dedupes concurrent fetches for the same job", async () => {
    const job = seedJob();
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { state: "ok", text: GREENHOUSE_STYLE };
    };
    await Promise.all([
      jd.getJobDetail(job.id, { fetcher, extractComp: null }),
      jd.getJobDetail(job.id, { fetcher, extractComp: null }),
    ]);
    assert.equal(calls, 1);
  });

  it("throws a 404-tagged error for an unknown job", async () => {
    await assert.rejects(
      () => jd.getJobDetail(9999, { fetcher: async () => ({ state: "miss" }) }),
      (err) => err.status === 404,
    );
  });

  it("resolves freehire go URLs before Career Ops fetches the JD", async () => {
    db.ingestOfferToInbox({
      url: "https://freehire.me/api/v1/go/role-acme",
      company: "Acme",
      role: "Engineer",
      labels: { source: "freehire", freehireSlug: "role-acme" },
      externalIds: { freehireSlug: "role-acme" },
    });
    const job = db.listInboxJobs()[0];
    const seen = [];
    const detail = await jd.getJobDetail(job.id, {
      extractComp: null,
      resolveUrl: async (url) => {
        assert.equal(url, job.url);
        return "https://jobs.ashbyhq.com/acme/role-acme";
      },
      fetcher: async (url) => {
        seen.push(url);
        return { state: "ok", text: GREENHOUSE_STYLE, source: "fetch-jd" };
      },
    });
    assert.deepEqual(seen, ["https://jobs.ashbyhq.com/acme/role-acme"]);
    assert.equal(detail.state, "ok");
    assert.equal(detail.source, "fetch-jd");
    assert.equal(jd.getCachedJdText(job.id)?.includes("payments platform"), true);
  });

  it("retries a cached freehire miss that was fetched from the go URL", async () => {
    db.ingestOfferToInbox({
      url: "https://freehire.me/api/v1/go/retry-acme",
      company: "Acme",
      role: "Engineer",
      labels: { source: "freehire", freehireSlug: "retry-acme" },
      externalIds: { freehireSlug: "retry-acme" },
    });
    const job = db.listInboxJobs()[0];
    db.upsertJobDetailRow(job.id, { state: "miss" });
    let calls = 0;
    const detail = await jd.getJobDetail(job.id, {
      extractComp: null,
      resolveUrl: async () => "https://jobs.lever.co/acme/retry-acme",
      fetcher: async (url) => {
        calls += 1;
        assert.equal(url, "https://jobs.lever.co/acme/retry-acme");
        return { state: "ok", text: GREENHOUSE_STYLE, source: "fetch-jd" };
      },
    });
    assert.equal(calls, 1);
    assert.equal(detail.state, "ok");
  });
});
