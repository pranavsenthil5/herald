import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractReportMarkdown,
  parseScore,
  parseVerdict,
  parseMachineSummary,
  enrichEvaluationMeta,
  clampEvaluation,
} from "../eval-parse.mjs";

const REPORT = `<<report-md>>
# Evaluation: Acme — Engineer

## Machine Summary
\`\`\`yaml
company: Acme
role: Engineer
score: 4.2
final_decision: Apply
years_required:
  min: 3
  max: 5
years_candidate: 2.6
years_delta: -0.4
technicality: medium
technicality_fit: partial
requirement_matches:
  - requirement: Go APIs
    priority: required
    match: matched
    jd_evidence: Go required
    candidate_evidence: Acme API work
eligibility: needs_confirmation
eligibility_reason: Confirm program access
confidence: Medium
confidence_reason: Clearance policy unstated
top_strengths:
  - Platform experience
soft_gaps:
  - No Kafka
hard_stops: []
\`\`\`

## Verdict
Strong fit for platform work.
<</report-md>>
VERDICT: 4.2/5 — Strong platform fit
`;

const MATCHED_REPORT = REPORT.replace("min: 3", "min: 2").replace(
  "years_delta: -0.4",
  "years_delta: 0.6",
);

const UNSPECIFIED_YEARS_REPORT = `<<report-md>>
# Evaluation: Acme — Engineer

## Machine Summary
\`\`\`yaml
company: Acme
role: Engineer
score: 4.1
final_decision: Apply
years_required: null
years_candidate: 2.6
years_delta: null
requirement_matches:
  - requirement: Go APIs
    priority: required
    match: matched
    jd_evidence: Go required
    candidate_evidence: Acme API work
hard_stops: []
\`\`\`
<</report-md>>
`;

const MISSING_REQUIRED_REPORT = `<<report-md>>
# Evaluation: Acme — Engineer

## Machine Summary
\`\`\`yaml
company: Acme
role: Engineer
score: 4.2
final_decision: Apply
years_required:
  min: 2
  max: 4
years_candidate: 2.6
years_delta: 0.6
requirement_matches:
  - requirement: Design systems
    priority: required
    match: missing
    jd_evidence: Experience working with design systems
    candidate_evidence: null
  - requirement: TypeScript
    priority: required
    match: matched
    jd_evidence: Strong TypeScript
    candidate_evidence: Herald TypeScript work
hard_stops: []
\`\`\`
<</report-md>>
`;

describe("eval-parse", () => {
  it("extracts the report envelope", () => {
    const md = extractReportMarkdown(REPORT);
    assert.match(md, /Machine Summary/);
    assert.ok(!md.includes("<<report-md>>"));
  });

  it("parses score and verdict from Machine Summary", () => {
    const md = extractReportMarkdown(REPORT);
    assert.equal(parseScore(md), 4.2);
    assert.equal(parseVerdict(md), "Apply");
    const summary = parseMachineSummary(md);
    assert.equal(summary.score, 4.2);
    assert.deepEqual(summary.strengths, ["Platform experience"]);
  });

  it("parses YOE and technicality fields from Machine Summary", () => {
    const md = extractReportMarkdown(REPORT);
    const summary = parseMachineSummary(md);
    assert.deepEqual(summary.yearsRequired, { min: 3, max: 5 });
    assert.equal(summary.yearsCandidate, 2.6);
    assert.equal(summary.yearsDelta, -0.4);
    assert.equal(summary.technicality, "medium");
    assert.equal(summary.technicalityFit, "partial");
    assert.equal(summary.requirementMatches[0].candidateEvidence, "Acme API work");
    assert.equal(summary.eligibility, "needs_confirmation");
    assert.equal(summary.confidence, "Medium");
  });

  it("enriches with score band action", () => {
    const md = extractReportMarkdown(MATCHED_REPORT);
    const meta = enrichEvaluationMeta({ score: 4.2, reportMd: md });
    assert.equal(meta.score, 4.2);
    assert.equal(meta.band?.id, "apply");
    assert.equal(meta.action, "Apply");
  });

  it("clamps a 3+ years bar against 2.6 YOE to Skip", () => {
    const md = extractReportMarkdown(REPORT);
    const summary = parseMachineSummary(md);
    const clamped = clampEvaluation({
      score: 4.2,
      summary,
      candidateYears: 2.6,
    });
    assert.equal(clamped.score, 2);
    assert.equal(clamped.yearsClamped, true);
    assert.equal(clamped.summary.finalDecision, "Skip");
    assert.match(clamped.summary.hardStops.join(" "), /Required 3\+ years vs candidate 2.6 YOE/);

    const meta = enrichEvaluationMeta({
      score: 4.2,
      reportMd: md,
      candidateYears: 2.6,
    });
    assert.equal(meta.score, 2);
    assert.equal(meta.action, "Skip");
    assert.equal(meta.band?.decision, "Skip");
  });

  it("uses cached JD years when the summary left years unspecified", () => {
    const md = extractReportMarkdown(UNSPECIFIED_YEARS_REPORT);
    const meta = enrichEvaluationMeta({
      score: 4.1,
      reportMd: md,
      parsedYears: { min: 3, max: 3 },
      candidateYears: 2.6,
    });
    assert.equal(meta.score, 2);
    assert.equal(meta.action, "Skip");
    assert.equal(meta.summary.yearsRequired.min, 3);
  });

  it("caps Apply at Consider when a required skill is missing", () => {
    const md = extractReportMarkdown(MISSING_REQUIRED_REPORT);
    const meta = enrichEvaluationMeta({
      score: 4.2,
      reportMd: md,
      candidateYears: 2.6,
    });
    assert.equal(meta.score, 3.9);
    assert.equal(meta.action, "Consider");
    assert.equal(meta.summary.finalDecision, "Consider");
  });

  it("leaves a 2+ match with required skills matched unchanged", () => {
    const md = extractReportMarkdown(MATCHED_REPORT);
    const meta = enrichEvaluationMeta({
      score: 4.2,
      reportMd: md,
      candidateYears: 2.6,
    });
    assert.equal(meta.score, 4.2);
    assert.equal(meta.action, "Apply");
    assert.equal(meta.summary.finalDecision, "Apply");
  });
});
