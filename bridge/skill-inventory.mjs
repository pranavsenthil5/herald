/**
 * Self-reported skill inventory used for job-fit scoring.
 *
 * Separate from the Master CV: generated CVs still come from career facts.
 * Side projects and honest proficiency live here so evaluation can see work
 * the Master CV never listed.
 *
 * Stored at `<data>/data/skill-inventory.json`.
 */

import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dataRoot } from "./paths.mjs";

export const INVENTORY_VERSION = 1;

export const PROFICIENCY_LEVELS = [
  "exploring",
  "familiar",
  "comfortable",
  "strong",
  "expert",
];

export const CAN_IDS = [
  "side_projects",
  "production",
  "independent",
  "debug",
  "architecture",
];

export const LIMIT_IDS = ["docs", "pairing", "rusty", "read_more"];

const LIMITS = {
  skills: 80,
  name: 60,
  note: 240,
  catalogId: 40,
};

export const inventoryPath = () => join(dataRoot(), "data", "skill-inventory.json");
export const inventoryMarkdownPath = () => join(dataRoot(), "skill-inventory.md");

const str = (v, max) =>
  v == null ? "" : String(v).replace(/\s+/g, " ").trim().slice(0, max);

function newId(prefix) {
  return `${prefix}${randomBytes(4).toString("hex")}`;
}

function takeId(raw, prefix, seen) {
  let id = typeof raw === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(raw) ? raw : "";
  if (!id || seen.has(id)) {
    do id = newId(prefix);
    while (seen.has(id));
  }
  seen.add(id);
  return id;
}

function allowList(raw, allowed) {
  const set = new Set(allowed);
  const out = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const id = String(item || "").trim();
    if (set.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

function yearsValue(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  const stepped = Math.round(n * 2) / 2;
  return Math.min(15, stepped);
}

function skillYears(row) {
  const legacy = row?.years != null && row.years !== "" ? yearsValue(row.years) : null;
  const professionalYears =
    row?.professionalYears != null && row.professionalYears !== ""
      ? yearsValue(row.professionalYears)
      : (legacy ?? 0);
  let totalYears =
    row?.totalYears != null && row.totalYears !== ""
      ? yearsValue(row.totalYears)
      : (legacy ?? professionalYears);
  if (totalYears < professionalYears) totalYears = professionalYears;
  return {
    professionalYears,
    totalYears,
    years: totalYears,
  };
}

function proficiencyValue(raw) {
  const v = String(raw || "").trim().toLowerCase();
  return PROFICIENCY_LEVELS.includes(v) ? v : "";
}

export function emptyInventory() {
  return {
    version: INVENTORY_VERSION,
    updatedAt: "",
    skills: [],
  };
}

/**
 * Coerce anything into a valid inventory. Unknown keys are dropped.
 * @param {unknown} value
 */
export function normalizeInventory(value) {
  const out = emptyInventory();
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  const v = /** @type {Record<string, any>} */ (value);
  const seen = new Set();
  const names = new Set();

  out.updatedAt = str(v.updatedAt, 40);
  out.skills = (Array.isArray(v.skills) ? v.skills : [])
    .slice(0, LIMITS.skills)
    .map((row) => {
      const name = str(row?.name, LIMITS.name);
      return {
        id: takeId(row?.id, "s", seen),
        name,
        catalogId: str(row?.catalogId, LIMITS.catalogId).toLowerCase(),
        ...skillYears(row),
        proficiency: proficiencyValue(row?.proficiency),
        can: allowList(row?.can, CAN_IDS),
        limits: allowList(row?.limits, LIMIT_IDS),
        note: str(row?.note, LIMITS.note),
      };
    })
    .filter((row) => {
      if (!row.name) return false;
      const key = row.name.toLowerCase();
      if (names.has(key)) return false;
      names.add(key);
      return true;
    });
  return out;
}

export async function readInventory() {
  try {
    const raw = JSON.parse(await readFile(inventoryPath(), "utf8"));
    return { inventory: normalizeInventory(raw), exists: true };
  } catch {
    return { inventory: emptyInventory(), exists: false };
  }
}

export async function writeInventory(input) {
  const inventory = normalizeInventory(input);
  inventory.updatedAt = new Date().toISOString();
  const file = inventoryPath();
  await mkdir(join(dataRoot(), "data"), { recursive: true });
  const tmp = `${file}.${process.pid}.${newId("tmp")}`;
  await writeFile(tmp, JSON.stringify(inventory, null, 2));
  await rename(tmp, file);
  return inventory;
}

const PROFICIENCY_LABEL = {
  exploring: "Exploring",
  familiar: "Familiar",
  comfortable: "Comfortable",
  strong: "Strong",
  expert: "Expert",
};

const CAN_LABEL = {
  side_projects: "side projects or coursework",
  production: "used in production",
  independent: "ship independently",
  debug: "debug unfamiliar issues",
  architecture: "design or own architecture",
};

const LIMIT_LABEL = {
  docs: "need docs or examples",
  pairing: "need pairing",
  rusty: "rusty",
  read_more: "read more than write",
};

function yearsLabel(years) {
  if (years >= 15) return "15+ years";
  if (years === 1) return "1 year";
  return `${years} years`;
}

/**
 * Trusted markdown for evaluators. Never merged into cv.md.
 * @param {unknown} [inventory]
 */
export function inventoryToMarkdown(inventory) {
  const data = normalizeInventory(inventory ?? emptyInventory());
  const lines = [
    "# Skill inventory",
    "",
    "Self-reported by the candidate for job-fit scoring. This is not work history and does not claim authorship of a project.",
    "",
  ];
  if (!data.skills.length) {
    lines.push("None recorded.");
    lines.push("");
    return lines.join("\n");
  }
  for (const skill of data.skills) {
    lines.push(`## ${skill.name}`);
    lines.push("");
    lines.push(`- Professional years: ${yearsLabel(skill.professionalYears)}`);
    lines.push(`- Total years: ${yearsLabel(skill.totalYears)}`);
    lines.push(
      `- Proficiency: ${skill.proficiency ? PROFICIENCY_LABEL[skill.proficiency] : "not set"}`,
    );
    lines.push(
      `- Can: ${skill.can.length ? skill.can.map((id) => CAN_LABEL[id]).join("; ") : "none listed"}`,
    );
    lines.push(
      `- Limits: ${skill.limits.length ? skill.limits.map((id) => LIMIT_LABEL[id]).join("; ") : "none listed"}`,
    );
    if (skill.note) lines.push(`- Note: ${skill.note}`);
    lines.push("");
  }
  return lines.join("\n");
}

export async function writeInventoryMarkdown(inventory) {
  const { inventory: stored } =
    inventory == null ? await readInventory() : { inventory: normalizeInventory(inventory) };
  const md = inventoryToMarkdown(stored);
  await writeFile(inventoryMarkdownPath(), md, "utf8");
  return { path: inventoryMarkdownPath(), markdown: md };
}
