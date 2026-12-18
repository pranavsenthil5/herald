# Herald workflow coverage

The journey IDs below come from the supplied e2e plan. Coverage is incremental: a test title names its exercised journeys; it does not imply every variation in a catalog entry is covered.

## Running tests

```sh
npm run test:e2e
# Already built:
npx playwright test
# Public catalogue, explicitly opted in:
HERALD_E2E_LIVE_FREEHIRE=1 npx playwright test --grep @live
```

Default tests use isolated bridge processes, temporary data roots and SQLite databases. `freshTest` skips the onboarding-complete shortcut. `fixtureScanners` substitutes scanner and JD-reader executables in a temporary Career Ops code root; the remaining upstream modules are symlinks. The source importer also preserves saved preferences by default; an explicit filter file still replaces them. The model endpoint serves canned SSE while the real evaluator CLI, parser, gates and persistence run. Apply uses a local HTML form and real Chromium over CDP, launched headless by a test-only executable wrapper. No real applications are submitted.

Freehire and bridge fetches reject unregistered external requests. Local provider routes assert requests and fail on unexpected calls. OS environment checks are stubbed only in first-run browser tests. These tests do not certify that the host has the required tools installed.

## Coverage index

| Suite | Covered scenarios | Remaining variations |
|---|---|---|
| `onboarding.spec.mjs` | S1–S10 happy path and validation, failed system check, S11 saved-step resume | ChatGPT advanced settings, each individual required-field message, D8 automatic first scan |
| `navigation.spec.mjs` | N1 dock, N3 legacy route rendering and reload | N2 shortcuts, N4 idle/home, N6 tours, N7 reconnect |
| `discover.spec.mjs` | D1/D3/D5 fixture HN scan, D4 MCP dry-run then UI add, D6 history receipt, D7 cancel, D10 schedule CRUD, D11 pause persistence | Other scanner types/params, concurrent start, run-due/run-one, pause during a run |
| `pipeline.spec.mjs` | E1 search, E2 JD detail, E7/E9 keyboard triage, E3/E4 evaluation selection, E5 high/low/unscored filter, E11 re-evaluation, E10 years/skills and empty CV gates, F1–F3 status loop, F5 activity | Sort/split resizing, liveness, tailoring/cover, Remaining E10 gates (blacklist, dealbreakers, key, JD failure) |
| `apply.spec.mjs` | A1 browser mode, A4 profile + CV fill and password exclusion, A8 cancel/confirm submit, A9 mark applied, A10/A11 queue skip/finish and refresh, A12 selected queue, A14 exit | A3 failure matrix, A5 edit synchronization, A6 answer reuse, A7 tabs, A13 next without marking, A15 tour |
| `assistant.spec.mjs` | H2 browser navigation, H3 memory Save/dismiss and persistence | Preference proposals, profile/job tools and Apply field tools |
| `sources-settings.spec.mjs` | P2 pages/boards CRUD/disable/search, S12 redo, G2 theme, G9 jobs reset/cancel and typed full reset, H1 missing assistant key, C2 answer CRUD, P7/F4 cap persistence/enforcement | P3–P6 source/company variants, remaining G1–G4/G6/G8/G9 scopes, remaining assistant tools/proposals |
| Existing CV/profile/backup/MCP/Freehire suites | C1/C4/C5/C7/C8, backup restore, D9/D12, G5, H4/H5 portions | See original specs for precise assertions |
| `freehire-live.spec.mjs` (`@live`) | Public catalogue smoke, explicit env opt-in | Other live scanners |
| Packaged Mac (`@tauri`, not implemented) | None in Chromium | I2, T1–T5, embedded WKWebView, LaunchAgent and Gatekeeper |

I1/I3/I4 remain installation/CLI checks; C3/C6, G3/G4/G6/G8/G10 and H6/H7 still need dedicated journeys. Browser coverage should not be read as packaged macOS coverage.

## Workflow catalog

The following is the supplied planning inventory. Its “none today” and existing-coverage notes describe the baseline before this change; use the coverage index above for implemented tests.

Main loop:
```mermaid
flowchart LR
  Setup[FirstRunSetup] --> Sources[SourcesAndPrefs]
  Sources --> Scan[DiscoverScan]
  Scan --> Inbox[PipelineInbox]
  Inbox --> Eval[EvaluateAndAutoFilter]
  Eval --> Filtered[FilteredQueue]
  Filtered --> Apply[FocusedOrSingleApply]
  Apply --> After[AppliedInterviewOutcome]
```
Suggested harness for almost every new test: Playwright + isolated bridge + temp SQLite, same as [e2e/support/fixtures.mjs](../e2e/support/fixtures.mjs). Stub scanners, JD fetch, ChatGPT/Codex, ATS pages, and Freehire. Keep live catalogue, real scans, and Tauri menu bar in a separate tagged suite.
These are mostly packaged/dev-install flows. Browser Playwright can cover first-run UI; DMG/Gatekeeper/LaunchAgent need a packaged Mac build.
- I1 Developer quick start. Init Career Ops submodule, npm install, setup:career-ops, Playwright Chromium, npm start or tauri:dev. Expect bridge :1470, UI :1420.
- I2 Fresh packaged launch. Open Herald, bridge auto-starts, data created under ~/Library/Application Support/Herald, LaunchAgent registered. See [docs/INSTALL.md](INSTALL.md).
- I3 Data root. Dev checkout uses sibling ../herald-data; overrides via HERALD_DATA / HERALD_DB.
- I4 Import portals from CLI. npm run import:portals writes career pages and boards.
Source: [src/pages/OnboardingWizard.tsx](../src/pages/OnboardingWizard.tsx). Wizard is required until complete. Progress resumes if you quit mid-way. Every step after Welcome is gated.
- S1 Welcome. Get started, or Restore from backup (already covered by [e2e/backup.spec.mjs](../e2e/backup.spec.mjs)).
- S2 System check. Continue blocked until every env check is ready. Failed checks show Install links.
- S3 Upload CV. Drop or browse at least one CV. Continue blocked with “Upload at least one CV”.
- S4 About you. First name, last name, email (valid), phone, location required. LinkedIn optional.
- S5 Work authorization. Status, work country, authorized to work, sponsorship now, sponsorship later — all required.
- S6 What you want. At least one job title and one location. Optional minimum salary.
- S7 Sources. Import the starter list (~205 career pages + ~32 boards). Continue blocked until import succeeds.
- S8 Theme. Light / Dark / System.
- S9 AI. ChatGPT API key required, or Codex CLI (key optional for eval, still needed later for the assistant). Advanced base URL for ChatGPT.
- S10 Done. Enter Herald. Optional Run my first scan and Show me around.
- S11 Resume mid-setup. Quit on any step; reopen and land on the saved step with partial data.
- S12 Redo setup. Settings → Data & reset → Redo setup. Data is kept; wizard reopens.
E2E: none today, because fixtures mark onboarding complete. Add a fixture variant that starts from an empty data root.
Sources: [src/lib/routing.ts](../src/lib/routing.ts), [src/hooks/useAppShortcuts.ts](../src/hooks/useAppShortcuts.ts), [src/App.tsx](../src/App.tsx).
- N1 Dock. Pipeline, Discover, Sources, CVs, Profile, Settings, command palette.
- N2 Shortcuts. ⌘1–⌘6, ⌘,, g then j/d/s/f/u/c, ⌘K, ⌘J, ?, /, ⌘R, ⌘⇧T.
- N3 Hash routes and legacy redirects. #/jobs, #/scan, #/portals, #/filters, #/companies, #/activity, #/pipeline/evaluate.
- N4 Home cover. Clock, Focused Apply when Filtered > 0, quick links. #/home and idle after 120s (IDLE_MS). Dismiss on interaction.
- N5 Focused Apply FAB. Visible when Filtered count > 0; starts the Filtered queue.
- N6 Tours. Welcome plus Pipeline / Discover / CVs / Profile / Apply. Replay from Settings → Help or ⌘K. Esc to leave.
- N7 Bridge down. Boot error / reconnect UI if the local API is unreachable.
E2E: only incidental navigation inside CV/profile/freehire specs.
- P1 Job preferences. Discover → Job preferences: must-match titles, exclude titles, seniority, locations allow / always allow / never show, min salary, max posting age. Autosave. Covered in part by [e2e/profile-workspace.spec.mjs](../e2e/profile-workspace.spec.mjs).
- P2 Career pages and boards. Add, edit, delete, enable/disable, enable visible, enabled-only filter, sort, search, / to focus search.
- P3 Import seed. Sources → Career pages → Import seed. Confirm dialog. Overlay existing filters.
- P4 Validate and verify live. Portals Validate and Verify live; health of career pages.
- P5 Companies. Search, filter Following / Blacklisted / etc., sort, Track company, Import from Compass, open company sheet.
- P6 Company detail. Follow/unfollow, notes, per-company application limits vs default, blacklist with confirm, roles list, activity calendar.
- P7 Tracking limits. Settings → Tracking limits: how many times you will apply to one company. Pipeline/apply should respect the cap.
E2E: none for sources CRUD or company tracking.
Sources: [src/pages/ScanPage.tsx](../src/pages/ScanPage.tsx), [src/lib/scan-params.ts](../src/lib/scan-params.ts), [src/pages/DiscoverSection.tsx](../src/pages/DiscoverSection.tsx).
- D1 Start a scan. Discover → Scans → Start a scan (N). Types: Portals, Reverse ATS, HN Who’s Hiring, Dayforce, freehire.me.
- D2 Scan parameters. Days since / scan depth; portals and reverse ATS liveness; reverse ATS shuffle and YC/a16z seeds; Freehire query, countries, work mode, salary, hide-seen, etc.
- D3 Live run. Lands on #/discover/run/active. Logs stream. Found offers appear. Stop scan. Inbox jump.
- D4 Dry-run then add. Offers stay out of Inbox until Add. Currently covered only for MCP + Freehire dry-run in [e2e/mcp.spec.mjs](../e2e/mcp.spec.mjs).
- D5 Real scan adds inbox jobs. Prefer a fixture scanner that emits offers; do not hit live career sites in default e2e.
- D6 Scan history. Open a past run, see receipt (found/added/errors), reopen offers.
- D7 Cancel / already running. Second start attaches to the live run; Stop cancels.
- D8 Post-setup first scan. Checking “Run my first scan” on Done starts Discover and a scan.
- D9 Freehire scan from Discover. Already covered in [e2e/freehire.spec.mjs](../e2e/freehire.spec.mjs) including repeat-scan de-dupe. Live catalogue is opt-in via HERALD_E2E_LIVE_FREEHIRE=1.
Schedules:
- D10 Create / edit / delete schedule. Full scan params, cadence, weekdays.
- D11 Pause all, Run due now, Run one. Pause keeps settings and does not cancel an in-flight scan.
- D12 Freehire schedule filters restored on edit. Already covered in Freehire e2e.
- D13 Activity. Discover → Activity: scans, verify, evaluate, auto-filter, status changes, filters by kind.
Sources: [src/pages/JobsPage.tsx](../src/pages/JobsPage.tsx), [src/components/JobDetailPanel.tsx](../src/components/JobDetailPanel.tsx), [docs/HOW_IT_WORKS.md](HOW_IT_WORKS.md). Default eval is slim fit (px-fit). Score below 3 → Skip; above 3.9 → Filtered. Unscored jobs stay in Inbox. Years shortfall clamps to Skip. Missing required skills cannot Apply.
Pipeline tabs: Inbox, Filtered, Applied, Interview, Rejected, Accepted, Skipped. Evaluate is folded into Inbox.
- E1 Browse Inbox. Grouped by company, search, sort, resize detail split, persist split width.
- E2 Open a job. Enter / click. JD loads (debounce). Open original URL (O). Open company (.).
- E3 Evaluate one job. E or Evaluate / Re-evaluate. Progress/logs. Score, band, strengths, gaps. Needs AI configured.
- E4 Evaluate selected. Checkbox selection + Evaluate (N). Bulk progress; errors listed.
- E5 Auto-filter. Inbox Auto-filter (T). All shown jobs or the selection. Summary toast. Unscored stay; low scores Skip; high scores Filtered.
- E6 Verify liveness. Verify all / shown / selected. Expired → Skip. Uncertain stays. Summary dismissible.
- E7 Manual status. Filtered (Y), Skip (X), back to Inbox (B), and later stages. Remove job.
- E8 Tailor CV and draft cover. ⇧T / ⇧L when status allows. Re-tailor / re-draft. Saved onto the job for Apply.
- E9 Keyboard triage. J/K next/prev, Esc close details, PageUp/Down scroll details.
- E10 Eval gates. Blacklisted company, dealbreaker prefs, missing AI key, JD fetch failure, years skip, skill skip. Use stubbed JD + stubbed model.
- E11 Re-evaluate after profile/CV change and confirm score/status update.
E2E: none. Bridge unit tests cover parse/gates; the UI loop is untested end to end.
Sources: [src/pages/ApplyMode.tsx](../src/pages/ApplyMode.tsx), [src/components/apply/ApplyRail.tsx](../src/components/apply/ApplyRail.tsx), [shared/apply-core.mjs](../shared/apply-core.mjs). Submit always needs confirmation. Passwords are never filled.
- A1 Single Apply. Inbox or Filtered job → Apply (A). Focused mode: ATS page left, rail right. Dock hidden.
- A2 Browser vs desktop. npm start uses Chrome/Obscura over CDP. Tauri uses embedded WKWebView. Default Playwright should cover the browser path; Tauri is a separate suite.
- A3 Session start failures. Missing URL, unreachable ATS, login wall, CAPTCHA. Rail shows error; Open original still works.
- A4 Fill. Fill from profile + answer bank + CV upload. Attach chosen favourite/default CV. Upload a new CV mid-apply. Check-these issues listed.
- A5 Manual field edits. Type in rail or on the page; both stay in sync. Passwords skipped.
- A6 Answer bank. Pin a suggested Q/A, dismiss suggestion, edit saved answers. Later applications reuse them.
- A7 Rail tabs. Answers, Job brief, Evaluation, Company.
- A8 Submit. Confirm dialog. Warn if required fields empty. Success: Application submitted or Submitted, unconfirmed. Not submitted path if the click fails.
- A9 Mark as applied. Without submitting, or after success. Job moves to Applied.
- A10 Skip in Apply. Pass without applying; job goes to Skipped; in a run, advance.
- A11 Focused Apply run. Filtered → Focused Apply (F) or FAB or home cover. Sequential queue in sessionStorage ([src/lib/apply-run.ts](../src/lib/apply-run.ts)). Refresh mid-run resumes. Mark applied · next. Last job finishes the run. End run returns to Filtered.
- A12 Apply selected. Inbox checkboxes → Apply selected. Queue kind selected; exit returns to Inbox.
- A13 Next job in queue without marking applied.
- A14 Exit Apply without finishing. Queue cleared when leaving without a run.
- A15 Apply tour from Help.
E2E: none. Component tests exist for ApplyMode, but no browser session against a fixture ATS form.
Recommended fixture: local HTML application form with text, select, file, password, and submit.
- F1 Applied tab. Bulk Interview, Skip. Open job, change status.
- F2 Interview tab. Bulk Reject or Accept.
- F3 Terminal tabs. Rejected / Accepted / Skipped → bulk back to Inbox.
- F4 Company application cap. After N applies, company and apply entry points show the cap.
- F5 Activity trail. Status changes appear under Discover → Activity.
E2E: none.
Profile tabs ([src/pages/ProfilePage.tsx](../src/pages/ProfilePage.tsx)): Personal, Contact & links, Applications (auth, background, self-ID), Answers, Memory.
- C1 Profile completeness and autosave. All sections persist after reload. Narrow-width deep links already partly covered.
- C2 Answer bank CRUD in Profile → Answers. Same answers Apply uses.
- C3 Memory CRUD. Assistant memories; delete from Profile → Memory.
- C4 Favourites. Upload, favourite, default, delete with confirm. Existing coverage in [e2e/cv-library.spec.mjs](../e2e/cv-library.spec.mjs).
- C5 Master CV. Edit career facts. Contact comes from Profile. Existing coverage in profile-workspace + cv specs.
- C5b Skills. Search a technology, set professional and total years and proficiency, reload. Coverage in [e2e/cv-skills.spec.mjs](../e2e/cv-skills.spec.mjs).
- C6 Import from a CV. Master editor → Import from a CV. AI transcribes; user confirms before write. Needs stubbed AI.
- C7 Studio. Empty studio → master. Layout controls, page limit, preview/save mismatch, Save as new, PDF download, MCP text. Largely covered in [e2e/cv.spec.mjs](../e2e/cv.spec.mjs).
- C8 Generated PDFs refresh when master or CV header changes. Already covered.
Tabs: General, Appearance, Storage, AI, freehire, Tracking limits, Help & tours, Data & reset.
- G1 General. Data path, env checks, developer mode.
- G2 Appearance. Mode, density, font. Theme shortcut.
- G3 Storage. Breakdown and clear buckets (activity, assistant, etc.).
- G4 AI settings. Provider, models, key, base URL. Developer prompts for eval and autofill; restore defaults.
- G5 freehire. Connect, test, defaults, sync, conflict resolve, disable. Mostly covered by Freehire e2e.
- G6 Help. Replay each tour.
- G7 Export backup from Settings (partially covered by backup e2e).
- G8 Restore after setup from Data & reset.
- G9 Reset scopes. Preferences, jobs, profile+CVs (reopens setup), everything (type RESET).
- G10 Move machines. Backup on A, restore on B; AI/Freehire keys are not in the backup.
- H1 Assistant chat. ⌘J. Requires ChatGPT key even if eval uses Codex. Opens AI settings if missing.
- H2 Assistant tools. Navigate, answer from profile/CV/jobs, fill Apply empty fields only, never passwords, never submit.
- H3 Proposals. Preference edits and memories persist only after Save. Dismiss leaves data unchanged.
- H4 MCP with UI closed. Health, jobs, scans. uiConnected false.
- H5 MCP with UI open. Heartbeat, navigate, apply field tools. Already partly covered.
- H6 MCP capture / LinkedIn import / reposts / liveness / inbox clear. API+MCP only; no primary UI found for LinkedIn paste import. Cover as MCP/bridge e2e if you want the full surface.
- H7 Destructive MCP ops require confirm: true.
From [docs/INSTALL.md](INSTALL.md). Not practical in current Playwright Chromium.
- T1 Menu bar. Job count, scan spinner, schedule checkboxes, Focused Apply, Open Inbox.
- T2 Quit Herald vs Quit and Stop Scans. Window close keeps schedules; stop unloads the service.
- T3 Embedded Apply webview. Login/CAPTCHA in-app.
- T4 Show in Finder after backup export.
- T5 Background scans unavailable when the service is down.
