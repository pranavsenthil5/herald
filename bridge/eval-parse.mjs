/**
 * Parse career-ops evaluation reports: envelope, score, verdict, Machine Summary.
 */

import { load } from "js-yaml";
import { bandForScore, recommendationFor } from "./score-action.mjs";

const ENVELOPE_RE =
  /<<report-md>>\s*([\s\S]*?)\s*<\s*\/\s*report-md\s*>/i;
const MACHINE_SUMMARY_RE =
  /##\s*Machine Summary\s*\n+```(?:yaml|yml)?\s*\n([\s\S]*?)\n```/i;

/** Prefer the report envelope body when present. */
export function extractReportMarkdown(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const m = text.match(ENVELOPE_RE);
  return m ? m[1].trim() : text;
}

export function parseScore(report) {
  const text = String(report || "");
  const machine = readMachineSummaryRaw(text);
  if (machine && Number.isFinite(Number(machine.score))) {
    return Number(machine.score);
  }
  // Dutch locales sometimes write 4,2/5
  const m =
    text.match(/(\d+(?:[.,]\d+)?)\s*\/\s*5/) ||
    text.match(/VERDICT:\s*(\d+(?:[.,]\d+)?)\s*\/\s*5/i);
  if (!m) return null;
  return Number(String(m[1]).replace(",", "."));
}

export function parseVerdict(report) {
  const text = String(report || "");
  const machine = readMachineSummaryRaw(text);
  if (machine?.final_decision) return String(machine.final_decision).trim().slice(0, 240);

  const m =
    text.match(/VERDICT:\s*[^\n—-]*[—-]\s*([^\n]+)/i) ||
    text.match(/##\s*Verdict[^\n]*\n+([^\n]+)/i) ||
    text.match(/\*\*Verdict:\*\*\s*([^\n]+)/i);
  return m ? m[1].trim().slice(0, 240) : null;
}

function readMachineSummaryRaw(report) {
  const fence = String(report || "").match(MACHINE_SUMMARY_RE)?.[1];
  if (!fence) return null;
  try {
    const raw = load(fence);
    return raw && typeof raw === "object" ? raw : null;
  } catch {
    return null;
  }
}

function strings(v) {
  return Array.isArray(v)
    ? v.map((s) => String(s ?? "").trim()).filter(Boolean)
    : [];
}

function requirementMatches(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 5).filter((row) => row && typeof row === "object").map((row) => ({
    requirement: String(row.requirement ?? "").trim(),
    priority: ["required", "preferred"].includes(row.priority) ? row.priority : null,
    match: ["matched", "partial", "missing"].includes(row.match) ? row.match : null,
    jdEvidence: row.jd_evidence == null ? null : String(row.jd_evidence).trim(),
    candidateEvidence: row.candidate_evidence == null ? null : String(row.candidate_evidence).trim(),
  })).filter((row) => row.requirement);
}

function finiteOrNull(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {unknown} raw
 * @returns {{ min: number, max: number } | null}
 */
function yearsRange(raw) {
  if (raw == null) return null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return { min: raw, max: raw };
  }
  if (typeof raw !== "object") return null;
  const min = finiteOrNull(/** @type {{ min?: unknown }} */ (raw).min);
  const max = finiteOrNull(/** @type {{ max?: unknown }} */ (raw).max);
  if (min == null && max == null) return null;
  const lo = min ?? max;
  const hi = max ?? min;
  return { min: lo, max: hi };
}

function yearsMinimum(range) {
  if (!range || typeof range !== "object") return null;
  const min = finiteOrNull(range.min);
  const max = finiteOrNull(range.max);
  if (min != null) return min;
  return max;
}

function candidateYearsValue(explicit, summary) {
  const fromExplicit = finiteOrNull(explicit);
  if (fromExplicit != null) return fromExplicit;
  return finiteOrNull(summary?.yearsCandidate);
}

function cloneSummary(summary) {
  if (!summary || typeof summary !== "object") return null;
  return {
    ...summary,
    hardStops: Array.isArray(summary.hardStops) ? [...summary.hardStops] : [],
    softGaps: Array.isArray(summary.softGaps) ? [...summary.softGaps] : [],
    requirementMatches: Array.isArray(summary.requirementMatches)
      ? summary.requirementMatches.map((row) => ({ ...row }))
      : [],
  };
}

/**
 * Enforce years and required-skill gates after the model scores a report.
 * A required minimum above candidate YOE becomes Skip at ≤2.0.
 * A missing required skill cannot remain Apply.
 *
 * @param {{
 *   score?: number | null,
 *   summary?: Record<string, unknown> | null,
 *   parsedYears?: { min?: number, max?: number } | null,
 *   candidateYears?: number | null,
 * }} [input]
 */
export function clampEvaluation(input = {}) {
  const summary = cloneSummary(input.summary);
  let score = finiteOrNull(input.score);
  if (score == null) score = finiteOrNull(summary?.score);

  const requiredMin =
    yearsMinimum(summary?.yearsRequired) ?? yearsMinimum(input.parsedYears);
  const candidateYears = candidateYearsValue(input.candidateYears, summary);

  if (
    requiredMin != null &&
    candidateYears != null &&
    requiredMin > candidateYears
  ) {
    score = score == null ? 2 : Math.min(score, 2);
    if (summary) {
      if (!summary.yearsRequired) {
        summary.yearsRequired = { min: requiredMin, max: requiredMin };
      }
      summary.yearsCandidate = candidateYears;
      summary.yearsDelta = candidateYears - requiredMin;
      summary.score = score;
      summary.finalDecision = "Skip";
      const reason = `Required ${requiredMin}+ years vs candidate ${candidateYears} YOE`;
      if (!summary.hardStops.some((stop) => /years/i.test(stop))) {
        summary.hardStops.push(reason);
      }
    }
    return { score, summary, yearsClamped: true, missingRequired: false };
  }

  const missingRequired = Boolean(
    summary?.requirementMatches?.some(
      (row) => row?.priority === "required" && row?.match === "missing",
    ),
  );
  if (missingRequired && score != null && score > 3.9) {
    score = 3.9;
    if (summary) {
      summary.score = score;
      if (!summary.finalDecision || summary.finalDecision === "Apply") {
        summary.finalDecision = "Consider";
      }
    }
  }

  return { score, summary, yearsClamped: false, missingRequired };
}

/**
 * @param {string} report
 * @returns {Record<string, unknown> | null}
 */
export function parseMachineSummary(report) {
  const raw = readMachineSummaryRaw(report);
  if (!raw) return null;
  const evidence =
    raw.score_evidence && typeof raw.score_evidence === "object"
      ? raw.score_evidence
      : {};
  const technicality = String(raw.technicality ?? "")
    .trim()
    .toLowerCase();
  const technicalityFit = String(raw.technicality_fit ?? "")
    .trim()
    .toLowerCase();
  return {
    finalDecision: String(raw.final_decision ?? "").trim() || null,
    score: Number.isFinite(Number(raw.score)) ? Number(raw.score) : null,
    company: String(raw.company ?? "").trim() || null,
    role: String(raw.role ?? "").trim() || null,
    strengths: strings(raw.top_strengths),
    hardStops: strings(raw.hard_stops),
    softGaps: strings(raw.soft_gaps),
    requirementMatches: requirementMatches(raw.requirement_matches),
    eligibility: ["explicit_conflict", "needs_confirmation", "no_stated_conflict"].includes(raw.eligibility) ? raw.eligibility : null,
    eligibilityReason: String(raw.eligibility_reason ?? "").trim() || null,
    confidence: ["High", "Medium", "Low"].includes(raw.confidence) ? raw.confidence : null,
    confidenceReason: String(raw.confidence_reason ?? "").trim() || null,
    confidenceGaps: strings(raw.confidence_gaps),
    scoreEvidence: evidence,
    requirementImportance: Array.isArray(raw.requirement_importance)
      ? raw.requirement_importance
      : [],
    yearsRequired: yearsRange(raw.years_required),
    yearsCandidate: finiteOrNull(raw.years_candidate),
    yearsDelta: finiteOrNull(raw.years_delta),
    technicality: ["low", "medium", "high"].includes(technicality)
      ? technicality
      : null,
    technicalityFit: ["strong", "partial", "weak"].includes(technicalityFit)
      ? technicalityFit
      : null,
  };
}

/**
 * Enrich a parsed evaluation with band + recommended action.
 * Applies the years / required-skill clamp before mapping the score.
 * @param {{
 *   score: number | null,
 *   reportMd: string,
 *   summary?: Record<string, unknown> | null,
 *   parsedYears?: { min?: number, max?: number } | null,
 *   candidateYears?: number | null,
 * }} input
 */
export function enrichEvaluationMeta(input) {
  const parsedSummary = input.summary ?? parseMachineSummary(input.reportMd);
  const clamped = clampEvaluation({
    score: input.score,
    summary: parsedSummary,
    parsedYears: input.parsedYears,
    candidateYears: input.candidateYears,
  });
  const score = clamped.score;
  const summary = clamped.summary;
  const band = bandForScore(score);
  const hardStop = Boolean(summary?.hardStops?.length) || clamped.yearsClamped;
  const action =
    recommendationFor(score, { hardStop }) ||
    summary?.finalDecision ||
    band?.decision ||
    null;
  return {
    score,
    summary,
    band: band
      ? { id: band.id, label: band.label, decision: band.decision, min: band.min }
      : null,
    action,
  };
}
