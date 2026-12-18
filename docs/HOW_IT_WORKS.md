# How Herald works

React UI + Node bridge + SQLite, with [Career Ops](https://github.com/career-ops-hq/career-ops) handling scans and eval. Setup: [README](../README.md). Pin/overlay: [CAREER_OPS.md](./CAREER_OPS.md).

## Architecture

```mermaid
flowchart LR
  UI["React UI<br/>Vite :1420"]
  Bridge["Node bridge<br/>:1470"]
  DB[(SQLite<br/>herald.sqlite)]
  CO["Career Ops<br/>vendor/career-ops"]
  Overlay["Herald overlay<br/>vendor/career-ops-overlay"]
  Tauri["Tauri shell<br/>optional"]

  UI -->|HTTP / SSE| Bridge
  Tauri --> UI
  Tauri -->|embedded Apply webview| ApplyPage[ATS page]
  Bridge --> DB
  Bridge -->|spawn scan / eval CLIs| CO
  Overlay -.->|sync + runtime resolve| CO
  Bridge -->|export portals.yml / pipeline.md| DataRoot[Data root]
  CO --> DataRoot
```

| Layer | Role |
|-------|------|
| **`src/`** | React app: dock navigation, Pipeline, Discover, Sources, Profile, CVs, Apply mode, assistant UI |
| **`bridge/`** | Local HTTP API, SQLite, scan runner, evaluate, CV studio, Apply session (Chrome/Obscura), assistant backend |
| **`vendor/career-ops`** | Pinned Career Ops submodule — portal / ATS scanners and eval CLIs |
| **`vendor/career-ops-overlay`** | Herald-only modes and patches (e.g. `px-fit`) applied onto the pin |
| **`src-tauri/`** | Desktop shell; optional embedded WKWebView for Apply |
| **`mcp/`** | Model Context Protocol server for Cursor (and other hosts) |

## Data root

| Context | Path |
|---------|------|
| Packaged / first-run macOS | `~/Library/Application Support/Herald` |
| Dev checkout | Sibling `../herald-data` (migrates from `../project-x-data` if present) |

Override with `HERALD_DATA` / `PROJECT_X_DATA` / `CAREER_OPS_ROOT`.

Typical contents:

- `herald.sqlite` — jobs, companies, scans, profile, settings, activity, assistant memory
- `portals.yml` — exported for Career Ops scanners
- `data/` — pipeline markdown, CV files, master CV JSON, apply-browser profile, exports

`bridge/paths.mjs` resolves code root vs data root. Scanner code comes from `CAREER_OPS_CODE_ROOT` (default `vendor/career-ops`).

## Main loop: scan → inbox → evaluate → apply

### 1. Sources and preferences

Enable career pages / boards and set Job preferences under Discover. Stored in SQLite, exported into the scanner config.

### 2. Scan

**Discover → Scans** → `bridge/scan-runner.mjs`:

1. Export portals / pipeline into the data root
2. Spawn the Career Ops script (`scan.mjs`, `scan-ats-full.mjs`, …)
3. Stream logs to the UI
4. Parse offer lines into inbox jobs (optional Obscura liveness on reverse ATS)

Scan types Herald knows about:

| Type | Career Ops script | Use |
|------|-------------------|-----|
| Portals | `scan.mjs` | Enabled companies / boards |
| Reverse ATS | `scan-ats-full.mjs` | Wider ATS discovery |
| HN / Dayforce | `scan-hn.mjs` / `scan-dayforce.mjs` | Extra boards |

Only portals with `enabled !== false` are scanned.

### 3. Inbox / Pipeline

Jobs go to SQLite as inbox rows. Auto-filter from **Pipeline** skips evaluated jobs below 3 and moves scores above 3.9 to Filtered. Jobs with no score stay in Inbox.

### 4. Evaluate

Default mode is slim fit: overlay `modes/px-fit.md` (not full `oferta`). A required years minimum above the profile YOE, including 3+, is a Skip. A required skill needs work, project, or internship evidence, or qualifying skill-inventory evidence (Comfortable or higher plus real use). A skills-line mention or a substitute is only partial, and a missing required skill cannot Apply.

`bridge/evaluate.mjs`:

1. Gates (`bridge/eval-gates.mjs`) — blacklist, dealbreaker prefs
2. JD text / facts (`bridge/job-details.mjs`) — Career Ops `fetch-jd.mjs`, then `browser-extract.mjs` on a miss. Freehire jobs resolve the go URL to the employer posting first; freehire description HTML is not used.
3. Export Career Ops user layer
4. Run ChatGPT API (`openai-eval.mjs` + `px-fit`) or Codex CLI, depending on **Settings → AI**
5. Parse score / verdict into SQLite, then clamp years shortfalls to Skip and missing required skills below Apply. Skill inventory is exported as `skill-inventory.md` for fit only.

### 5. Apply

**Apply** opens a focused mode: ATS page on the left, assist rail on the right.

| Runtime | How the page is shown |
|---------|------------------------|
| **Tauri desktop** | Embedded WKWebView inside Herald (`src-tauri` apply webview) — click, login, CAPTCHA in-app |
| **Browser / `npm start`** | Chrome (or Obscura) driven over CDP by the bridge |

Shared form logic lives in `shared/apply-core.mjs` (scan fields, autofill, submit detection). Autofill uses Profile + answer bank; passwords are never filled; **Submit** always needs your confirmation. After submit you can **Mark as applied** and jump to the next inbox job.

## Career Ops integration

```
vendor/career-ops              ← git submodule (pinned SHA)
vendor/CAREER_OPS_PINNED_COMMIT.txt
vendor/career-ops-overlay/     ← Herald source of truth for patches
```

- **`npm run setup:career-ops`** — checkout pin, `npm install` in submodule, sync overlay
- **`npm run sync:career-ops`** — copy overlay files into the checkout (and bridge can resolve overlay paths at runtime for modes)

Edit the **overlay**, not files inside the submodule. Bump checklist: [CAREER_OPS.md](./CAREER_OPS.md).

## Profile, CVs, and studio

- **Profile** — contact, work authorization, background, voluntary self-ID, answer bank; autosaves; completeness at the top
- **Favourites** — uploaded and generated CVs under `<data>/data/cvs/`. Generated PDFs refresh in place after Master CV or CV contact details change.
- **Master CV** — structured career facts (`cv-master.json`); optional AI **import from CV** (transcribe only, confirm before write)
- **Skills** — self-reported technologies (`skill-inventory.json`) with professional years, total years, proficiency, and can/cannot details; used for fit, not for generated CVs
- **Studio** — HTML → PDF via local Chrome; deterministic page-fit (`bridge/cv-fit.mjs`) tightens typography then drops lowest-value bullets; master is never mutated

Import a Career Ops `cv.md` without AI:

```bash
node scripts/import-career-ops-cv.mjs [path/to/cv.md] [--dry-run] [--force]
```

## Assistant

Floating sparkle / <kbd>⌘J</kbd>. Needs a ChatGPT API key in **Settings → AI**, even when evaluation uses Codex CLI. The key stays on the bridge.

It can navigate real routes, answer from profile / CV text / jobs, help fill Apply fields (empty fields only unless you say otherwise; never passwords; never submit), propose Preference edits, and suggest memories — nothing persists until you **Save**.

Internals: `bridge/assistant/` + `POST /api/assistant/chat` (SSE). UI tools live in `src/lib/assistant-tools.ts` and `src/components/assistant/`.

## MCP

<a id="mcp"></a>

Prerequisites: bridge on `127.0.0.1:1470`; for navigate / apply-field tools, Herald UI open (UI heartbeats context to the bridge).

Useful tools: `tool_help`, `count_jobs`, `health`, `get_context`, `list_jobs`, `set_job_status`, `start_scan`, `cancel_scan`, `navigate`, `apply_*`, `get_profile`, `update_profile`, `list_cvs`, `get_cv_text`. Destructive ops need `confirm: true`.

Job statuses: `inbox` | `applied` | `interview` | `rejected` | `accepted` | `skip` (alias `skipped`).

Resources: `herald://context`, `herald://health`, `herald://scan/active`.

Smoke: `node mcp/smoke-test.mjs` (add `--live` with bridge up).

## First run and tours

Onboarding: Welcome → System check → CV → About you → Work auth → What you want → Sources → Theme → AI → Done. Progress resumes if you quit mid-way. Every step after Welcome is required (system checks must pass; CV, profile fields, preferences, starter sources, and an AI key must be set) before the app opens.

Guided tours (driver.js) cover dock, Pipeline, Discover, Profile, and Apply; replay from **Settings → Help & tours** or <kbd>⌘K</kbd>.

## Customizing

1. **Fit / eval prompts** — `vendor/career-ops-overlay/modes/px-fit.md` (years shortfalls Skip; required skills need work evidence), then `npm run sync:career-ops`
2. **Scan** — bridge flags + Discover job preferences; bump the Career Ops pin for upstream scanner changes ([CAREER_OPS.md](./CAREER_OPS.md))
3. **UI** — `src/`
4. **Bridge APIs** — `bridge/`, wired from `bridge/server.mjs`
5. **Apply DOM** — `shared/apply-core.mjs` (shared by desktop + CDP)

Herald-specific stuff belongs in the overlay or `bridge/` / `src/`. Don’t commit dirty submodule edits except the gitlink when bumping the pin.

## Key entry points

| Path | Responsibility |
|------|----------------|
| `bridge/server.mjs` | HTTP routes |
| `bridge/scan-runner.mjs` | Spawn scanners, stream offers |
| `bridge/evaluate.mjs` | Fit evaluation orchestration |
| `bridge/db.mjs` | SQLite schema and job/pipeline helpers |
| `bridge/apply-session.mjs` | CDP Apply session |
| `shared/apply-core.mjs` | In-page scan / fill shared with Tauri |
| `src/pages/ApplyMode.tsx` | Apply UI |
| `mcp/server.mjs` | Cursor MCP |

## Related docs

- [README](../README.md) — quick start
- [CAREER_OPS.md](./CAREER_OPS.md) — pin, overlay, bump
- [INSTALL.md](./INSTALL.md) — DMG / first launch
- [UPDATER.md](./UPDATER.md) — future auto-update
