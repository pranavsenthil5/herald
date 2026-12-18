import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SkillInventory } from "@/api";
import { emptyInventory } from "@/lib/skill-inventory";
import { SkillInventoryEditor } from "./SkillInventory";

describe("SkillInventoryEditor", () => {
  it("adds a catalog skill from search and records years and proficiency", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <SkillInventoryEditor inventory={emptyInventory()} master={null} onChange={onChange} />,
    );

    await user.type(screen.getByRole("combobox", { name: "Search technologies" }), "ts");
    await user.click(screen.getByRole("option", { name: /TypeScript/i }));
    expect(onChange).toHaveBeenCalled();
    const added = onChange.mock.calls[0][0] as SkillInventory;
    expect(added.skills[0]?.name).toBe("TypeScript");
    expect(added.skills[0]?.catalogId).toBe("typescript");
    expect(added.skills[0]?.professionalYears).toBe(0);
    expect(added.skills[0]?.totalYears).toBe(0);
    expect(added.skills[0]?.proficiency).toBe("");

    rerender(<SkillInventoryEditor inventory={added} master={null} onChange={onChange} />);
    expect(screen.getByRole("columnheader", { name: "Technology" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Note" })).not.toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: /TypeScript/ })).toBeInTheDocument();
    expect(screen.getByLabelText("TypeScript professional years")).toHaveValue("0");
    expect(screen.getByLabelText("TypeScript total years")).toHaveValue("0");

    await user.click(screen.getByRole("checkbox", { name: "TypeScript: Strong" }));
    const withProficiency = onChange.mock.calls.at(-1)?.[0] as SkillInventory;
    rerender(<SkillInventoryEditor inventory={withProficiency} master={null} onChange={onChange} />);
    await user.click(screen.getByRole("checkbox", { name: "TypeScript: Used in production" }));
    const withCan = onChange.mock.calls.at(-1)?.[0] as SkillInventory;
    expect(withCan.skills[0]?.proficiency).toBe("strong");
    expect(withCan.skills[0]?.can).toContain("production");
  });

  it("lets the user clear total years before typing a new value", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const inventory: SkillInventory = {
      ...emptyInventory(),
      skills: [
        {
          id: "s1",
          name: "TypeScript",
          catalogId: "typescript",
          professionalYears: 4,
          totalYears: 4,
          years: 4,
          proficiency: "",
          can: [],
          limits: [],
          note: "",
        },
      ],
    };

    render(<SkillInventoryEditor inventory={inventory} master={null} onChange={onChange} />);
    const total = screen.getByLabelText("TypeScript total years");

    await user.clear(total);
    expect(total).toHaveValue("");
    expect(onChange).not.toHaveBeenCalled();

    await user.type(total, "7");
    expect(total).toHaveValue("7");
    await user.tab();

    const next = onChange.mock.calls.at(-1)?.[0] as SkillInventory;
    expect(next.skills[0]?.professionalYears).toBe(4);
    expect(next.skills[0]?.totalYears).toBe(7);
  });
});
