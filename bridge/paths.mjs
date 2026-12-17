import { existsSync, renameSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const bridgeDir = dirname(fileURLToPath(import.meta.url));
export const appRoot = resolve(bridgeDir, "..");
export const workspaceRoot = resolve(appRoot, "..");

/** First non-empty env value among the given keys. */
export function envFirst(...keys) {
  for (const key of keys) {
    const value = process.env[key];
    if (value != null && String(value).trim()) return String(value).trim();
  }
  return undefined;
}

/** Default OS user-data directory for Herald (fresh installs / packaged). */
export function defaultApplicationSupportRoot() {
  const home = homedir();
  if (process.platform === "darwin") {
    return join(home, "Library", "Application Support", "Herald");
  }
  if (process.platform === "win32") {
    return join(process.env.APPDATA || join(home, "AppData", "Roaming"), "Herald");
  }
  return join(process.env.XDG_DATA_HOME || join(home, ".local", "share"), "Herald");
}

function siblingHeraldDataRoot() {
  return join(workspaceRoot, "herald-data");
}

function legacySiblingDataRoot() {
  return join(workspaceRoot, "project-x-data");
}

function dataHasDb(root) {
  return (
    existsSync(join(root, "herald.sqlite")) ||
    existsSync(join(root, "project-x.sqlite"))
  );
}

/**
 * One-time: rename ../project-x-data → ../herald-data when safe.
 * Returns the herald-data path if it exists (after rename) or null.
 */
function migrateLegacySiblingDataRoot() {
  const next = siblingHeraldDataRoot();
  const legacy = legacySiblingDataRoot();
  if (existsSync(next)) return next;
  if (existsSync(legacy) && dataHasDb(legacy)) {
    try {
      renameSync(legacy, next);
      return next;
    } catch {
      // Fall through — still usable via legacy path below.
      return null;
    }
  }
  return existsSync(next) ? next : null;
}

/**
 * One-time: project-x.sqlite → herald.sqlite inside a data root.
 */
function migrateLegacyDbFile(root) {
  const heraldDb = join(root, "herald.sqlite");
  const legacyDb = join(root, "project-x.sqlite");
  if (existsSync(heraldDb) || !existsSync(legacyDb)) return;
  try {
    renameSync(legacyDb, heraldDb);
    for (const suffix of ["-wal", "-shm"]) {
      const from = `${legacyDb}${suffix}`;
      const to = `${heraldDb}${suffix}`;
      if (existsSync(from) && !existsSync(to)) renameSync(from, to);
    }
  } catch {
    /* keep using legacy filename via dbPath() */
  }
}

/** Herald patches / modes applied onto the pinned career-ops checkout. */
export function overlayRoot() {
  return resolve(appRoot, "vendor", "career-ops-overlay");
}

/**
 * Prefer vendored submodule, then sibling career-ops-ref (legacy workspace layout).
 * CAREER_OPS_CODE_ROOT always wins when set.
 */
export function codeRoot() {
  if (process.env.CAREER_OPS_CODE_ROOT) {
    return resolve(process.env.CAREER_OPS_CODE_ROOT);
  }
  const vendored = join(appRoot, "vendor", "career-ops");
  if (existsSync(join(vendored, "scan.mjs"))) {
    return resolve(vendored);
  }
  return resolve(join(workspaceRoot, "career-ops-ref"));
}

/**
 * Resolve a file that may live in the overlay and/or the career-ops checkout.
 * Overlay wins when present (keeps upstream tree clean until sync copies files).
 */
export function resolveCodeOrOverlay(...relParts) {
  const overlayPath = join(overlayRoot(), ...relParts);
  if (existsSync(overlayPath)) return overlayPath;
  return join(codeRoot(), ...relParts);
}

/**
 * User data root.
 * Priority: CAREER_OPS_ROOT → HERALD_DATA → PROJECT_X_DATA →
 * ../herald-data (migrating from ../project-x-data when possible) →
 * Application Support/Herald.
 */
export function dataRoot() {
  const fromEnv = envFirst("CAREER_OPS_ROOT", "HERALD_DATA", "PROJECT_X_DATA");
  if (fromEnv) return resolve(fromEnv);

  const migrated = migrateLegacySiblingDataRoot();
  if (migrated && dataHasDb(migrated)) {
    migrateLegacyDbFile(migrated);
    return resolve(migrated);
  }

  const heraldSibling = siblingHeraldDataRoot();
  if (dataHasDb(heraldSibling)) {
    migrateLegacyDbFile(heraldSibling);
    return resolve(heraldSibling);
  }

  const legacy = legacySiblingDataRoot();
  if (dataHasDb(legacy)) {
    migrateLegacyDbFile(legacy);
    return resolve(legacy);
  }

  return resolve(defaultApplicationSupportRoot());
}

/** True when two data-root paths resolve to the same folder. */
export function sameDataRoot(a, b) {
  if (a == null || b == null) return false;
  const left = String(a).trim();
  const right = String(b).trim();
  if (!left || !right) return false;
  return resolve(left) === resolve(right);
}

/**
 * SQLite path. Prefer HERALD_DB / PROJECT_X_DB.
 * Default file is herald.sqlite; falls back to project-x.sqlite if still present.
 */
export function dbPath() {
  const fromEnv = envFirst("HERALD_DB", "PROJECT_X_DB");
  if (fromEnv) return resolve(fromEnv);

  const root = dataRoot();
  migrateLegacyDbFile(root);
  const heraldDb = join(root, "herald.sqlite");
  const legacyDb = join(root, "project-x.sqlite");
  if (existsSync(heraldDb)) return heraldDb;
  if (existsSync(legacyDb)) return legacyDb;
  return heraldDb;
}

export function portalsPath() {
  return envFirst("CAREER_OPS_PORTALS") || join(dataRoot(), "portals.yml");
}

export function pipelinePath() {
  return (
    envFirst("CAREER_OPS_PIPELINE") ||
    join(dataRoot(), "data", "pipeline.md")
  );
}

export function scanRunsPath() {
  return join(dataRoot(), "data", "scan-runs.tsv");
}

export function scanHistoryPath() {
  return (
    envFirst("CAREER_OPS_SCAN_HISTORY") ||
    join(dataRoot(), "data", "scan-history.tsv")
  );
}

export function portalHealthPath() {
  return join(dataRoot(), "data", "portal-health.tsv");
}

export function bridgePort() {
  return Number(envFirst("HERALD_BRIDGE_PORT", "PROJECT_X_BRIDGE_PORT") || 1470);
}

export async function ensureDataLayout() {
  const root = dataRoot();
  await mkdir(join(root, "data"), { recursive: true });

  const { openDatabase, dbInfo, exportPortalsYaml, exportPipelineMarkdown } =
    await import("./db.mjs");
  await openDatabase();

  const portals = portalsPath();
  const pipeline = pipelinePath();
  if (!existsSync(portals)) {
    await exportPortalsYaml();
  }
  if (!existsSync(pipeline)) {
    await exportPipelineMarkdown();
  }

  for (const file of [scanRunsPath(), scanHistoryPath(), portalHealthPath()]) {
    if (!existsSync(file)) {
      await writeFile(file, "", "utf8");
    }
  }

  return {
    codeRoot: codeRoot(),
    overlayRoot: overlayRoot(),
    dataRoot: root,
    db: dbPath(),
    portals,
    pipeline,
    ...dbInfo(),
  };
}
