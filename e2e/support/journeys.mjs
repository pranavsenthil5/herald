import { expect } from "./fixtures.mjs";

export async function capture(request, overrides = {}) {
  const response = await request.post("/api/capture", { data: {
    company: "Fixture Labs", role: "Platform Engineer",
    url: "https://jobs.example.test/platform", ...overrides,
  } });
  await expect(response).toBeOK();
  return (await response.json()).job;
}
export async function jobs(request) {
  return (await (await request.get("/api/jobs")).json()).jobs;
}
export async function setStatus(request, job, status) {
  await expect(await request.patch(`/api/jobs/${job.id}/status`, { data: { status } })).toBeOK();
}
export async function readyEnvironment(page, ok = true) {
  await page.route("**/api/environment", route => route.fulfill({ json: {
    checks: [{
      id: "node",
      label: "Node.js",
      severity: "required",
      ok,
      detail: ok ? "Fixture ready" : "Fixture missing",
      installUrl: "https://nodejs.org",
    }],
  } }));
}
export function evaluationReport(score = 4.5) {
  return `<<report-md>>
# Evaluation
## Machine Summary
\`\`\`yaml
score: ${score}
final_decision: ${score > 3.9 ? "Apply" : "Skip"}
years_required: null
years_candidate: 5
requirement_matches:
  - requirement: TypeScript
    priority: required
    match: matched
    jd_evidence: TypeScript required
    candidate_evidence: Built TypeScript APIs
top_strengths:
  - Strong API experience
soft_gaps: []
hard_stops: []
\`\`\`
<</report-md>>
VERDICT: ${score}/5 — API experience matches
`;
}
export async function configureAI(request, provider, report = () => evaluationReport()) {
  await expect(await request.put("/api/cv/master", { data: { summary: "Built TypeScript APIs for five years." } })).toBeOK();
  provider.route("POST", "/v1/chat/completions", ({ body }) => {
    expect(body.messages.length).toBeGreaterThan(0);
    return { contentType: "text/event-stream", raw:
      `data: ${JSON.stringify({ choices: [{ delta: { content: report(body) }, finish_reason: null }] })}\n\n` +
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n` };
  });
  await expect(await request.put("/api/ai/settings", { data: {
    provider: "chatgpt", apiKey: "fixture-key", baseUrl: provider.url + "/v1", model: "fixture-model",
  } })).toBeOK();
}
