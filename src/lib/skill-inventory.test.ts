import { describe, expect, it } from "vitest";
import type { MasterCv, SkillInventory } from "@/api";
import { emptyInventory, hasSkill, masterSkillSuggestions } from "./skill-inventory";

const master = {
  version: 1,
  updatedAt: "",
  headline: "",
  summary: "",
  experience: [],
  education: [],
  certifications: [],
  awards: [],
  skills: [{ id: "s1", category: "Languages", items: ["TypeScript", "COBOL"] }],
  projects: [{ id: "p1", name: "Side app", url: "", tech: "k8s, Redis", bullets: [] }],
} satisfies MasterCv;

describe("masterSkillSuggestions", () => {
  it("suggests catalog matches and custom names from the master", () => {
    const suggestions = masterSkillSuggestions(master, emptyInventory());
    expect(suggestions.map((s) => s.name)).toEqual(["TypeScript", "COBOL", "Kubernetes", "Redis"]);
    expect(suggestions.find((s) => s.name === "Kubernetes")?.catalogId).toBe("kubernetes");
    expect(suggestions.find((s) => s.name === "COBOL")?.catalogId).toBe("");
  });

  it("skips skills already in the inventory", () => {
    const inventory: SkillInventory = {
      ...emptyInventory(),
      skills: [
        {
          id: "a",
          name: "TypeScript",
          catalogId: "typescript",
          professionalYears: 2,
          totalYears: 2,
          years: 2,
          proficiency: "strong",
          can: [],
          limits: [],
          note: "",
        },
      ],
    };
    expect(hasSkill(inventory, "typescript", "typescript")).toBe(true);
    expect(masterSkillSuggestions(master, inventory).map((s) => s.name)).toEqual([
      "COBOL",
      "Kubernetes",
      "Redis",
    ]);
  });
});
