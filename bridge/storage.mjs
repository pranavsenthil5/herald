/**
 * Storage usage, targeted clean-ups and resets for the Settings > Storage and
 * Settings > Data pages. Only files Herald itself creates are ever touched.
 */

import { existsSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { dataRoot, dbPath, ensureDataLayout, portalsPath } from "./paths.mjs";
import { getDb, resetDatabaseForTests } from "./db.mjs";

export class StorageError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Total bytes under a path (file or directory). Missing paths are 0. */
export async function pathSize(path) {
  try {
    const st = await stat(path);
    if (!st.isDirectory()) return st.size;
    let total = 0;
    for (const entry of await readdir(path)) total += await pathSize(join(path, entry));
    return total;
  } catch {
    return 0;
  }
}

const dataDir = () => join(dataRoot(), "data");
const applyBrowserDir = () => join(dataRoot(), "apply-browser-profile");

function count(db, table) {
  try {
    return db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  } catch {
    return 0;
  }
}

/** Approximate bytes held by a table, from its payload columns. */
function tableBytes(db, sql) {
  try {
    return Number(db.prepare(sql).get().n) || 0;
  } catch {
    return 0;
  }
}

export async function getStorageUsage() {
  await ensureDataLayout();
  const db = getDb();
  const db0 = dbPath();
  const database = (await pathSize(db0)) + (await pathSize(`${db0}-wal`)) + (await pathSize(`${db0}-shm`));
  const jobDetails = tableBytes(
    db,
    "SELECT COALESCE(SUM(LENGTH(COALESCE(jd_text,'')) + LENGTH(COALESCE(sections_json,''))),0) AS n FROM job_details",
  );
  const scanHistory = tableBytes(
    db,
    `SELECT COALESCE((SELECT SUM(LENGTH(payload_json)) FROM scan_history),0)
          + COALESCE((SELECT SUM(LENGTH(payload_json)) FROM scan_runs),0) AS n`,
  );
  const activity = tableBytes(
    db,
    "SELECT COALESCE(SUM(LENGTH(message) + LENGTH(COALESCE(details_json,''))),0) AS n FROM activity_log",
  );
  const assistant = tableBytes(
    db,
    `SELECT COALESCE((SELECT SUM(LENGTH(key) + LENGTH(value)) FROM ai_memory),0)
          + COALESCE((SELECT SUM(LENGTH(content_json)) FROM ai_messages),0) AS n`,
  );
  const cvs = (await pathSize(join(dataDir(), "cvs"))) + (await pathSize(join(dataDir(), "resume")));
  const applyBrowser = await pathSize(applyBrowserDir());
  const total = await pathSize(dataRoot());

  /** Bytes in the database that belong to named, clearable groups. */
  const dbOther = Math.max(0, database - jobDetails - scanHistory - activity - assistant);
  const files = Math.max(0, total - database - cvs - applyBrowser);

  const items = [
    { id: "database", label: "Jobs, profile and settings", bytes: dbOther, clearable: false, description: "Your inbox, companies, preferences and profile." },
    { id: "cvs", label: "CVs", bytes: cvs, clearable: false, description: "Uploaded and generated CV files." },
    { id: "jobDetails", label: "Cached job descriptions", bytes: jobDetails, clearable: true, description: "Fetched again when you open a job." },
    { id: "scanHistory", label: "Scan history", bytes: scanHistory, clearable: true, description: "Past runs. Clearing may let old jobs be found again." },
    { id: "activity", label: "Activity log", bytes: activity, clearable: true, description: "The record of verifications and status changes." },
    { id: "assistant", label: "Assistant memory and chat", bytes: assistant, clearable: true, description: "What the AI assistant remembers about you, and the chat history." },
    { id: "applyBrowser", label: "Apply browser data", bytes: applyBrowser, clearable: true, description: "Saved logins and cookies of the apply browser." },
    { id: "files", label: "Exports and scanner files", bytes: files, clearable: false, description: "portals.yml, pipeline.md and scan tables." },
  ];

  return {
    dataRoot: dataRoot(),
    totalBytes: total,
    items,
    counts: {
      jobs: count(db, "inbox_jobs"),
      companies: count(db, "companies"),
      portals: count(db, "portals"),
      scans: count(db, "scan_runs"),
      activity: count(db, "activity_log"),
      evaluations: count(db, "evaluations"),
    },
  };
}

export const CLEAR_TARGETS = ["jobDetails", "scanHistory", "activity", "assistant", "applyBrowser"];

export async function clearStorage(target) {
  if (!CLEAR_TARGETS.includes(target)) throw new StorageError(`Can't clear "${target}".`);
  const db = getDb();
  switch (target) {
    case "jobDetails":
      db.exec("DELETE FROM job_details");
      break;
    case "scanHistory":
      db.exec("DELETE FROM scan_runs; DELETE FROM scan_history;");
      break;
    case "activity":
      db.exec("DELETE FROM activity_log");
      break;
    case "assistant":
      db.exec("DELETE FROM ai_memory; DELETE FROM ai_messages;");
      break;
    case "applyBrowser":
      await rm(applyBrowserDir(), { recursive: true, force: true });
      break;
  }
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
  } catch {
    /* best effort */
  }
  return getStorageUsage();
}

const PREFERENCE_KEYS = [
  "title_filter",
  "location_filter",
  "salary_filter",
  "content_filter",
  "visa_filter",
  "max_posting_age_days",
  "preferred_languages",
  "employment_type_filter",
  "workplace_filter",
  "staffing_agency_filter",
  "country_eligibility_filter",
  "experience_filter",
  "title_filter_full",
];

export const RESET_SCOPES = ["preferences", "jobs", "profile", "everything"];

/**
 * @param {"preferences" | "jobs" | "profile" | "everything"} scope
 */
export async function resetData(scope) {
  if (!RESET_SCOPES.includes(scope)) throw new StorageError(`Unknown reset scope "${scope}".`);
  await ensureDataLayout();

  if (scope === "preferences") {
    const db = getDb();
    const stmt = db.prepare("DELETE FROM settings WHERE key = ?");
    for (const key of PREFERENCE_KEYS) stmt.run(key);
    return { scope };
  }

  if (scope === "jobs") {
    const db = getDb();
    db.exec(`
      DELETE FROM job_details;
      DELETE FROM evaluations;
      DELETE FROM job_status_events;
      DELETE FROM activity_log;
      DELETE FROM inbox_jobs;
    `);
    return { scope };
  }

  if (scope === "profile") {
    const db = getDb();
    db.prepare("DELETE FROM settings WHERE key = ?").run("user_profile");
    db.prepare("DELETE FROM meta WHERE key IN ('onboarding_completed','onboarding_step')").run();
    await rm(join(dataDir(), "cvs"), { recursive: true, force: true });
    await rm(join(dataDir(), "resume"), { recursive: true, force: true });
    // The master CV is part of who you are, so it goes with the profile.
    await rm(join(dataDir(), "cv-master.json"), { force: true });
    await rm(join(dataDir(), "skill-inventory.json"), { force: true });
    // Assistant memory and chat belong to the profile.
    db.exec("DELETE FROM ai_memory; DELETE FROM ai_messages;");
    return { scope };
  }

  // everything: close the DB and remove only the files this app owns.
  resetDatabaseForTests();
  const db0 = dbPath();
  for (const file of [db0, `${db0}-wal`, `${db0}-shm`, portalsPath()]) {
    await rm(file, { force: true });
  }
  await rm(dataDir(), { recursive: true, force: true });
  await rm(applyBrowserDir(), { recursive: true, force: true });
  if (existsSync(dataDir())) throw new StorageError("Couldn't remove all data.", 500);
  await ensureDataLayout();
  return { scope };
}
