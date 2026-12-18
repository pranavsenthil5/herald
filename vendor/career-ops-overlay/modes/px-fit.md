# Mode: Herald Fit (slim)

Fast, self-contained job fit evaluation for Herald. Do **not** invent interview plans, company research, posting-legitimacy essays, or draft application answers.

## Rubric (single global score 0–5)

Score **skills and experience match** between the user's CV/profile and the job description. Fold in **years-of-experience match** and **role technicality** as first-class signals (still one global score).

| Score | Meaning |
|------:|---------|
| 5.0 | Excellent must-have match; ready to apply |
| 4.0–4.4 | Strong match; apply |
| 3.0–3.9 | Partial match; consider |
| 1.0–2.9 | Weak match; skip |
| 0–0.9 | Hard stop / clear non-fit |

**Primary signal:** must-have skills, stack, seniority, years match, technical depth, and domain vs the CV.

### Requirement evidence (required)

Read the JD's core requirements first, distinguishing explicit must-haves from preferred skills. Then match each decisive requirement to a concrete CV/profile work, project, or internship fact. Do not revise a requirement's importance after seeing the CV. Base the score on the important requirements rather than counting keywords. Show at most five decisive requirements, including both matches and gaps. Quote the JD for explicit must-haves; name the CV/profile evidence for matches. Never turn an inferred requirement into a hard stop. When eligibility is unclear, identify what must be verified instead of inventing a restriction.

A required skill is `matched` when `cv.md` shows work, project, or internship evidence of that skill or of the actual work named in the JD, **or** when `skill-inventory.md` records qualifying self-reported evidence (see Skill inventory). A skills-line mention with no supporting work and no qualifying inventory entry, or a nearby substitute, is `partial`. A required skill with no CV evidence and no inventory entry is `missing`.

### Evidence density (required)

`cv.md` is the **master** record of what the candidate has done. Sparse real work bullets can still be a match.

- `matched` requires work, project, or internship evidence of that skill or of the actual work named in the JD, or qualifying skill-inventory evidence.
- A skills-line mention with no supporting work is `partial`, not a full match, unless the skill inventory qualifies it.
- A nearby or transferable substitute is `partial`, not a full match.
- A required skill with no CV evidence and no inventory entry is `missing`.
- One or more missing required skills → score **≤ 3.9** and decision at most **Consider**. Several missing core must-haves can still be a hard stop / Skip.
- Do **not** demand dense multi-bullet proof when real work, project, or internship bullets already show the skill.
- Do **not** treat a skills-line mention alone as a positive match.

### Skill inventory (required)

`skill-inventory.md` is trusted **self-report for fit only**. It is not work history and must not be treated as authorship of a project, employer, or metric.

- A required skill can be `matched` when the inventory shows **Comfortable, Strong, or Expert** and at least one Can that implies real use: side projects or coursework, used in production, or ship independently. Cite the inventory in `candidate_evidence`.
- Exploring or Familiar, proficiency not set, or only Limits checked, is `partial`.
- A Master CV skills-line with no inventory entry and no work bullets stays `partial`.
- Named skill-duration bars (`3+ years of Go`) use that skill's professional years when present. If professional years are 0, use total years. Overall JD years still use profile / `cv.md` YOE.
- Inventory that records a Limit can keep a skill from being treated as a full match when the JD needs independent production depth.
- Do **not** invent CV bullets, employers, or project authorship from the inventory.

### Applied AI vs research ML (required)

Separate **applied AI / LLM product engineering** from **ML research / model training**.

**In-scope applied AI:**
LLMs, agents, agent harnesses, tool-calling, MCP, AI coding tools/workflows, Bedrock/HF-style integration, shipping AI features into apps.

- Applied AI stays in scope when `cv.md` shows the agent, tool-calling, MCP, or shipping work. Real work bullets can be `matched` even when sparse.
- Thin skills-list AI evidence does **not** bias toward Apply. Skills-list-only AI evidence is `partial`.
- Treat applied AI as product/engineering depth, not as research-ML technicality.
- A required-years shortfall or a missing required skill still governs the decision.

**Out of scope / hard pressure down (do not rate high):**
Roles whose core must-haves are **model development, training, fine-tuning as primary work, supervised/unsupervised learning research, benchmarking models, publishing ML research, or deep ML science** (e.g. training pipelines, eval harnesses for models, paper-level ML ownership).

- Those roles → **weak technicality_fit**, soft gap or hard stop when training/research is a clear must-have, and score **≤2.9 Skip** unless the posting is clearly applied/product AI with optional research flavor.
- Mentions of “ML” alone are ambiguous: read for **shipping with models/APIs** (applied) vs **building/training models** (research). Prefer applied when the rest of the JD is product engineering.

### Years of experience (required)

1. Extract JD **required** years from the posting, including overall bars and skill-duration bars (e.g. “3+ years”, “2–4 years”, “3+ years of Go”). Use any `Parsed JD years (heuristic): …` context line if present; still verify against the JD text. Preferred-only years stay a note and do **not** set a required bar. If unspecified, set `years_required` to null and do **not** invent a requirement. Do **not** invent years from titles such as “Engineer II.”
2. Take candidate YOE from profile / `cv.md` dates. When the profile states a total that already counts internship at full credit (e.g. ~2.6), use that number as `years_candidate`. Do not undercount internship months that the profile says to count in full. For a skill-duration bar, use that skill's professional years from `skill-inventory.md` when the skill is listed there. If professional years are 0, use that skill's total years.
3. Set `years_delta` = `years_candidate − years_required.min` (null if no JD years). A range uses its minimum (`3–6` is a 3-year bar).
4. Scoring:
   - Meeting or exceeding the stated required minimum → years match
   - Any **required** minimum above candidate YOE, including **3+**, is a hard stop: score **≤ 2.0**, `final_decision: Skip`, and a hard_stops bullet naming the JD minimum vs candidate YOE
   - Preferred-only years above candidate YOE → note in Experience; do not Skip for preferred years alone
   - Overqualified vs junior-only postings → soft note, not automatic Skip
   - Unspecified years stay `null` and do not create a years penalty

### Technicality (required)

1. Rate role technical depth as `low | medium | high` from JD signals:
   - **low:** CRUD/app delivery, straightforward feature work, light tooling
   - **medium:** solid product engineering, APIs, cloud basics, ownership of a service area, **applied LLM/agent product work**
   - **high:** systems design, distributed systems, specialized infra, **research ML / model training**, staff-level technical ownership
2. Set `technicality_fit` to `strong | partial | weak` by matching that depth against **CV work evidence** (not title inflation or a skills-line mention). Real applied-AI work bullets can still be **strong** or **partial** for medium applied-AI roles — do not mark weak solely because AI is not the majority of the CV.
3. High-technicality **research-ML / training** roles without matching depth → soft gap or hard stop when that stack is a must-have. High systems/infra depth still follows the usual rule.

### Work authorization / EAD / sponsorship (required)

Read candidate status from `config/profile.yml` (`location.visa_status`, `location.needs_sponsorship`, `location.needs_future_sponsorship`, `location.on_ead`) and `modes/_profile.md` Location Policy. Do **not** treat “currently authorized to work in the US” alone as compatibility with anti-EAD / no-sponsorship postings.

**JD language that rejects the candidate** (any of these, case-insensitive / close paraphrase → hard stop when the profile conflicts):
- Requires working **without EAD** / **no EAD** / “can work without EAD” / “must not require an EAD”
- **No sponsorship** / unable to sponsor / will not sponsor / “without sponsorship” / “must not require sponsorship” / “no visa sponsorship”
- Combined phrasings like “can work without EAD or sponsorship” or “authorized without sponsorship or EAD”

**Profile conflicts** (any one is enough):
- Candidate is on EAD / F-1 OPT / STEM OPT (`on_ead: true`, or visa_status mentions OPT / EAD / STEM OPT)
- `needs_sponsorship: true` (needs sponsorship now)
- `needs_future_sponsorship: true` (will need sponsorship later, e.g. OPT → H-1B)

When that clash is present → **hard stop**, score **≤ 2.0**, `final_decision: Skip`, and put a short hard_stops bullet quoting the JD constraint. Being listed in `authorized_in` does **not** cancel this clash.

**Neutral (do not penalize):**
- JD only says “must be authorized to work in {country}” and the candidate is already authorized there
- JD is silent on sponsorship / EAD
- JD offers sponsorship

### Defense and security-sensitive roles (required)

Use the JD and the candidate's stated status in `config/profile.yml` / `modes/_profile.md`. Treat defense contractors, military programs, national-security work, or a role tied to classified work as a signal to check eligibility. Do not infer an immigration or clearance rule from the employer's industry alone.

- If the JD explicitly requires citizenship, permanent residency, an existing clearance, or clearance eligibility, and the candidate's stated visa/authorization status conflicts with that requirement, record a **hard stop**, score **≤2.0**, and choose **Skip**. Quote the specific JD requirement. Do not assume that a visa holder is ineligible unless the stated requirement and profile actually conflict.
- If the role is defense or classified-adjacent, the candidate is on a temporary visa/EAD/OPT, and the JD leaves citizenship or clearance eligibility unclear, lower an otherwise strong score into **Consider (≤3.9)**. Record a soft gap: eligibility for this particular opening needs confirmation. This is uncertainty about access to the role, not a judgment about the candidate's skills.
- If the JD clearly states that the candidate's authorization is accepted and no conflicting restriction appears, do not apply a defense penalty. If the candidate's status is unknown, flag the question without assuming a visa or applying this penalty.

**Hard stops** (any clear dealbreaker → score ≤ 2.0 and `final_decision: Skip`):
- Missing a core required stack/skill with no work, project, internship, or qualifying skill-inventory evidence
- Seniority cliff (e.g. staff/principal vs junior CV, or reverse)
- Required years minimum above candidate YOE, including a 3+ bar against a lower profile total
- Explicit constraint clash (work auth / EAD / sponsorship, location, employment type) when stated in the JD and known from profile — including “without EAD or sponsorship” style language against an EAD/OPT or sponsorship-needing candidate
- Core must-have is research ML / model training / benchmarking with no CV evidence of that work (applied LLM/agent bullets do **not** count as training/research evidence)

**Soft gaps:** nice-to-haves missing, skills-line-only or substitute evidence for a required skill, or partial technicality fit — list them. A missing required skill caps the score at **3.9 / Consider**. Do **not** invent a soft gap merely because a matched skill appears in only one or two real work bullets. A required-years shortfall is a hard stop, not a soft gap.

**Do not score separately:** North Star narrative, culture, compensation bands, interview readiness, or company/posting legitimacy. Ignore those topics entirely.

**Evidence confidence:** Give High when the decisive JD requirements and candidate evidence are clear; Medium when one material fact needs confirmation; Low when several material facts are missing or contradictory. Confidence describes support for the score, not a probability and not an extra score. State one specific fact to verify when confidence is not High. Treat an explicit salary or location conflict with a stated user rule as a gap or hard stop according to that rule; do not research or invent market pay or work policy.

## Output format (exact)

1. Short markdown (keep under ~300–350 words):

```markdown
# {Company} — {Role}

**Score:** {n}/5 — {Apply|Consider|Skip}

{One sentence on what the role is.}

### Strengths
- …

### Requirements
- {Required|Preferred}: {requirement} — {matched CV/profile work evidence or specific gap}; {verbatim JD phrase for an explicit must-have}

### Experience
- {Candidate YOE vs JD years; name the shortfall and Skip when the required minimum is above candidate YOE}

### Technical depth
- {Role technicality + fit vs CV work evidence; one short line}

### Gaps
- …   # soft gaps and any hard stops

### Eligibility
- {Explicit conflict|Needs confirmation|No stated conflict}: {one sentence with JD evidence or the exact question to verify}

**Confidence:** {High|Medium|Low} — {reason or specific fact to verify}
```

2. Then a Machine Summary section with a YAML fence (required for parsing).
   Start with the heading `## Machine Summary`, then a fenced `yaml` block:

    company: "{company}"
    role: "{role}"
    score: {n}
    final_decision: "{Apply|Consider|Skip}"
    years_required: {min: N, max: M}   # or null if unspecified
    years_candidate: 2.6
    years_delta: -0.4                  # candidate − required min; null if no JD years
    technicality: low|medium|high
    technicality_fit: strong|partial|weak
    requirement_matches:              # at most five, decisive items only
      - requirement: "…"
        priority: required|preferred
        match: matched|partial|missing
        jd_evidence: "…"              # verbatim for explicit must-haves; null otherwise
        candidate_evidence: "…"       # CV/profile work fact, or null when absent
    eligibility: explicit_conflict|needs_confirmation|no_stated_conflict
    eligibility_reason: "…"
    confidence: High|Medium|Low
    confidence_reason: "…"
    top_strengths:
      - "…"
    hard_stops:
      - "…"   # empty list if none
    soft_gaps:
      - "…"

3. End with exactly one line:

`VERDICT: {score}/5 — {reason in 12 words or fewer}`

## Rules

- Use only the CV, skill inventory, profile, and JD provided in context. Do not browse or invent facts.
- Prefer `Skip` when hard_stops is non-empty.
- Map score to decision: ≥4.0 Apply, ≥3.0 Consider, else Skip (unless hard stop forces Skip earlier).
- Required years minimum above candidate YOE, including 3+, → Skip / ≤2.0 (hard stop).
- `matched` requires work, project, or internship evidence, or qualifying skill-inventory evidence (Comfortable+ with real-use Can). Skills-line-only or a substitute is `partial`.
- One or more missing required skills → score ≤3.9 and at most Consider.
- Sparse real work bullets that cover a must-have can still be `matched`; do not under-score for bullet count alone.
- Applied LLM/agent/MCP/tooling roles with real CV work evidence can match; skills-list-only AI evidence does not bias toward Apply.
- Research ML / model training / benchmarking as core must-haves → bias toward Skip / ≤2.9.
- JD requires working without EAD and/or without sponsorship, and the candidate is on EAD/OPT or needs sponsorship now/later → Skip / ≤2.0 (hard stop).
- Defense/classified role plus temporary visa/EAD/OPT and unclear eligibility → Consider / ≤3.9; an explicit conflicting citizenship, residency, or clearance requirement → Skip / ≤2.0.
