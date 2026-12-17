import { readFile, access } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import {
  portalsPath,
  codeRoot,
  workspaceRoot,
  dataRoot,
  ensureDataLayout,
} from "./paths.mjs";
import {
  getDb,
  loadPortalsDocFromDb,
  replacePortalsDoc,
  exportPortalsYaml,
  backupPortalsYaml,
} from "./db.mjs";

const FILTER_KEYS = [
  "title_filter",
  "location_filter",
  "salary_filter",
  "content_filter",
  "visa_filter",
  "max_posting_age_days",
];

const SEED_LIST_KEYS = [
  "tracked_companies",
  "job_boards",
  "search_queries",
  "interamt_searches",
  "seek_searches",
  "topdev_searches",
  "dayforce_boards",
];

const SEED_META_KEYS = [
  "scan_history",
  "preferred_languages",
  "employment_type_filter",
  "workplace_filter",
  "staffing_agency_filter",
  "country_eligibility_filter",
  "experience_filter",
  "title_filter_full",
];

function countEnabled(list = []) {
  const total = list.length;
  const enabled = list.filter((e) => e && e.enabled !== false).length;
  return { total, enabled, disabled: total - enabled };
}

async function ensureDb() {
  await ensureDataLayout();
  return getDb();
}

export async function loadPortalsDoc() {
  await ensureDb();
  return loadPortalsDocFromDb();
}

export async function savePortalsDoc(doc) {
  const db = await ensureDb();
  replacePortalsDoc(db, doc);
  await exportPortalsYaml(db);
}

function validateHttpUrl(value, fieldName) {
  const url = String(value || "").trim();
  if (!url) return "";
  try {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol)) {
      throw new Error(`${fieldName} must be http(s)`);
    }
    return url;
  } catch {
    throw new Error(`${fieldName} must be a valid http(s) URL`);
  }
}

/**
 * Normalize a portal entry while preserving unknown career-ops fields.
 * Tracked companies require careers_url; job boards may omit it when provider is set.
 */
export function normalizeEntry(input, kind, { mergeFrom } = {}) {
  if (!input || typeof input !== "object") throw new Error("Invalid portal entry");

  const base =
    mergeFrom && typeof mergeFrom === "object" && !Array.isArray(mergeFrom)
      ? { ...mergeFrom }
      : {};

  const name = String(input.name ?? base.name ?? "").trim();
  if (!name) throw new Error("name is required");

  const careersRaw = input.careers_url ?? input.url ?? base.careers_url ?? "";
  const careers_url = careersRaw ? validateHttpUrl(careersRaw, "careers_url") : "";

  const provider = String(input.provider ?? base.provider ?? "").trim();
  const hasBoardIdentity =
    Boolean(provider) ||
    Boolean(input.channel ?? base.channel) ||
    Boolean(input.api ?? base.api);

  if (kind === "tracked_companies" && !careers_url) {
    throw new Error("careers_url is required for tracked companies");
  }
  if (kind === "job_boards" && !careers_url && !hasBoardIdentity) {
    throw new Error("job boards need careers_url or provider");
  }

  const entry = { ...base, name, enabled: input.enabled !== false };
  if (careers_url) entry.careers_url = careers_url;
  else delete entry.careers_url;

  const passthrough = [
    "provider",
    "api",
    "max_pages",
    "notes",
    "channel",
    "since_days",
    "keywords",
    "parser",
    "scan_method",
    "scan_query",
    "title_filter",
    "skip_tiers",
    "filter_on",
    "aggregator",
  ];
  for (const key of passthrough) {
    if (key in input) {
      const val = input[key];
      if (val == null || val === "") delete entry[key];
      else entry[key] = val;
    }
  }

  if (entry.provider) entry.provider = String(entry.provider).trim();
  if (entry.api) entry.api = validateHttpUrl(entry.api, "api");
  if (entry.max_pages != null && entry.max_pages !== "") {
    entry.max_pages = Number(entry.max_pages);
  }

  for (const [key, val] of Object.entries(input)) {
    if (key === "url" || key === "name" || key === "enabled" || key === "careers_url") continue;
    if (passthrough.includes(key)) continue;
    if (val === undefined) continue;
    entry[key] = val;
  }

  return entry;
}

export async function listPortals() {
  const doc = await loadPortalsDoc();
  return {
    tracked_companies: doc.tracked_companies,
    job_boards: doc.job_boards,
    search_queries: doc.search_queries || [],
    title_filter: doc.title_filter || null,
    location_filter: doc.location_filter || null,
    salary_filter: doc.salary_filter || null,
    max_posting_age_days:
      doc.max_posting_age_days != null ? doc.max_posting_age_days : null,
    counts: {
      tracked_companies: countEnabled(doc.tracked_companies),
      job_boards: countEnabled(doc.job_boards),
    },
  };
}

export async function upsertPortal({ kind = "tracked_companies", entry, index }) {
  if (kind !== "tracked_companies" && kind !== "job_boards") {
    throw new Error("kind must be tracked_companies or job_boards");
  }
  const doc = await loadPortalsDoc();
  const list = doc[kind];

  let mergeFrom = null;
  let targetIndex = -1;
  if (typeof index === "number" && index >= 0 && index < list.length) {
    mergeFrom = list[index];
    targetIndex = index;
  } else {
    const name = String(entry?.name || "").trim().toLowerCase();
    targetIndex = list.findIndex(
      (e) => String(e?.name || "").toLowerCase() === name,
    );
    if (targetIndex >= 0) mergeFrom = list[targetIndex];
  }

  const normalized = normalizeEntry(entry, kind, { mergeFrom });
  if (targetIndex >= 0) list[targetIndex] = normalized;
  else list.push(normalized);

  await savePortalsDoc(doc);
  return listPortals();
}

export async function setPortalEnabled({ kind = "tracked_companies", index, enabled }) {
  const doc = await loadPortalsDoc();
  const list = doc[kind];
  if (!list?.[index]) throw new Error("Portal not found");
  list[index].enabled = Boolean(enabled);
  await savePortalsDoc(doc);
  return listPortals();
}

export async function bulkSetEnabled({
  kind = "tracked_companies",
  enabled,
  query = "",
  indexes = null,
}) {
  if (kind !== "tracked_companies" && kind !== "job_boards") {
    throw new Error("kind must be tracked_companies or job_boards");
  }
  const doc = await loadPortalsDoc();
  const list = doc[kind];
  const q = String(query || "").trim().toLowerCase();
  let changed = 0;

  const indexSet =
    Array.isArray(indexes) && indexes.length
      ? new Set(indexes.map((n) => Number(n)).filter((n) => Number.isInteger(n)))
      : null;

  for (let i = 0; i < list.length; i++) {
    if (indexSet && !indexSet.has(i)) continue;
    const row = list[i];
    if (!row) continue;
    if (q) {
      const hay = [
        row.name,
        row.careers_url,
        row.provider,
        row.api,
        row.channel,
        row.notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const next = Boolean(enabled);
    if (row.enabled !== next) {
      row.enabled = next;
      changed += 1;
    }
  }

  await savePortalsDoc(doc);
  const result = await listPortals();
  return { ...result, bulk_changed: changed };
}

export async function deletePortal({ kind = "tracked_companies", index }) {
  const doc = await loadPortalsDoc();
  const list = doc[kind];
  if (!list?.[index]) throw new Error("Portal not found");
  list.splice(index, 1);
  await savePortalsDoc(doc);
  return listPortals();
}

export async function updateFilters(filters = {}) {
  const doc = await loadPortalsDoc();
  for (const key of FILTER_KEYS) {
    if (key in filters) doc[key] = filters[key];
  }
  await savePortalsDoc(doc);
  return listPortals();
}

function defaultSeedPath() {
  return join(codeRoot(), "templates", "portals.example.yml");
}

function defaultFiltersPath() {
  return join(workspaceRoot, "career-ops-data", "portals.yml");
}

async function fileExists(path) {
  try {
    await access(path, fsConstants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function loadYamlFile(path) {
  const text = await readFile(path, "utf8");
  const doc = load(text) || {};
  if (typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error(`${path} must be a YAML mapping`);
  }
  return doc;
}

/**
 * Import stock seed portals and overlay personal filters into SQLite.
 * @param {{
 *   seedPath?: string,
 *   filtersPath?: string,
 *   backup?: boolean,
 * }} [opts]
 */
export async function importPortalsCatalog(opts = {}) {
  const seedPath = opts.seedPath || defaultSeedPath();
  const filtersPath = opts.filtersPath || defaultFiltersPath();

  if (!(await fileExists(seedPath))) {
    throw new Error(`Seed portals file not found: ${seedPath}`);
  }

  const seed = await loadYamlFile(seedPath);
  const current = await loadPortalsDoc();
  const next = {};

  for (const key of SEED_LIST_KEYS) {
    if (Array.isArray(seed[key])) next[key] = seed[key];
  }
  for (const key of SEED_META_KEYS) {
    if (key in seed) next[key] = seed[key];
  }

  if (!Array.isArray(next.tracked_companies)) next.tracked_companies = [];
  if (!Array.isArray(next.job_boards)) next.job_boards = [];

  let filtersSource = null;
  if (await fileExists(filtersPath)) {
    filtersSource = await loadYamlFile(filtersPath);
    for (const key of FILTER_KEYS) {
      if (key in filtersSource) next[key] = filtersSource[key];
    }
  } else if (seed.title_filter) {
    next.title_filter = seed.title_filter;
  }

  // Importing sources during setup must keep the preferences just entered.
  // An explicit --filters file remains an intentional preference replacement.
  if (!opts.filtersPath) {
    for (const key of FILTER_KEYS) {
      if (key in current) next[key] = current[key];
    }
  }

  let backup = null;
  if (opts.backup !== false && (await fileExists(portalsPath()))) {
    backup = await backupPortalsYaml();
  }

  await savePortalsDoc(next);
  const listed = await listPortals();
  return {
    ...listed,
    import: {
      seedPath,
      filtersPath: filtersSource ? filtersPath : null,
      backup,
      dataRoot: dataRoot(),
    },
  };
}
