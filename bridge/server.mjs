#!/usr/bin/env node
import http from "node:http";
import { menuBarStatus, enableDailyScanner } from "./menu-bar.mjs";
import { ensureDataLayout, codeRoot, dataRoot, portalsPath, pipelinePath, bridgePort, sameDataRoot } from "./paths.mjs";
import { probeEnvironment } from "./deps.mjs";
import {
  listPortals,
  upsertPortal,
  setPortalEnabled,
  bulkSetEnabled,
  deletePortal,
  updateFilters,
  importPortalsCatalog,
} from "./portals.mjs";
import {
  listInbox,
  updateInboxItem,
  clearInbox,
  verifyInboxJobs,
} from "./inbox.mjs";
import {
  runScan,
  listScanHistory,
  getScanHistoryRun,
  cancelActiveScan,
  getActiveScan,
  getScanSession,
  SCAN_TYPES,
} from "./scan-runner.mjs";
import { listRunningActivities } from "./running.mjs";
import { handleLogoRequest } from "./logo.mjs";
import { handleTechLogoRequest } from "./tech-logo.mjs";
import { getJobDetail } from "./job-details.mjs";
import { applyManager, ApplyError } from "./apply-session.mjs";
import { planApplyAnswers } from "./apply-plan.mjs";
import { AssistantLlmError } from "./assistant/llm.mjs";
import { normalizePlacement } from "./visible-browser.mjs";
import {
  dbInfo,
  listInboxJobs,
  openDatabase,
  setJobStatus,
  jobStatusCounts,
  listActivity,
} from "./db.mjs";
import {
  getProfileState,
  setProfile,
  completeOnboarding,
  isOnboardingCompleted,
  resetOnboarding,
  setOnboardingStep,
} from "./profile.mjs";
import { ResumeError } from "./resume.mjs";
import { handleCvStudio, refreshCurrentSavedCvs, waitForCvEdits, withCvEdits } from "./cv-routes.mjs";
import { CvPdfError, closeCvBrowser } from "./cv-pdf.mjs";
import { CvImportError } from "./cv-import.mjs";
import {
  StorageError,
  clearStorage,
  getStorageUsage,
  resetData,
} from "./storage.mjs";
import { BackupError, createBackup, receiveBackup, recoverInterruptedRestore, restoreBackup } from "./backup.mjs";
import {
  ensureCvDiskNames,
  getDefaultCv,
  listCvs,
  readCv,
  registerCv,
  removeCv,
  updateCv,
} from "./cvs.mjs";
import {
  listCompanies,
  getCompany,
  upsertCompany,
  setCompanyBlacklist,
  importCompassCompanies,
  getTrackingDefaults,
  setTrackingDefaults,
  checkApplyCaps,
  ensureCompanyForName,
} from "./companies.mjs";
import {
  listSchedules,
  setScheduleEnabled,
  upsertSchedule,
  deleteSchedule,
  runDueSchedules,
  runSchedule,
  isSchedulePassRunning,
  startSchedulePoller,
  scheduledScansPaused,
  setScheduledScansPaused,
} from "./schedules.mjs";
import {
  captureJob,
  importLinkedInAlert,
  runLivenessCheck,
  detectReposts,
  validatePortals,
  verifyPortals,
  portalHealthSummary,
  scanYieldSummary,
} from "./discovery.mjs";
import {
  getEvaluation,
  getEvaluationForJob,
  getEvaluateSettings,
  setEvaluateSettings,
  getDeveloperMode,
  setDeveloperMode,
} from "./evaluate.mjs";
import { listCodexModels, readCodexConfigModel, resolveCodexModel } from "./codex-cli.mjs";
import {
  getFreehireSettingsPublic,
  setFreehireSettings,
} from "./freehire-settings.mjs";
import {
  FreehireApiError,
} from "./freehire-client.mjs";
import {
  testFreehireConnection,
  runFreehireSync,
  listFreehireConflicts,
  resolveFreehireConflict,
} from "./freehire-sync.mjs";
import { runWorkerStream, listWorkers, getWorker, cancelWorker } from "./workers.mjs";
import { generateTailoredCv, getJobTailoredCvId } from "./tailored-cv.mjs";
import { draftCoverLetter, getJobCover } from "./cover.mjs";
import { autoFilterInbox } from "./auto-filter.mjs";
import { bulkSetJobStatus } from "./bulk-status.mjs";
import {
  startBulkRun,
  updateBulkRun,
  finishBulkRun,
} from "./bulk-run.mjs";

import { runAssistantTurn } from "./assistant/chat.mjs";
import { applyPreferencesPatch } from "./assistant/preferences.mjs";
import {
  DEFAULT_PROFILE_ID,
  MemoryError,
  clearMemories,
  clearThread,
  deleteMemory,
  listMemories,
  listThread,
  saveMemory,
  updateMemory,
} from "./assistant/memory.mjs";
import {
  allowedCommandNames,
  completeCommand,
  enqueueCommand,
  getCommand,
  getUiContext,
  putUiContext,
  subscribeCommands,
  waitForCommandResult,
} from "./ui-context.mjs";

const PORT = bridgePort();
const HOST = "127.0.0.1";
const managedBridge = process.env.HERALD_MANAGED_BRIDGE === "1";

function isLocalOrigin(origin) {
  return !origin || /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin) ||
    ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"].includes(origin);
}
let dataRequests = 0;
let transferringBackup = false;

function send(res, status, body, headers = {}) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type":
      typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Herald-Backup, X-Herald-Backup-Preferences",
    ...headers,
  });
  res.end(payload);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function notFound(res) {
  send(res, 404, { error: "Not found" });
}

function sse(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "Access-Control-Allow-Origin": "*",
  });
  const writeEvent = (event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };
  return writeEvent;
}

/** Map ApplyError to an HTTP response. Returns false for unknown errors. */
function sendApplyError(res, err) {
  if (!(err instanceof ApplyError)) return false;
  if (res.headersSent) {
    res.end();
    return true;
  }
  send(res, err.status, { error: err.message, code: err.code });
  return true;
}

async function handleBackup(req, res, path) {
  const origin = req.headers.origin;
  if (!isLocalOrigin(origin) || req.headers["x-herald-backup"] !== "1") {
    send(res, 403, { error: "Open Herald to back up or restore your data." });
    return;
  }
  if (transferringBackup || dataRequests || isSchedulePassRunning() || getActiveScan() ||
      applyManager.hasActive() || listRunningActivities().length) {
    send(res, 409, { error: "Herald is busy. Close Apply and wait for active work to finish before trying again." });
    return;
  }
  transferringBackup = true;
  try {
    await waitForCvEdits();
    const rawPreferences = req.headers["x-herald-backup-preferences"];
    let ui = {};
    if (typeof rawPreferences === "string") {
      try { ui = JSON.parse(decodeURIComponent(rawPreferences)); } catch { /* optional preferences */ }
    }
    const result = path === "/api/export"
      ? createBackup(ui)
      : await receiveBackup(req, (file) => restoreBackup(file, ui));
    if (path === "/api/export") req.resume();
    send(res, 200, result, { "Cache-Control": "no-store" });
  } finally {
    transferringBackup = false;
  }
}

const server = http.createServer(async (req, res) => {
  let tracksDataRequest = false;
  try {
    // The login service stays reachable even when no Herald window is open.
    // Reject web origins and Host values outside the local desktop boundary.
    if (managedBridge &&
        (!isLocalOrigin(req.headers.origin) ||
         !/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(req.headers.host ?? "") ||
         (req.headers["sec-fetch-site"] === "cross-site" && !req.headers.origin &&
          req.method !== "GET" && req.method !== "HEAD"))) {
      res.writeHead(403).end();
      return;
    }
    if (req.method === "OPTIONS") {
      send(res, 204, "");
      return;
    }

    const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    const path = url.pathname;

    if (req.method === "POST" && (path === "/api/export" || path === "/api/import")) {
      await handleBackup(req, res, path);
      return;
    }
    if (transferringBackup) {
      send(res, 409, { error: "A backup or restore is in progress." });
      return;
    }
    dataRequests++;
    tracksDataRequest = true;

    if (req.method === "GET" && path === "/api/health") {
      const layout = await ensureDataLayout();
      const environment = await probeEnvironment();
      send(res, 200, {
        ok: true,
        product: "Herald",
        version: "0.1.1",
        ...layout,
        codeRoot: codeRoot(),
        dataRoot: dataRoot(),
        portals: portalsPath(),
        pipeline: pipelinePath(),
        database: dbInfo(),
        scanTypes: SCAN_TYPES,
        activeScan: getActiveScan(),
        environment,
      });
      return;
    }

    if (req.method === "GET" && path === "/api/environment") {
      send(res, 200, await probeEnvironment());
      return;
    }

    if (req.method === "GET" && path === "/api/logo") {
      const result = await handleLogoRequest({
        company: url.searchParams.get("company") || "",
        domain: url.searchParams.get("domain") || "",
      });
      if (result.status === 200 && result.body) {
        res.writeHead(200, {
          "Content-Type": result.contentType || "image/png",
          "Cache-Control": "public, max-age=604800",
          "Access-Control-Allow-Origin": "*",
        });
        res.end(result.body);
        return;
      }
      send(res, result.status || 404, result.message || "no logo");
      return;
    }

    if (req.method === "GET" && path === "/api/tech-logo") {
      const result = await handleTechLogoRequest({
        slug: url.searchParams.get("slug") || "",
      });
      if (result.status === 200 && result.body) {
        res.writeHead(200, {
          "Content-Type": result.contentType || "image/svg+xml",
          "Cache-Control": "public, max-age=604800",
          "Access-Control-Allow-Origin": "*",
        });
        res.end(result.body);
        return;
      }
      send(res, result.status || 404, result.message || "no logo");
      return;
    }

    // --- Storage + reset (Settings) ---
    if (req.method === "GET" && path === "/api/storage") {
      send(res, 200, await getStorageUsage());
      return;
    }
    if (req.method === "POST" && path === "/api/storage/clear") {
      try {
        const body = await readJson(req);
        send(res, 200, await clearStorage(body?.target));
      } catch (err) {
        if (err instanceof StorageError) {
          send(res, err.status, { error: err.message });
          return;
        }
        throw err;
      }
      return;
    }
    if (req.method === "POST" && path === "/api/reset") {
      try {
        const body = await readJson(req);
        send(res, 200, await resetData(body?.scope));
      } catch (err) {
        if (err instanceof StorageError) {
          send(res, err.status, { error: err.message });
          return;
        }
        throw err;
      }
      return;
    }
    if (req.method === "GET" && path === "/api/portals") {
      send(res, 200, await listPortals());
      return;
    }

    if (req.method === "POST" && path === "/api/portals/import") {
      const body = await readJson(req);
      send(res, 200, await importPortalsCatalog(body));
      return;
    }

    if (req.method === "POST" && path === "/api/portals") {
      const body = await readJson(req);
      send(res, 200, await upsertPortal(body));
      return;
    }

    if (req.method === "PATCH" && path === "/api/portals/enabled") {
      const body = await readJson(req);
      send(res, 200, await setPortalEnabled(body));
      return;
    }

    if (req.method === "PATCH" && path === "/api/portals/bulk-enabled") {
      const body = await readJson(req);
      send(res, 200, await bulkSetEnabled(body));
      return;
    }

    if (req.method === "DELETE" && path === "/api/portals") {
      const body = await readJson(req);
      send(res, 200, await deletePortal(body));
      return;
    }

    if (req.method === "PUT" && path === "/api/portals/filters") {
      const body = await readJson(req);
      send(res, 200, await updateFilters(body));
      return;
    }

    if (req.method === "POST" && path === "/api/portals/validate") {
      send(res, 200, await validatePortals());
      return;
    }

    if (req.method === "POST" && path === "/api/portals/verify") {
      send(res, 200, await verifyPortals());
      return;
    }

    if (req.method === "GET" && path === "/api/portals/health") {
      send(res, 200, portalHealthSummary());
      return;
    }

    if (req.method === "GET" && path === "/api/inbox") {
      const includeDone = url.searchParams.get("includeDone") === "1";
      const status = url.searchParams.get("status") || undefined;
      send(res, 200, {
        jobs: status
          ? listInboxJobs({ status })
          : await listInbox({ includeDone }),
        counts: jobStatusCounts(),
      });
      return;
    }

    if (req.method === "GET" && path === "/api/jobs") {
      await ensureDataLayout();
      const status = url.searchParams.get("status") || undefined;
      send(res, 200, {
        jobs: listInboxJobs(status ? { status } : { includeDone: true }),
        counts: jobStatusCounts(),
      });
      return;
    }

    if (req.method === "GET" && path === "/api/menu-bar") {
      send(res, 200, await menuBarStatus());
      return;
    }

    if (req.method === "GET" && /^\/api\/jobs\/\d+\/detail$/.test(path)) {
      await ensureDataLayout();
      const id = Number(path.split("/")[3]);
      try {
        const detail = await getJobDetail(id, {
          refresh: url.searchParams.get("refresh") === "1",
        });
        send(res, 200, { detail });
      } catch (err) {
        if (err?.status === 404) {
          send(res, 404, { error: "Job not found" });
          return;
        }
        throw err;
      }
      return;
    }

    if (req.method === "PATCH" && path.startsWith("/api/jobs/") && path.endsWith("/status")) {
      await ensureDataLayout();
      const id = Number(path.split("/")[3]);
      const body = await readJson(req);
      const toStatus = body.status;
      if (toStatus === "applied") {
        const job = listInboxJobs({ includeDone: true }).find((j) => j.id === id);
        const caps = checkApplyCaps(job?.company || "", { force: Boolean(body.force) });
        if (!caps.ok) {
          send(res, 409, { error: caps.reason, company: caps.company });
          return;
        }
        if (job?.company) ensureCompanyForName(job.company);
      }
      const job = await setJobStatus(id, toStatus, {
        note: body.note,
        force: Boolean(body.force),
      });
      send(res, 200, { job, counts: jobStatusCounts() });
      return;
    }

    if (req.method === "POST" && path === "/api/inbox/verify") {
      const body = await readJson(req);
      const urls = Array.isArray(body?.urls)
        ? body.urls.filter((u) => typeof u === "string")
        : undefined;
      try {
        send(res, 200, await verifyInboxJobs({ urls }));
      } catch (err) {
        if (err?.code === "VERIFY_BUSY") {
          send(res, 409, { error: err.message });
          return;
        }
        throw err;
      }
      return;
    }

    if (req.method === "GET" && path === "/api/activity/running") {
      send(res, 200, { running: listRunningActivities() });
      return;
    }

    if (req.method === "POST" && path === "/api/activity/running-bulk") {
      const body = await readJson(req);
      try {
        const entry = startBulkRun({
          id: body.id,
          kind: body.kind,
          title: body.title,
          total: body.total,
          stats: body.stats,
          current: body.current,
        });
        send(res, 200, { run: entry });
      } catch (err) {
        send(res, err?.status === 400 ? 400 : 500, {
          error: err?.message || String(err),
        });
      }
      return;
    }

    if (req.method === "PATCH" && path.startsWith("/api/activity/running-bulk/")) {
      const id = decodeURIComponent(path.slice("/api/activity/running-bulk/".length));
      const body = await readJson(req);
      const entry = updateBulkRun(id, body);
      if (!entry) {
        send(res, 404, { error: "Bulk run not found" });
        return;
      }
      send(res, 200, { run: entry });
      return;
    }

    if (req.method === "DELETE" && path.startsWith("/api/activity/running-bulk/")) {
      const id = decodeURIComponent(path.slice("/api/activity/running-bulk/".length));
      const entry = finishBulkRun(id);
      send(res, 200, { run: entry, existed: Boolean(entry) });
      return;
    }

    if (req.method === "GET" && path === "/api/activity") {
      await ensureDataLayout();
      const before = url.searchParams.get("before");
      send(
        res,
        200,
        listActivity({
          kind: url.searchParams.get("kind") || undefined,
          q: url.searchParams.get("q") || undefined,
          before: before ? Number(before) : undefined,
          limit: Number(url.searchParams.get("limit")) || 50,
        }),
      );
      return;
    }

    if (req.method === "POST" && path === "/api/inbox") {
      const body = await readJson(req);
      send(res, 200, await updateInboxItem(body));
      return;
    }

    if (req.method === "DELETE" && path === "/api/inbox") {
      send(res, 200, await clearInbox());
      return;
    }

    if (req.method === "GET" && path === "/api/profile") {
      await ensureDataLayout();
      send(res, 200, getProfileState());
      return;
    }

    // --- CV library (attached to application file inputs) ---
    {
      const textMatch = path.match(/^\/api\/profile\/cvs\/([^/]+)\/text$/);
      if (req.method === "GET" && textMatch) {
        await ensureDataLayout();
        try {
          const { getCvText } = await import("./assistant/cv-text.mjs");
          await waitForCvEdits();
          const result = await getCvText(decodeURIComponent(textMatch[1]));
          if (!result) {
            send(res, 404, { error: "CV not found" });
            return;
          }
          send(res, 200, result);
        } catch (err) {
          send(res, err?.status || 400, { error: err?.message || String(err) });
        }
        return;
      }
    }
    if (path === "/api/profile/cvs" || path.startsWith("/api/profile/cvs/")) {
      await ensureDataLayout();
      if (req.method === "GET") await waitForCvEdits();
      try {
        const id = path === "/api/profile/cvs" ? "" : decodeURIComponent(path.split("/")[4] || "");
        if (!id) {
          if (req.method === "GET") {
            send(res, 200, { cvs: await listCvs() });
            return;
          }
          if (req.method === "POST") {
            const body = await readJson(req);
            const cv = await registerCv({
              name: body?.name,
              base64: body?.base64,
              label: body?.label,
              tags: body?.tags,
              makeDefault: body?.makeDefault === true,
            });
            send(res, 200, { cv, cvs: await listCvs() });
            return;
          }
        } else {
          if (req.method === "GET") {
            const full = await readCv(id);
            if (!full) {
              send(res, 404, { error: "CV not found" });
              return;
            }
            if (url.searchParams.get("content") === "1") {
              send(res, 200, full);
            } else {
              const { base64: _b, ...meta } = full;
              send(res, 200, { cv: meta });
            }
            return;
          }
          if (req.method === "PATCH") {
            const body = await readJson(req);
            const update = () => updateCv(id, {
              label: body?.label,
              tags: body?.tags,
              isDefault: body?.isDefault,
              favourite: body?.favourite,
              name: body?.name,
              base64: body?.base64,
            });
            const cv = await (body?.base64 ? withCvEdits(update) : update());
            send(res, 200, { cv, cvs: await listCvs() });
            return;
          }
          if (req.method === "DELETE") {
            send(res, 200, { cvs: await removeCv(id) });
            return;
          }
        }
      } catch (err) {
        if (err instanceof ResumeError) {
          send(res, err.status, { error: err.message });
          return;
        }
        throw err;
      }
    }

    // Compatibility alias: the old single resume maps to the default CV.
    if (path === "/api/profile/resume") {
      await ensureDataLayout();
      try {
        if (req.method === "GET") {
          await waitForCvEdits();
          if (url.searchParams.get("content") === "1") {
            const full = await readCv(url.searchParams.get("cv") || undefined);
            if (!full) {
              send(res, 404, { error: "No CV saved" });
              return;
            }
            send(res, 200, full);
            return;
          }
          send(res, 200, { resume: await getDefaultCv() });
          return;
        }
        if (req.method === "PUT") {
          const body = await readJson(req);
          const cv = await withCvEdits(async () => {
            const current = await getDefaultCv();
            return current
              ? updateCv(current.id, { name: body?.name, base64: body?.base64 })
              : registerCv({ name: body?.name, base64: body?.base64 });
          });
          send(res, 200, { resume: cv });
          return;
        }
        if (req.method === "DELETE") {
          const current = await getDefaultCv();
          if (current) await removeCv(current.id);
          send(res, 200, { resume: await getDefaultCv() });
          return;
        }
      } catch (err) {
        if (err instanceof ResumeError) {
          send(res, err.status, { error: err.message });
          return;
        }
        throw err;
      }
    }

    // --- Master CV and the CV studio ---
    if (path === "/api/cv/master" || path.startsWith("/api/cv/") || /^\/api\/profile\/cvs\/[^/]+\/rebuild$/.test(path)) {
      await ensureDataLayout();
      try {
        const handled = await handleCvStudio({ req, res, path, readJson, send });
        if (handled) return;
      } catch (err) {
        if (err instanceof ResumeError || err instanceof CvPdfError || err instanceof CvImportError) {
          send(res, err.status ?? 400, { error: err.message, code: err.code });
          return;
        }
        throw err;
      }
    }

    if (req.method === "PUT" && path === "/api/profile") {
      await ensureDataLayout();
      const body = await readJson(req);
      const state = await withCvEdits(async () => {
        setProfile(body?.profile ?? body);
        await refreshCurrentSavedCvs();
        return getProfileState();
      });
      send(res, 200, state);
      return;
    }

    if (req.method === "POST" && path === "/api/onboarding/complete") {
      await ensureDataLayout();
      send(res, 200, completeOnboarding());
      return;
    }

    if (req.method === "PUT" && path === "/api/onboarding/step") {
      await ensureDataLayout();
      const body = await readJson(req);
      setOnboardingStep(body?.step);
      send(res, 200, getProfileState());
      return;
    }

    if (req.method === "POST" && path === "/api/onboarding/reset") {
      await ensureDataLayout();
      send(res, 200, resetOnboarding());
      return;
    }

    if (req.method === "GET" && path === "/api/scan/history") {
      const limit = url.searchParams.get("limit");
      send(res, 200, await listScanHistory({ limit: limit ? Number(limit) : 20 }));
      return;
    }

    if (req.method === "GET" && path.startsWith("/api/scan/history/")) {
      const id = path.slice("/api/scan/history/".length);
      const result = await getScanHistoryRun(id);
      if (!result.run) {
        send(res, 404, { error: "Scan run not found" });
        return;
      }
      send(res, 200, result);
      return;
    }

    if (req.method === "GET" && path === "/api/scan/active") {
      send(res, 200, {
        active: getActiveScan(),
        session: getScanSession(),
      });
      return;
    }

    if (req.method === "POST" && path === "/api/scan/cancel") {
      send(res, 200, cancelActiveScan());
      return;
    }

    if (req.method === "GET" && path === "/api/scan/yield") {
      send(res, 200, scanYieldSummary());
      return;
    }

    if (req.method === "POST" && path === "/api/scan") {
      const body = await readJson(req);
      // Keep the scan alive if the SSE client drops (HMR/remount/navigation).
      // Explicit cancel is the only way to stop it.
      let clientGone = false;
      res.on("close", () => {
        clientGone = true;
      });
      const rawWrite = sse(res);
      const writeEvent = (event, data) => {
        if (clientGone) return;
        try {
          rawWrite(event, data);
        } catch {
          clientGone = true;
        }
      };
      writeEvent("status", { phase: "starting" });
      try {
        const seeds = Array.isArray(body.seeds)
          ? body.seeds.map(String).filter(Boolean)
          : undefined;
        const result = await runScan({
          scanType: body.scanType || "portals",
          dryRun: Boolean(body.dryRun),
          company: body.company || undefined,
          since: body.since,
          limit: body.limit,
          q: body.q,
          q_fields: body.q_fields,
          category: body.category,
          skills: body.skills,
          countries: body.countries,
          regions: body.regions,
          cities: body.cities,
          work_mode: body.work_mode,
          seniority: body.seniority,
          employment_type: body.employment_type,
          sort: body.sort,
          order: body.order,
          offset: body.offset,
          hide_seen: body.hide_seen,
          salary_min: body.salary_min,
          salary_max: body.salary_max,
          salary_currency: body.salary_currency,
          posted_within_days: body.posted_within_days,
          shuffle: body.shuffle,
          seeds,
          liveness: Boolean(body.liveness),
          verify: Boolean(body.verify),
          postedAfter: body.postedAfter || undefined,
          postedBefore: body.postedBefore || undefined,
          headedFallback: Boolean(body.headedFallback),
          throttle: body.throttle,
          includeBlacklisted: Boolean(body.includeBlacklisted),
          rediscover404: Boolean(body.rediscover404),
          quiet: Boolean(body.quiet),
          json: true,
          onLine: (stream, line) => writeEvent("log", { stream, line }),
          onOffer: (payload) => writeEvent("offer", payload),
        });
        writeEvent("done", {
          exitCode: result.exitCode,
          receipt: result.receipt,
          scanType: result.scanType,
          offers: getScanSession()?.offers || [],
          counts: (() => {
            try {
              return jobStatusCounts();
            } catch {
              return null;
            }
          })(),
        });
      } catch (err) {
        writeEvent("error", { message: err?.message || String(err) });
      }
      if (!clientGone) {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
      return;
    }

    if (req.method === "PATCH" && /^\/api\/schedules\/\d+\/enabled$/.test(path)) {
      const body = await readJson(req);
      try {
        send(res, 200, { schedule: await setScheduleEnabled(Number(path.split("/")[3]), body.enabled) });
      } catch (err) {
        send(res, err.status || 500, { error: err.message });
      }
      return;
    }

    if (req.method === "POST" && /^\/api\/menu-bar\/scanners\/[a-z-]+\/daily$/.test(path)) {
      try {
        send(res, 200, { schedules: await enableDailyScanner(path.split("/")[4]) });
      } catch (err) {
        send(res, err.status || 500, { error: err.message });
      }
      return;
    }

    if (req.method === "GET" && path === "/api/schedules") {
      send(res, 200, { schedules: await listSchedules(), paused: await scheduledScansPaused() });
      return;
    }

    if (req.method === "PATCH" && path === "/api/schedules/pause") {
      const body = await readJson(req);
      try {
        send(res, 200, { paused: await setScheduledScansPaused(body.paused) });
      } catch (err) {
        send(res, err.status || 500, { error: err.message });
      }
      return;
    }

    if (req.method === "POST" && path === "/api/schedules") {
      const body = await readJson(req);
      send(res, 200, { schedule: await upsertSchedule(body) });
      return;
    }

    if (req.method === "DELETE" && path.startsWith("/api/schedules/")) {
      const id = Number(path.split("/")[3]);
      send(res, 200, await deleteSchedule(id));
      return;
    }

    if (req.method === "POST" && path === "/api/schedules/run-due") {
      send(res, 200, await runDueSchedules());
      return;
    }

    if (
      req.method === "POST" &&
      /^\/api\/schedules\/\d+\/run$/.test(path)
    ) {
      const id = Number(path.split("/")[3]);
      send(res, 200, await runSchedule(id));
      return;
    }

    if (req.method === "GET" && path === "/api/settings/tracking") {
      await ensureDataLayout();
      send(res, 200, { tracking: getTrackingDefaults() });
      return;
    }

    if (req.method === "PUT" && path === "/api/settings/tracking") {
      await ensureDataLayout();
      const body = await readJson(req);
      send(res, 200, { tracking: setTrackingDefaults(body) });
      return;
    }

    if (req.method === "GET" && path === "/api/companies") {
      await ensureDataLayout();
      send(res, 200, {
        companies: listCompanies({
          q: url.searchParams.get("q") || "",
          trackedOnly: url.searchParams.get("tracked") === "1",
        }),
      });
      return;
    }

    if (req.method === "POST" && path === "/api/companies/import-compass") {
      send(res, 200, await importCompassCompanies());
      return;
    }

    if (req.method === "POST" && path === "/api/companies") {
      await ensureDataLayout();
      const body = await readJson(req);
      send(res, 200, { company: upsertCompany(body) });
      return;
    }

    if (req.method === "GET" && path.startsWith("/api/companies/")) {
      await ensureDataLayout();
      const slug = decodeURIComponent(path.slice("/api/companies/".length));
      send(res, 200, { company: getCompany(slug) });
      return;
    }

    if (req.method === "POST" && path.startsWith("/api/companies/") && path.endsWith("/blacklist")) {
      await ensureDataLayout();
      const slug = decodeURIComponent(
        path.slice("/api/companies/".length, -"/blacklist".length),
      );
      const body = await readJson(req);
      send(res, 200, {
        company: await setCompanyBlacklist(slug, body.blacklisted !== false),
      });
      return;
    }

    if (req.method === "POST" && path === "/api/capture") {
      const body = await readJson(req);
      send(res, 200, await captureJob(body));
      return;
    }

    if (req.method === "POST" && path === "/api/linkedin-import") {
      const body = await readJson(req);
      send(res, 200, await importLinkedInAlert(body));
      return;
    }

    if (req.method === "POST" && path === "/api/liveness") {
      send(res, 200, await runLivenessCheck());
      return;
    }

    if (req.method === "POST" && path === "/api/reposts") {
      send(res, 200, await detectReposts());
      return;
    }

    // --- Assistant (chat, thread, memory) ---
    if (path.startsWith("/api/assistant/")) {
      await ensureDataLayout();
      const sub = path.slice("/api/assistant/".length);
      try {
        if (req.method === "POST" && sub === "chat") {
          const body = await readJson(req);
          const writeEvent = sse(res);
          const ctrl = new AbortController();
          res.on("close", () => ctrl.abort());
          await runAssistantTurn({
            messages: body.messages,
            context: body.context,
            profileId: DEFAULT_PROFILE_ID,
            emit: (event, data) => {
              if (!res.writableEnded) writeEvent(event, data);
            },
            signal: ctrl.signal,
          });
          res.end();
          return;
        }
        if (sub === "thread") {
          if (req.method === "GET") {
            send(res, 200, {
              messages: listThread(DEFAULT_PROFILE_ID)
                .map((m) => m.message)
                .filter(Boolean),
            });
            return;
          }
          if (req.method === "DELETE") {
            clearThread(DEFAULT_PROFILE_ID);
            send(res, 200, { ok: true });
            return;
          }
        }
        if (sub === "preferences" && req.method === "POST") {
          const body = await readJson(req);
          try {
            send(res, 200, { preferences: await applyPreferencesPatch(body.patch) });
          } catch (err) {
            send(res, err?.status === 400 ? 400 : 500, { error: err?.message || String(err) });
          }
          return;
        }
        if (sub === "memory" || sub.startsWith("memory/")) {
          const id = sub === "memory" ? "" : decodeURIComponent(sub.split("/")[1] || "");
          if (!id) {
            if (req.method === "GET") {
              send(res, 200, {
                memories: listMemories({
                  profileId: DEFAULT_PROFILE_ID,
                  q: url.searchParams.get("q") || "",
                  kind: url.searchParams.get("kind") || undefined,
                }),
              });
              return;
            }
            if (req.method === "POST") {
              const body = await readJson(req);
              send(res, 200, { memory: saveMemory(body, DEFAULT_PROFILE_ID) });
              return;
            }
            if (req.method === "DELETE") {
              send(res, 200, { removed: clearMemories(DEFAULT_PROFILE_ID) });
              return;
            }
          } else {
            if (req.method === "PATCH") {
              const body = await readJson(req);
              send(res, 200, { memory: updateMemory(id, body, DEFAULT_PROFILE_ID) });
              return;
            }
            if (req.method === "DELETE") {
              deleteMemory(id, DEFAULT_PROFILE_ID);
              send(res, 200, { ok: true });
              return;
            }
          }
        }
      } catch (err) {
        if (err instanceof MemoryError) {
          send(res, err.status, { error: err.message });
          return;
        }
        throw err;
      }
    }

    if (req.method === "GET" && path === "/api/ai/settings") {
      await ensureDataLayout();
      const s = getEvaluateSettings();
      send(res, 200, {
        ...s,
        provider: s.provider === "codex" ? "codex" : "chatgpt",
        apiKey: s.apiKey ? "••••••••" : "",
        hasKey: Boolean(s.apiKey),
        codexModel: s.codexModel || "",
      });
      return;
    }

    if (req.method === "GET" && path === "/api/settings/developer") {
      await ensureDataLayout();
      send(res, 200, { enabled: getDeveloperMode() });
      return;
    }

    if (req.method === "PUT" && path === "/api/settings/developer") {
      await ensureDataLayout();
      const body = await readJson(req);
      send(res, 200, { enabled: setDeveloperMode(body.enabled) });
      return;
    }

    if (req.method === "PUT" && path === "/api/ai/settings") {
      await ensureDataLayout();
      const body = await readJson(req);
      const saved = setEvaluateSettings(body);
      send(res, 200, { ...saved, hasKey: Boolean(saved.apiKey && saved.apiKey !== "") });
      return;
    }

    if (req.method === "GET" && path === "/api/ai/codex-models") {
      const models = await listCodexModels();
      const settings = getEvaluateSettings();
      const resolved = await resolveCodexModel(settings.codexModel, { models });
      send(res, 200, {
        installed: models.length > 0,
        models: models
          .filter((m) => m.visibility === "list")
          .map((m) => ({ id: m.id, display: m.display || m.id })),
        configModel: readCodexConfigModel(),
        suggestedModel: resolved.model || "",
        fallbackFrom: resolved.fallbackFrom,
      });
      return;
    }

    // --- freehire.me integration ---
    if (req.method === "GET" && path === "/api/freehire/settings") {
      await ensureDataLayout();
      send(res, 200, getFreehireSettingsPublic());
      return;
    }

    if (req.method === "PUT" && path === "/api/freehire/settings") {
      await ensureDataLayout();
      const body = await readJson(req);
      send(res, 200, setFreehireSettings(body || {}));
      return;
    }

    if (req.method === "POST" && path === "/api/freehire/test") {
      await ensureDataLayout();
      try {
        const body = await readJson(req).catch(() => ({}));
        const result = await testFreehireConnection({
          apiKey: body?.apiKey || undefined,
        });
        send(res, 200, result);
      } catch (err) {
        const status = err instanceof FreehireApiError ? err.status || 400 : 400;
        send(res, status >= 400 && status < 600 ? status : 400, {
          error: err?.message || String(err),
        });
      }
      return;
    }

    if (req.method === "POST" && path === "/api/freehire/sync") {
      await ensureDataLayout();
      try {
        const result = await runFreehireSync();
        await withCvEdits(refreshCurrentSavedCvs);
        send(res, 200, result);
      } catch (err) {
        const status = err instanceof FreehireApiError ? err.status || 400 : 400;
        send(res, status >= 400 && status < 600 ? status : 400, {
          error: err?.message || String(err),
        });
      }
      return;
    }

    if (req.method === "GET" && path === "/api/freehire/conflicts") {
      await ensureDataLayout();
      send(res, 200, { conflicts: listFreehireConflicts() });
      return;
    }

    {
      const resolveMatch = path.match(
        /^\/api\/freehire\/conflicts\/([^/]+)\/resolve$/,
      );
      if (req.method === "POST" && resolveMatch) {
        await ensureDataLayout();
        try {
          const body = await readJson(req);
          const choice = body?.choice;
          if (choice !== "local" && choice !== "remote" && choice !== "skip") {
            send(res, 400, { error: "choice must be local, remote, or skip" });
            return;
          }
          const result = await resolveFreehireConflict(resolveMatch[1], choice);
          await withCvEdits(refreshCurrentSavedCvs);
          send(res, 200, result);
        } catch (err) {
          const status =
            err instanceof FreehireApiError ? err.status || 400 : 400;
          send(res, status >= 400 && status < 600 ? status : 400, {
            error: err?.message || String(err),
          });
        }
        return;
      }
    }

    // --- UI context + MCP command bus ---
    if (req.method === "GET" && path === "/api/ui/context") {
      send(res, 200, { context: getUiContext(), commands: allowedCommandNames() });
      return;
    }
    if (req.method === "PUT" && path === "/api/ui/context") {
      const body = await readJson(req);
      send(res, 200, { context: putUiContext(body || {}) });
      return;
    }
    if (req.method === "POST" && path === "/api/ui/command") {
      try {
        const body = await readJson(req);
        const cmd = enqueueCommand({
          name: body?.name,
          arguments: body?.arguments,
        });
        const waitMs =
          body?.waitMs === 0 || body?.wait === false
            ? 0
            : body?.waitMs != null
              ? Number(body.waitMs)
              : 30_000;
        if (waitMs <= 0) {
          send(res, 200, { id: cmd.id, command: getCommand(cmd.id) });
          return;
        }
        const result = await waitForCommandResult(cmd.id, waitMs);
        send(res, 200, result);
      } catch (err) {
        send(res, err?.status || 400, { error: err?.message || String(err), code: err?.code });
      }
      return;
    }
    if (req.method === "GET" && path === "/api/ui/commands/stream") {
      const writeEvent = sse(res);
      const unsub = subscribeCommands(writeEvent);
      const ping = setInterval(() => {
        try {
          writeEvent("ping", { t: Date.now() });
        } catch {
          /* closed */
        }
      }, 15_000);
      req.on("close", () => {
        clearInterval(ping);
        unsub();
      });
      return;
    }
    {
      const m = path.match(/^\/api\/ui\/command\/([\w-]+)(?:\/(result))?$/);
      if (m) {
        const id = m[1];
        const action = m[2] || "";
        if (req.method === "GET" && !action) {
          const cmd = getCommand(id);
          if (!cmd) {
            send(res, 404, { error: "Unknown command id" });
            return;
          }
          send(res, 200, { command: cmd });
          return;
        }
        if (req.method === "POST" && action === "result") {
          try {
            const body = await readJson(req);
            send(res, 200, { command: completeCommand(id, body || {}) });
          } catch (err) {
            send(res, err?.status || 400, {
              error: err?.message || String(err),
              code: err?.code,
            });
          }
          return;
        }
      }
    }

    if (req.method === "GET" && path === "/api/apply") {
      send(res, 200, { sessions: applyManager.list() });
      return;
    }

    // --- Apply sessions (Obscura-backed) ---
    if (req.method === "POST" && /^\/api\/jobs\/\d+\/apply\/session$/.test(path)) {
      await ensureDataLayout();
      const id = Number(path.split("/")[3]);
      const job = listInboxJobs({ includeDone: true }).find((j) => j.id === id);
      if (!job) {
        send(res, 404, { error: "Job not found" });
        return;
      }
      const body = await readJson(req);
      try {
        send(res, 200, {
          session: await applyManager.start({
            jobId: id,
            url: job.url,
            visible: body.visible === true,
            placement: normalizePlacement(body.placement),
          }),
        });
      } catch (err) {
        if (sendApplyError(res, err)) return;
        throw err;
      }
      return;
    }

    {
      const m = path.match(
        /^\/api\/apply\/([\w-]+)(?:\/(stream|input|focus|field|fill-profile|submit|upload|options))?$/,
      );
      if (m) {
        const sid = m[1];
        const action = m[2] || "";
        try {
          if (req.method === "DELETE" && !action) {
            await applyManager.close(sid);
            send(res, 200, { ok: true });
            return;
          }
          if (req.method === "GET" && !action) {
            send(res, 200, { session: applyManager.state(sid) });
            return;
          }
          if (req.method === "GET" && action === "stream") {
            applyManager.state(sid); // 404 before opening the stream
            const writeEvent = sse(res);
            let closed = false;
            req.on("close", () => {
              closed = true;
            });
            let lastState = "";
            let lastFrame = "";
            while (!closed) {
              try {
                const state = await applyManager.refresh(sid);
                const hash = JSON.stringify(state);
                if (hash !== lastState) {
                  lastState = hash;
                  writeEvent("state", { session: state });
                }
                if (state.capabilities.screenshot) {
                  const f = await applyManager.frame(sid);
                  if (f && f.frame !== lastFrame) {
                    lastFrame = f.frame;
                    writeEvent("frame", f);
                  }
                }
              } catch (err) {
                writeEvent("error", { message: err?.message || String(err) });
                break;
              }
              await new Promise((r) => setTimeout(r, 1500));
            }
            res.end();
            return;
          }
          if (req.method === "POST" && action) {
            const body = await readJson(req);
            if (action === "input") {
              send(res, 200, { session: await applyManager.input(sid, body) });
              return;
            }
            if (action === "focus") {
              send(res, 200, { session: await applyManager.focusField(sid, body.index) });
              return;
            }
            if (action === "field") {
              send(res, 200, {
                session: await applyManager.setField(sid, body.index, body.value),
              });
              return;
            }
            if (action === "fill-profile") {
              const { filled, ...session } = await applyManager.fillFromProfile(sid);
              send(res, 200, { session, filled });
              return;
            }
            if (action === "upload") {
              await waitForCvEdits();
              send(res, 200, {
                session: await applyManager.uploadResume(sid, body.index, body.cvId),
              });
              return;
            }
            if (action === "options") {
              send(res, 200, {
                session: await applyManager.listFieldOptions(sid, body.index),
              });
              return;
            }
            if (action === "submit") {
              send(res, 200, {
                session: await applyManager.submit(sid, {
                  confirm: body.confirm === true,
                  force: body.force === true,
                }),
              });
              return;
            }
          }
        } catch (err) {
          if (sendApplyError(res, err)) return;
          throw err;
        }
      }
    }

    if (req.method === "POST" && path === "/api/apply/plan-answers") {
      const body = await readJson(req);
      try {
        const result = await planApplyAnswers({
          jobId: body.jobId,
          fields: body.fields,
          cvId: body.cvId,
        });
        send(res, 200, result);
      } catch (err) {
        if (err instanceof AssistantLlmError) {
          send(res, err.status || 502, { error: err.message, code: err.code });
          return;
        }
        send(res, err?.status || 500, { error: err?.message || String(err) });
      }
      return;
    }

    if (req.method === "GET" && path.startsWith("/api/evaluations/")) {
      const id = Number(path.split("/")[3]);
      send(res, 200, { evaluation: getEvaluation(id) });
      return;
    }

    if (req.method === "GET" && /^\/api\/jobs\/\d+\/evaluation$/.test(path)) {
      const jobId = Number(path.split("/")[3]);
      send(res, 200, { evaluation: getEvaluationForJob(jobId) });
      return;
    }

    if (req.method === "POST" && path === "/api/evaluate") {
      const body = await readJson(req);
      const writeEvent = sse(res);
      try {
        const final = await runWorkerStream(
          {
            kind: "evaluate",
            jobId: body.jobId,
            jdText: body.jdText,
            provider: body.provider,
          },
          (type, data) => {
            if (type === "done") {
              writeEvent("done", {
                evaluation: data?.result ?? null,
                workerId: data?.id,
                status: data?.status,
                error: data?.error ?? null,
              });
              return;
            }
            writeEvent(type, data);
          },
        );
        if (final?.status === "error") {
          writeEvent("error", { message: final.error || "Evaluate failed", code: final.code });
        }
      } catch (err) {
        writeEvent("error", { message: err?.message || String(err), code: err?.code });
      }
      res.end();
      return;
    }

    if (req.method === "GET" && path === "/api/workers") {
      send(res, 200, listWorkers());
      return;
    }

    if (req.method === "GET" && path.startsWith("/api/workers/")) {
      const id = path.split("/")[3];
      const worker = getWorker(id);
      if (!worker) {
        send(res, 404, { error: "Worker not found" });
        return;
      }
      send(res, 200, { worker });
      return;
    }

    if (req.method === "DELETE" && path.startsWith("/api/workers/")) {
      const id = path.split("/")[3];
      send(res, 200, { worker: cancelWorker(id) });
      return;
    }

    if (req.method === "POST" && path === "/api/workers") {
      const body = await readJson(req);
      const writeEvent = sse(res);
      try {
        const final = await runWorkerStream(body, writeEvent);
        if (final?.status === "error") {
          writeEvent("error", { message: final.error || "Worker failed" });
        }
      } catch (err) {
        writeEvent("error", { message: err?.message || String(err), code: err?.code });
      }
      res.end();
      return;
    }

    if (req.method === "POST" && path === "/api/jobs/tailored-cv") {
      const body = await readJson(req);
      const writeEvent = sse(res);
      writeEvent("status", { phase: "starting" });
      try {
        const result = await generateTailoredCv({
          jobId: body.jobId,
          evaluationId: body.evaluationId,
          provider: body.provider,
          force: body.force === true,
          onLine: (stream, line) => writeEvent("log", { stream, line }),
        });
        await withCvEdits(refreshCurrentSavedCvs);
        writeEvent("done", { result });
      } catch (err) {
        writeEvent("error", { message: err?.message || String(err), code: err?.code });
      }
      res.end();
      return;
    }

    if (req.method === "POST" && path === "/api/jobs/cover") {
      const body = await readJson(req);
      const writeEvent = sse(res);
      writeEvent("status", { phase: "starting" });
      try {
        const result = await draftCoverLetter({
          jobId: body.jobId,
          evaluationId: body.evaluationId,
          provider: body.provider,
          onLine: (stream, line) => writeEvent("log", { stream, line }),
        });
        writeEvent("done", { result });
      } catch (err) {
        writeEvent("error", { message: err?.message || String(err), code: err?.code });
      }
      res.end();
      return;
    }

    if (req.method === "GET" && /^\/api\/jobs\/\d+\/cover$/.test(path)) {
      const jobId = Number(path.split("/")[3]);
      send(res, 200, {
        coverMd: getJobCover(jobId),
        tailoredCvId: getJobTailoredCvId(jobId),
      });
      return;
    }

    if (
      req.method === "POST" &&
      (path === "/api/jobs/auto-filter" || path === "/api/jobs/triage")
    ) {
      const body = await readJson(req);
      const writeEvent = sse(res);
      writeEvent("status", { phase: "starting" });
      try {
        const result = await autoFilterInbox({
          urls: body.urls,
          limit: body.limit,
          apply: body.apply === true,
          onLine: (stream, line) => writeEvent("log", { stream, line }),
        });
        writeEvent("done", { result });
      } catch (err) {
        writeEvent("error", { message: err?.message || String(err), code: err?.code });
      }
      res.end();
      return;
    }

    if (req.method === "POST" && path === "/api/jobs/bulk-status") {
      const body = await readJson(req);
      const writeEvent = sse(res);
      writeEvent("status", { phase: "starting" });
      try {
        const result = await bulkSetJobStatus({
          ids: body.ids,
          status: body.status,
          force: body.force === true,
          note: body.note,
          onLine: (stream, line) => writeEvent("log", { stream, line }),
        });
        writeEvent("done", { result });
      } catch (err) {
        writeEvent("error", {
          message: err?.message || String(err),
          code: err?.code,
        });
      }
      res.end();
      return;
    }

    notFound(res);
  } catch (err) {
    send(res, err instanceof BackupError ? err.status : err?.status === 400 ? 400 : 500, {
      error: err?.message || String(err),
    });
  } finally {
    if (tracksDataRequest) dataRequests--;
  }
});

await openDatabase();
recoverInterruptedRestore();
await ensureDataLayout();
await ensureCvDiskNames().catch((err) => {
  console.warn("[bridge] CV disk rename skipped:", err?.message || err);
});

server.on("error", async (err) => {
  if (managedBridge || err?.code !== "EADDRINUSE") {
    console.error(err);
    process.exit(1);
  }
  try {
    const res = await fetch(`http://${HOST}:${PORT}/api/health`);
    if (!res.ok) throw new Error(`health ${res.status}`);
    const body = await res.json();
    const runningRoot = body.dataRoot || body.database?.dataRoot;
    const expectedRoot = dataRoot();
    if (runningRoot && !sameDataRoot(runningRoot, expectedRoot)) {
      console.error(`Port ${PORT} is held by a Herald bridge using a different data folder.`);
      console.error(`  running: ${runningRoot}`);
      console.error(`  this process: ${expectedRoot}`);
      console.error("Stop the other bridge before starting this one.");
      process.exit(1);
    }
    console.log(`Herald bridge already running on http://${HOST}:${PORT}`);
    console.log(`  code: ${body.codeRoot || codeRoot()}`);
    console.log(`  data: ${runningRoot || expectedRoot}`);
    console.log("  (reusing it; this process stays idle until you stop npm)");
    setInterval(() => {}, 1 << 30);
  } catch (e) {
    console.error(`Port ${PORT} in use but health check failed:`, e?.message || e);
    process.exit(1);
  }
});

// Don't orphan the Obscura child process when the bridge stops.
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.once(sig, () => {
    cancelActiveScan();
    Promise.all([applyManager.closeAll().catch(() => {}), closeCvBrowser()]).finally(() => process.exit(0));
  });
}

server.listen(PORT, HOST, () => {
  console.log(`Herald bridge on http://${HOST}:${server.address().port}`);
  console.log(`  code: ${codeRoot()}`);
  console.log(`  data: ${dataRoot()}`);

  // Catch up if the bridge exited before finishing a refresh.
  void withCvEdits(refreshCurrentSavedCvs).catch((err) => {
    console.warn("[bridge] Saved CV refresh skipped:", err?.message || err);
  });

  // The bridge owns the schedule poller, including when launchd runs it
  // independently of the desktop window.
  // Started only after a successful listen so a duplicate bridge process
  // (EADDRINUSE) never double-runs schedules.
  startSchedulePoller({
    shouldRun: () => !transferringBackup,
    onResult: (r) =>
      console.log(
        `[schedules] ran ${r.ran}, skipped ${r.results.filter((x) => x.missed).length} missed`,
      ),
    onError: (e) => console.error("[schedules] due pass failed:", e?.message || e),
  });
});
