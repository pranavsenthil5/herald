import { randomUUID } from "node:crypto";
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { companiesDb } from "./companies.mjs";
import { getDb } from "./db.mjs";
import { dataRoot, pipelinePath, portalsPath, scanHistoryPath } from "./paths.mjs";

const APPLICATION_ID = 0x4845524c; // HERL
const FORMAT_VERSION = 1;
const MAX_BACKUP_BYTES = 1024 ** 3;
const RESTORE_MARKER = "last_backup_restore";
const FIXED_FILES = [
  "cv.md", "config/profile.yml", "modes/_profile.md", "modes/_custom.md",
  "data/cv-master.json", "data/skill-inventory.json", "data/scan-runs.tsv", "data/portal-health.tsv",
  "data/dead-boards.tsv", "data/empty-boards.tsv",
];
const DIRECTORIES = ["data/cvs", "data/resume", "reports", "covers", "jds", "imports", "output", "batch"];
const SETTINGS_WITH_KEYS = new Set(["ai", "freehire"]);

export class BackupError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function fileLocations() {
  const root = dataRoot();
  return new Map([
    ...[...FIXED_FILES, ...DIRECTORIES].map((name) => [name, join(root, name)]),
    ["portals.yml", resolve(portalsPath())],
    ["data/pipeline.md", resolve(pipelinePath())],
    ["data/scan-history.tsv", resolve(scanHistoryPath())],
  ]);
}

function fileInfo(path) {
  try {
    return lstatSync(path);
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

function safeName(name) {
  return typeof name === "string" && name.split("/").every(
    (part) => part && !part.startsWith(".") && !/[\\:\u0000-\u001f]/.test(part),
  );
}

function validAsset(name, locations) {
  return safeName(name) && (
    (locations.has(name) && !DIRECTORIES.includes(name)) ||
    DIRECTORIES.some((dir) => name.startsWith(dir + "/"))
  );
}

function* filesUnder(path, name) {
  const info = fileInfo(path);
  if (!info || info.isSymbolicLink() || !safeName(name)) return;
  if (info.isDirectory()) {
    for (const child of readdirSync(path)) yield* filesUnder(join(path, child), name + "/" + child);
  } else if (info.isFile()) {
    yield [path, name];
  }
}

const ident = (name) => '"' + name.replaceAll('"', '""') + '"';
const regularTables = (db) => new Set(db.prepare("PRAGMA main.table_list").all()
  .filter(({ schema, type }) => schema === "main" && type === "table").map(({ name }) => name));
const appTables = (db) => [...regularTables(db)].filter((name) => !name.startsWith("sqlite_"));
const columns = (db, name) => db.prepare("PRAGMA main.table_info(" + ident(name) + ")").all().map((col) => col.name);
const schemaVersion = (db) => Number(db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()?.value);

function portableSetting(row, localKeys) {
  if (!SETTINGS_WITH_KEYS.has(row.key)) return row;
  let settings;
  try { settings = JSON.parse(row.value_json); } catch { settings = {}; }
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) settings = {};
  delete settings.apiKey;
  const existing = localKeys?.get(row.key);
  if (existing?.apiKey && (row.key !== "ai" || existing.baseUrl === settings.baseUrl)) {
    settings.apiKey = existing.apiKey;
  }
  return { ...row, value_json: JSON.stringify(settings) };
}

function savedKeys(db) {
  const settings = new Map();
  for (const row of db.prepare("SELECT key, value_json FROM settings WHERE key IN ('ai','freehire')").all()) {
    try { settings.set(row.key, JSON.parse(row.value_json)); } catch { /* invalid settings */ }
  }
  return settings;
}

function copyRows(source, dest, from, to, cols, map = (row) => row) {
  const fields = cols.map(ident).join(", ");
  const select = source.prepare("SELECT " + fields + " FROM " + ident(from));
  select.setReadBigInts(true);
  const insert = dest.prepare("INSERT INTO " + ident(to) + " (" + fields + ") VALUES (" + cols.map(() => "?").join(", ") + ")");
  for (const sourceRow of select.iterate()) {
    const row = map(sourceRow);
    insert.run(...cols.map((col) => row[col]));
  }
}

function portableUi(value) {
  return Object.fromEntries(Object.entries(value ?? {}).filter(([key, val]) =>
    /^px\.[a-z][a-z0-9]{0,63}$/i.test(key) && typeof val === "string" && val.length <= 4096,
  ).slice(0, 32));
}

export function createBackup(ui = {}, { recovery = false } = {}) {
  const dir = join(dataRoot(), "exports");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const name = `herald-${recovery ? "before-restore" : "backup"}-${stamp}-${randomUUID().slice(0, 8)}.heraldbackup`;
  const path = join(dir, name);
  const temp = path + ".partial";
  const live = companiesDb();
  let backup;
  try {
    writeFileSync(temp, "", { flag: "wx", mode: 0o600 });
    backup = new DatabaseSync(temp);
    backup.exec(`
      PRAGMA application_id = ${APPLICATION_ID};
      PRAGMA user_version = ${FORMAT_VERSION};
      BEGIN;
      CREATE TABLE backup_info (ui TEXT NOT NULL);
      CREATE TABLE backup_files (name TEXT PRIMARY KEY, content BLOB NOT NULL);
      CREATE TABLE backup_sequence (name TEXT, seq INTEGER);
    `);
    backup.prepare("INSERT INTO backup_info VALUES (?)").run(JSON.stringify(portableUi(ui)));
    live.exec("BEGIN");
    try {
      for (const table of appTables(live)) {
        const cols = columns(live, table);
        backup.exec("CREATE TABLE " + ident(table) + " (" + cols.map(ident).join(", ") + ")");
        copyRows(live, backup, table, table, cols, table === "settings" ? portableSetting : undefined);
      }
      copyRows(live, backup, "sqlite_sequence", "backup_sequence", ["name", "seq"]);
    } finally {
      live.exec("ROLLBACK");
    }
    const putFile = backup.prepare("INSERT INTO backup_files VALUES (?, ?)");
    let fileBytes = 0;
    for (const [name, path] of fileLocations()) {
      for (const [diskPath, entry] of filesUnder(path, name)) {
        fileBytes += statSync(diskPath).size;
        if (fileBytes > MAX_BACKUP_BYTES) throw new BackupError("This backup exceeds 1 GB.", 413);
        putFile.run(entry, readFileSync(diskPath));
      }
    }
    backup.exec("COMMIT");
    backup.close();
    backup = null;
    const bytes = statSync(temp).size;
    if (bytes > MAX_BACKUP_BYTES) throw new BackupError("This backup exceeds 1 GB.", 413);
    renameSync(temp, path);
    return { path, bytes };
  } finally {
    backup?.close();
    rmSync(temp, { force: true });
  }
}

export async function receiveBackup(req, restore) {
  if (Number(req.headers["content-length"]) > MAX_BACKUP_BYTES) {
    req.resume();
    throw new BackupError("This backup exceeds 1 GB.", 413);
  }
  const dir = await mkdtemp(join(tmpdir(), "herald-import-"));
  const path = join(dir, "upload");
  try {
    const file = await open(path, "wx", 0o600);
    try {
      let bytes = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > MAX_BACKUP_BYTES) {
          req.resume();
          throw new BackupError("This backup exceeds 1 GB.", 413);
        }
        await file.writeFile(chunk);
      }
    } finally {
      await file.close();
    }
    return await restore(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function validateBackup(source, live) {
  source.exec("PRAGMA trusted_schema = OFF");
  const appId = source.prepare("PRAGMA application_id").get().application_id;
  if (appId !== APPLICATION_ID) throw new BackupError("Choose a .heraldbackup file created by Herald.");
  if (source.prepare("PRAGMA user_version").get().user_version !== FORMAT_VERSION) {
    throw new BackupError("This backup format requires a compatible version of Herald.");
  }
  const result = source.prepare("PRAGMA quick_check(1)").get();
  if (result?.quick_check !== "ok") throw new BackupError("The backup file is damaged.");
  const tables = regularTables(source);
  for (const table of ["backup_info", "backup_files", "backup_sequence", ...appTables(live)]) {
    if (!tables.has(table)) throw new BackupError("The backup is missing Herald data.");
  }
  if (schemaVersion(source) !== schemaVersion(live)) {
    throw new BackupError("Update Herald on both computers and create a new backup.");
  }
}

function validateCvPaths(staged) {
  for (const [name, readRecords] of [
    ["data/cvs/index.json", (doc) => doc.cvs],
    ["data/resume/resume.json", (doc) => [doc]],
  ]) {
    const path = join(staged, name);
    if (!existsSync(path)) continue;
    const records = readRecords(JSON.parse(readFileSync(path, "utf8")));
    if (!Array.isArray(records) || records.some((cv) =>
      !safeName(cv?.file) || cv.file.includes("/"),
    )) {
      throw new BackupError("The backup contains invalid CV file references.");
    }
  }
}

const restoreDir = () => join(dataRoot(), ".herald-restore");
const restoreId = (db) => db.prepare("SELECT value FROM meta WHERE key = ?").get(RESTORE_MARKER)?.value;

// Original files remain beside the staged replacement until the DB commits.
// The marker in that transaction lets startup recover after an interruption.
export function recoverInterruptedRestore() {
  const dir = restoreDir();
  const journal = join(dir, "journal.json");
  if (existsSync(journal)) {
    const { id, paths } = JSON.parse(readFileSync(journal, "utf8"));
    if (restoreId(getDb()) !== id) {
      for (const [name, target] of fileLocations()) {
        if (!Object.hasOwn(paths, name)) continue;
        const previous = join(dir, "previous", name);
        if (fileInfo(previous)) {
          rmSync(target, { recursive: true, force: true });
          renameSync(previous, target);
        } else if (!paths[name] && !fileInfo(join(dir, "incoming", name))) {
          rmSync(target, { recursive: true, force: true });
        }
      }
    }
    rmSync(journal);
  }
  rmSync(dir, { recursive: true, force: true });
}

export function restoreBackup(path, currentUi = {}) {
  const live = companiesDb();
  const locations = fileLocations();
  const dir = restoreDir();
  const incoming = join(dir, "incoming");
  let source;
  let changesStarted = false;
  try {
    try {
      source = new DatabaseSync(path, { readOnly: true });
      validateBackup(source, live);
    } catch (err) {
      if (err instanceof BackupError) throw err;
      throw new BackupError("The file is not a valid Herald backup.");
    }
    mkdirSync(dir, { mode: 0o700 });
    changesStarted = true;
    const ui = portableUi(JSON.parse(source.prepare("SELECT ui FROM backup_info").get().ui));
    const seen = new Set();
    for (const { name, content } of source.prepare("SELECT name, content FROM backup_files").iterate()) {
      const folded = typeof name === "string" ? name.normalize("NFC").toLowerCase() : null;
      if (!validAsset(name, locations) || seen.has(folded) || !(content instanceof Uint8Array)) {
        throw new BackupError("The backup contains an invalid file entry.");
      }
      seen.add(folded);
      const dest = join(incoming, name);
      mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
      writeFileSync(dest, content, { flag: "wx", mode: 0o600 });
    }
    validateCvPaths(incoming);
    const recovery = createBackup(currentUi, { recovery: true });
    const localKeys = savedKeys(live);
    const tables = appTables(live);
    const id = randomUUID();
    live.exec("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys = ON;");
    try {
      for (const table of tables) live.exec("DELETE FROM " + ident(table));
      for (const table of tables) {
        copyRows(source, live, table, table, columns(live, table),
          table === "settings" ? (row) => portableSetting(row, localKeys) : undefined);
      }
      live.exec("DELETE FROM sqlite_sequence");
      copyRows(source, live, "backup_sequence", "sqlite_sequence", ["name", "seq"]);
      if (live.prepare("PRAGMA foreign_key_check").get()) {
        throw new BackupError("The backup contains inconsistent Herald records.");
      }
      live.exec("INSERT OR REPLACE INTO meta VALUES ('onboarding_completed', '1'); DELETE FROM meta WHERE key = 'onboarding_step';");
      live.prepare("INSERT OR REPLACE INTO meta VALUES (?, ?)").run(RESTORE_MARKER, id);

      const paths = Object.fromEntries([...locations].map(([name, dest]) => [name, Boolean(fileInfo(dest))]));
      const journal = join(dir, "journal.json");
      writeFileSync(journal + ".tmp", JSON.stringify({ id, paths }), { mode: 0o600 });
      renameSync(journal + ".tmp", journal);
      for (const [name, dest] of locations) {
        const staged = join(incoming, name);
        if (paths[name]) {
          const previous = join(dir, "previous", name);
          mkdirSync(dirname(previous), { recursive: true });
          renameSync(dest, previous);
        }
        if (fileInfo(staged)) {
          mkdirSync(dirname(dest), { recursive: true });
          renameSync(staged, dest);
        }
      }
      live.exec("COMMIT");
    } catch (err) {
      live.exec("ROLLBACK");
      throw err;
    }
    return { ui, recoveryPath: recovery.path };
  } finally {
    source?.close();
    if (changesStarted) recoverInterruptedRestore();
  }
}
