<p align="center">
  <img src="public/herald-mark.png" alt="Herald" width="240" />
</p>

<p align="center">
  <strong>A focused job applying tool for Mac</strong><br />
  Find roles, track applications, and apply without the noise.
</p>

<p align="center">
  <a href="https://pranavsenthil5.vercel.app/herald">Website</a> ·
  <a href="docs/INSTALL.md">Install</a> ·
  <a href="docs/HOW_IT_WORKS.md">How it works</a> ·
  <a href="docs/CAREER_OPS.md">Career Ops</a> ·
  <a href="docs/WORKFLOWS.md">Workflow tests</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-macOS-111111?logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/status-work%20in%20progress-f59e0b" alt="Work in progress" />
  <img src="https://img.shields.io/badge/built%20on-Career%20Ops-2563eb" alt="Career Ops" />
  <img src="https://img.shields.io/badge/UI-Tauri%20%2B%20React-24C8DB?logo=tauri&logoColor=white" alt="Tauri + React" />
</p>

Built on [Career Ops](https://github.com/career-ops-hq/career-ops). Discover can search the [freehire.me catalogue](https://freehire.me). Configure account sync under **Settings → freehire**. Mac-only for now — still a work in progress.

## Features

| | |
|---|---|
| **Discover** | Scan career pages and boards for matching roles |
| **Pipeline** | Auto-filter inbox jobs and move them through stages |
| **Apply** | Guided apply with an embedded browser on desktop |
| **CVs** | Master CV, Skills, Studio and favourite application documents |
| **Profile** | Contact information and answers for application forms |
| **Assistant** | In-app chat + Cursor MCP against the local bridge |

## Requirements

- Node.js 22.13+ (or 23.4+)
- For the native shell: Rust (rustup) + Xcode CLT on macOS
- Career Ops submodule (initialized below)

## Quick start

```bash
cd project-x   # checkout folder name; parent Workspace/Project X left as-is
git submodule update --init --depth 1 vendor/career-ops
npm install
npm run hooks:install      # enable Git hooks for this clone
npx playwright install chromium
npm run setup:career-ops   # pin checkout + npm install in submodule + overlay sync
npm start                  # bridge on :1470 + Vite on :1420
```

Open http://localhost:1420. React/CSS edits hot-reload. Bridge/API edits need a bridge restart (`npm run bridge`).

### Import portals

```bash
npm run import:portals
```

Loads `vendor/career-ops/templates/portals.example.yml` (~205 companies + 32 boards), overlays title/location/salary/`max_posting_age_days` from your Career Ops data when present, and writes `herald-data/portals.yml`. You can also use **Sources → Career pages → Import seed** (or the onboarding starter-list step).

## Desktop (Tauri)

```bash
npm run tauri:dev  # bridge + native window (starts Vite if needed)
```

You can run **`npm start` and `npm run tauri:dev` together**: Tauri reuses Vite on `:1420`. Or use only `tauri:dev`.

`npm run tauri:dev` adds `~/.cargo/bin` to PATH. For new terminals permanently:

```bash
source "$HOME/.cargo/env"
# or add that line to ~/.zshrc
```

Packaged builds spawn the bridge with a **bundled Node** (no system Node required for end users). Override with `HERALD_SPAWN_BRIDGE=1` / `PROJECT_X_SPAWN_BRIDGE=1`, or `HERALD_NODE_BIN` to force a Node binary. Dev still needs system Node for Vite/bridge. Build a DMG with `npm run dist` — see [docs/INSTALL.md](docs/INSTALL.md).

## Data layout

| Install | Location |
|---------|----------|
| Fresh / packaged | `~/Library/Application Support/Herald` (`herald.sqlite`) |
| Dev checkout | Sibling [`../herald-data`](../herald-data) (auto-migrated from `../project-x-data` when present) |

Override with `HERALD_DATA` / `PROJECT_X_DATA` / `CAREER_OPS_ROOT`. The bridge still exports `portals.yml`, `data/pipeline.md`, and TSV files so the Career Ops scanner can run against your Herald data.

## Using the app

There is no sidebar. A floating **dock** holds the app:

| Dock | Contents |
|------|----------|
| **Pipeline** | Jobs by stage + Apply |
| **Discover** | Scans, schedules, activity and job preferences |
| **Sources** | Companies, career pages, boards |
| Search / <kbd>⌘K</kbd> | Command palette |
| CVs | Favourites, Master CV, Skills and Studio |
| Avatar | Profile |
| Gear | Settings |

- **Profile** holds identity, contact information, links, work authorization and reusable answers. CVs share the name, contact information and links stored here.
- **CVs → Master CV** holds your career history for Studio and application autofill. Generated PDFs refresh automatically when you change your Master CV or CV contact details, using the layout and content selections for each version.
- **CVs → Skills** records technologies, professional years, total years, proficiency, and what you can or cannot do, including side work the Master CV does not list. Job fit uses this inventory. Generated CVs still come from the Master CV.
- **Discover → Job preferences** sets the title, location, minimum salary and posting age rules for scans. Salary expectation in Profile is the answer used on application forms.

Shortcuts: `⌘1`–`⌘6` pages, `⌘,` Settings, `g` then `j`/`d`/`s`/`f`/`u` (Pipeline / Discover / Sources / Preferences / Profile), `?` for the full list. Legacy `#/jobs`, `#/scan`, `#/portals`, `#/filters`, `#/companies` hashes still redirect.

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `CAREER_OPS_CODE_ROOT` | `vendor/career-ops` (fallback `../career-ops-ref`) | Scanner checkout |
| `CAREER_OPS_ROOT` / `HERALD_DATA` / `PROJECT_X_DATA` | Application Support/Herald (or sibling `../herald-data`) | User data |
| `HERALD_DB` / `PROJECT_X_DB` | `$DATA/herald.sqlite` | SQLite database |
| `HERALD_BRIDGE_PORT` / `PROJECT_X_BRIDGE_PORT` | `1470` | Bridge HTTP port |
| `HERALD_BRIDGE_URL` / `PROJECT_X_BRIDGE_URL` | `http://127.0.0.1:1470` | MCP / clients |
| `HERALD_OBSCURA_BIN` / `PROJECT_X_OBSCURA_BIN` | `../career-ops-tools/obscura-…/obscura` | Liveness / hidden Apply browser |
| `HERALD_BROWSER_BIN` / `PROJECT_X_BROWSER_BIN` | auto-detect Chrome/etc. | Visible Apply browser |

## MCP (Cursor chat)

With the bridge running, point Cursor at Herald’s MCP server:

```json
{
  "mcpServers": {
    "herald": {
      "command": "node",
      "args": ["/ABS/PATH/TO/project-x/mcp/server.mjs"],
      "env": {
        "HERALD_BRIDGE_URL": "http://127.0.0.1:1470"
      }
    }
  }
}
```

Or `npm run mcp`. Tool list and smoke test: [docs/HOW_IT_WORKS.md#mcp](docs/HOW_IT_WORKS.md#mcp).

## Automated tests

Run `npm test` for the bridge and React component suites. To run the Playwright browser suite after installing dependencies, use:

```bash
npx playwright install chromium
npm run test:e2e
```

Playwright builds the frontend and runs each test with its own bridge, temporary database, and browser context. The tests click through the CV studio and library, inspect downloaded PDF files, connect an MCP client over stdio, and exercise Freehire settings, sync, and discovery against a local provider fixture.

To include the anonymous search against Freehire’s live public catalogue, run `HERALD_E2E_LIVE_FREEHIRE=1 npm run test:e2e`. It saves the returned roles to the test database. Account sync uses fixture credentials. On a failure, Playwright prints the path to a trace you can open with `npx playwright show-trace <trace.zip>`.

### Git hooks

Enable the hooks once per clone with `npm run hooks:install`. Before a commit, Git checks the staged diff for whitespace errors and runs the TypeScript checker on the current checkout.

Before a push, Git runs `npm run test:full` from the current checkout. It runs the bridge and React tests, builds the frontend, and runs every Playwright test, including the live Freehire catalogue search. A failed check blocks the push. The full run needs Chromium (`npx playwright install chromium`) and network access to Freehire.

## Smoke test

1. **Sources → Career pages / Job boards** — ~205 companies / 32 boards after import; logos appear. **Discover → Job preferences** shows your filters.
2. **Discover → Scans** — start a scan (dry-run first if you like).
3. **Pipeline → Inbox** — after a real scan, jobs appear; press `a` to enter Apply mode.

## Scope (v1)

**Included:** portal CRUD + import, scan filters, portals scan flags (dry-run, verify, since, posted-after/before, throttle, blacklist, rediscover-404), reverse ATS (`scan-ats-full`) with since / depth / shuffle / VC seeds / Obscura CDP liveness, schedules, live log, inbox auto-filter, logos, guided Apply (embedded desktop browser, human-confirmed submit, CV library).

**Not included:** unattended auto-apply, Compass, AI explore, ATS source picker, history-seeds / resume for reverse ATS.

App auto-update (Tauri plugin present, not wired): [docs/UPDATER.md](docs/UPDATER.md).

## Docs

| Doc | Topic |
|-----|--------|
| [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md) | Architecture + flows |
| [docs/CAREER_OPS.md](docs/CAREER_OPS.md) | Pin, overlay, bumps |
| [docs/INSTALL.md](docs/INSTALL.md) | macOS DMG |
| [docs/UPDATER.md](docs/UPDATER.md) | Auto-update (stub) |
