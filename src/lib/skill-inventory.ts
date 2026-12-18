import {
  SKILL_CAN,
  SKILL_LIMITS,
  SKILL_PROFICIENCY,
  type InventorySkill,
  type MasterCv,
  type SkillCan,
  type SkillInventory,
  type SkillLimit,
  type SkillProficiency,
} from "@/api";
import { matchTechName, type TechEntry } from "../../shared/tech-catalog.mjs";

export const PROFICIENCY_OPTIONS: { value: SkillProficiency; label: string }[] = [
  { value: "exploring", label: "Exploring" },
  { value: "familiar", label: "Familiar" },
  { value: "comfortable", label: "Comfortable" },
  { value: "strong", label: "Strong" },
  { value: "expert", label: "Expert" },
];

export const CAN_OPTIONS: { value: SkillCan; label: string }[] = [
  { value: "side_projects", label: "Side projects or coursework" },
  { value: "production", label: "Used in production" },
  { value: "independent", label: "Ship independently" },
  { value: "debug", label: "Debug unfamiliar issues" },
  { value: "architecture", label: "Design or own architecture" },
];

export const LIMIT_OPTIONS: { value: SkillLimit; label: string }[] = [
  { value: "docs", label: "Need docs or examples" },
  { value: "pairing", label: "Need pairing" },
  { value: "rusty", label: "Rusty" },
  { value: "read_more", label: "Read more than write" },
];

export function emptyInventory(): SkillInventory {
  return { version: 1, updatedAt: "", skills: [] };
}

export function newSkillId() {
  return `s${Math.random().toString(16).slice(2, 10)}`;
}

export function yearsLabel(years: number) {
  if (years >= 15) return "15+";
  return String(years);
}

export function withSkillYears(skill: InventorySkill): InventorySkill {
  const legacy = Number.isFinite(skill.years) ? skill.years : 0;
  const professionalYears = Number.isFinite(skill.professionalYears)
    ? skill.professionalYears
    : legacy;
  const totalYears = Math.max(
    Number.isFinite(skill.totalYears) ? skill.totalYears : legacy,
    professionalYears,
  );
  return { ...skill, professionalYears, totalYears, years: totalYears };
}

export function blankSkill(name: string, catalogId = ""): InventorySkill {
  return {
    id: newSkillId(),
    name,
    catalogId,
    professionalYears: 0,
    totalYears: 0,
    years: 0,
    proficiency: "",
    can: [],
    limits: [],
    note: "",
  };
}

export function skillFromCatalog(entry: TechEntry): InventorySkill {
  return blankSkill(entry.name, entry.id);
}

function takenNames(inventory: SkillInventory) {
  return new Set(inventory.skills.map((s) => s.name.toLowerCase()));
}

export function hasSkill(inventory: SkillInventory, name: string, catalogId = "") {
  if (catalogId && inventory.skills.some((s) => s.catalogId === catalogId)) return true;
  return takenNames(inventory).has(name.trim().toLowerCase());
}

/** Master CV skill names and project tech tokens not yet in the inventory. */
export function masterSkillSuggestions(master: MasterCv | null, inventory: SkillInventory) {
  if (!master) return [];
  const seen = takenNames(inventory);
  const catalogTaken = new Set(inventory.skills.map((s) => s.catalogId).filter(Boolean));
  const out: { name: string; catalogId: string }[] = [];

  const consider = (raw: string) => {
    const name = raw.trim();
    if (!name) return;
    const match = matchTechName(name);
    const catalogId = match?.id ?? "";
    const label = match?.name ?? name;
    if (seen.has(label.toLowerCase()) || seen.has(name.toLowerCase())) return;
    if (catalogId && catalogTaken.has(catalogId)) return;
    seen.add(label.toLowerCase());
    if (catalogId) catalogTaken.add(catalogId);
    out.push({ name: label, catalogId });
  };

  for (const group of master.skills) {
    for (const item of group.items) consider(item);
  }
  for (const project of master.projects) {
    for (const token of project.tech.split(/[,/|;]/)) consider(token);
  }
  return out.slice(0, 24);
}

export function isProficiency(value: string): value is SkillProficiency {
  return (SKILL_PROFICIENCY as readonly string[]).includes(value);
}

export function toggleId<T extends string>(list: T[], id: T, allowed: readonly T[]) {
  if (!allowed.includes(id)) return list;
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export { SKILL_CAN, SKILL_LIMITS };
