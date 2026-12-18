import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search, Trash2 } from "lucide-react";
import type { InventorySkill, MasterCv, SkillInventory, SkillProficiency } from "@/api";
import { TechLogo } from "@/components/TechLogo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { searchTechCatalog, type TechEntry } from "../../../shared/tech-catalog.mjs";
import {
  CAN_OPTIONS,
  LIMIT_OPTIONS,
  PROFICIENCY_OPTIONS,
  blankSkill,
  hasSkill,
  masterSkillSuggestions,
  skillFromCatalog,
  toggleId,
  SKILL_CAN,
  SKILL_LIMITS,
} from "@/lib/skill-inventory";
import { cn } from "@/lib/utils";

type Props = {
  inventory: SkillInventory;
  master: MasterCv | null;
  onChange: (next: SkillInventory) => void;
};

const PROFICIENCY_SHORT: Record<SkillProficiency, string> = {
  exploring: "Exploring",
  familiar: "Familiar",
  comfortable: "Comfortable",
  strong: "Strong",
  expert: "Expert",
};

const CAN_SHORT: Record<(typeof CAN_OPTIONS)[number]["value"], string> = {
  side_projects: "Side projects",
  production: "Production",
  independent: "Independent",
  debug: "Debug",
  architecture: "Architecture",
};

const LIMIT_SHORT: Record<(typeof LIMIT_OPTIONS)[number]["value"], string> = {
  docs: "Docs",
  pairing: "Pairing",
  rusty: "Rusty",
  read_more: "Read more",
};

function clampYears(raw: string) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(15, Math.round(n * 2) / 2);
}

function YearsInput({
  label,
  value,
  min = 0,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  onChange: (years: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  const commitValue = (raw: string) => {
    const next =
      raw.trim() === "" || raw.trim() === "."
        ? min
        : Math.max(min, clampYears(raw));
    if (next !== value) onChange(next);
    return next;
  };

  const commit = () => {
    if (draft == null) return;
    commitValue(draft);
    setDraft(null);
  };

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      value={draft ?? String(value)}
      onFocus={(e) => {
        setDraft(String(value));
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const next = e.target.value;
        if (next !== "" && !/^\d*\.?\d*$/.test(next)) return;
        setDraft(next);
        if (/^\d+(\.\d+)?$/.test(next)) commitValue(next);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className="mx-auto h-8 w-14 px-2 text-center"
    />
  );
}

export function SkillInventoryEditor({ inventory, master, onChange }: Props) {
  const suggestions = useMemo(
    () => masterSkillSuggestions(master, inventory),
    [master, inventory],
  );
  const inventoryRef = useRef(inventory);
  inventoryRef.current = inventory;

  const commitInventory = (next: SkillInventory) => {
    inventoryRef.current = next;
    onChange(next);
  };

  const patchSkill = (id: string, patch: Partial<InventorySkill>) => {
    const current = inventoryRef.current;
    commitInventory({
      ...current,
      skills: current.skills.map((skill) => (skill.id === id ? { ...skill, ...patch } : skill)),
    });
  };

  const addSkill = (skill: InventorySkill) => {
    const current = inventoryRef.current;
    if (hasSkill(current, skill.name, skill.catalogId)) return;
    commitInventory({ ...current, skills: [...current.skills, skill] });
  };

  return (
    <div className="space-y-6">
      <p className="max-w-2xl text-sm text-muted-foreground">
        Record how well you know each tool, including side projects the Master CV does not list.
        Herald uses this when scoring job fit. Generated CVs still come from the Master CV.
      </p>

      <SkillSearch inventory={inventory} onAdd={addSkill} />

      {suggestions.length ? (
        <div className="space-y-2">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            From your Master CV
          </p>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((item) => (
              <button
                key={`${item.catalogId || item.name}`}
                type="button"
                className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5 text-sm hover:bg-muted"
                onClick={() => addSkill(blankSkill(item.name, item.catalogId))}
              >
                <TechLogo name={item.name} catalogId={item.catalogId} size={18} />
                {item.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {inventory.skills.length === 0 ? (
        <div className="surface px-5 py-8 text-sm text-muted-foreground">
          Search for a technology to start. Then set professional and total years and check the boxes
          that apply.
        </div>
      ) : (
        <SkillTable
          skills={inventory.skills}
          onChange={patchSkill}
          onRemove={(id) => {
            const current = inventoryRef.current;
            commitInventory({
              ...current,
              skills: current.skills.filter((row) => row.id !== id),
            });
          }}
        />
      )}
    </div>
  );
}

function SkillSearch({
  inventory,
  onAdd,
}: {
  inventory: SkillInventory;
  onAdd: (skill: InventorySkill) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const excludeIds = inventory.skills.map((s) => s.catalogId).filter(Boolean);
  const hits = searchTechCatalog(query, { excludeIds, limit: 8 }).filter(
    (entry) => !hasSkill(inventory, entry.name, entry.id),
  );
  const custom =
    query.trim() &&
    !hits.some((entry) => entry.name.toLowerCase() === query.trim().toLowerCase()) &&
    !hasSkill(inventory, query.trim())
      ? query.trim()
      : "";
  const rows: Array<TechEntry | { custom: string }> = custom
    ? [...hits, { custom }]
    : hits;

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    const onDoc = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const choose = (row: TechEntry | { custom: string }) => {
    if ("custom" in row) onAdd(blankSkill(row.custom));
    else onAdd(skillFromCatalog(row));
    setQuery("");
    setOpen(false);
  };

  return (
    <div ref={box} className="relative max-w-xl">
      <Label htmlFor="skill-search" className="sr-only">
        Search technologies
      </Label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id="skill-search"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          value={query}
          placeholder="Search technologies and tools"
          className="pl-9"
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((i) => Math.min(rows.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const row = rows[active] ?? (custom ? { custom } : null);
              if (row) choose(row);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
      </div>
      {open && rows.length ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-border bg-popover p-1 shadow-lg"
        >
          {rows.map((row, i) => {
            const customRow = "custom" in row;
            const name = customRow ? row.custom : row.name;
            const catalogId = customRow ? "" : row.id;
            const category = customRow ? "Add custom skill" : row.category;
            return (
              <li
                key={customRow ? `custom-${name}` : row.id}
                role="option"
                aria-selected={i === active}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm",
                  i === active ? "bg-muted" : "hover:bg-muted/70",
                )}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(row)}
              >
                <TechLogo name={name} catalogId={catalogId} size={22} />
                <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                <span className="text-xs text-muted-foreground">{category}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function SkillTable({
  skills,
  onChange,
  onRemove,
}: {
  skills: InventorySkill[];
  onChange: (id: string, patch: Partial<InventorySkill>) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <div className="surface overflow-x-auto">
      <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
        <thead className="border-b border-border bg-muted/40">
          <tr>
            <th
              rowSpan={2}
              scope="col"
              className="sticky left-0 z-20 min-w-[180px] bg-card px-3 py-2 text-xs font-medium tracking-wide text-muted-foreground"
            >
              Technology
            </th>
            <th
              colSpan={2}
              scope="colgroup"
              className="border-l border-border px-2 py-2 text-center text-xs font-medium tracking-wide text-muted-foreground"
            >
              Years
            </th>
            <th
              colSpan={PROFICIENCY_OPTIONS.length}
              scope="colgroup"
              className="border-l border-border px-2 py-2 text-center text-xs font-medium tracking-wide text-muted-foreground"
            >
              Proficiency
            </th>
            <th
              colSpan={CAN_OPTIONS.length}
              scope="colgroup"
              className="border-l border-border px-2 py-2 text-center text-xs font-medium tracking-wide text-muted-foreground"
            >
              Can
            </th>
            <th
              colSpan={LIMIT_OPTIONS.length}
              scope="colgroup"
              className="border-l border-border px-2 py-2 text-center text-xs font-medium tracking-wide text-muted-foreground"
            >
              Limits
            </th>
          </tr>
          <tr>
            <th
              scope="col"
              title="Professional years"
              className="whitespace-nowrap border-l border-border px-1.5 py-2 text-center text-[11px] font-medium text-muted-foreground"
            >
              Professional
            </th>
            <th
              scope="col"
              title="Total years, including side projects and coursework"
              className="whitespace-nowrap px-1.5 py-2 text-center text-[11px] font-medium text-muted-foreground"
            >
              Total
            </th>
            {PROFICIENCY_OPTIONS.map((option, i) => (
              <th
                key={option.value}
                scope="col"
                title={option.label}
                className={cn(
                  "whitespace-nowrap px-1.5 py-2 text-center text-[11px] font-medium text-muted-foreground",
                  i === 0 && "border-l border-border",
                )}
              >
                {PROFICIENCY_SHORT[option.value]}
              </th>
            ))}
            {CAN_OPTIONS.map((option, i) => (
              <th
                key={option.value}
                scope="col"
                title={option.label}
                className={cn(
                  "whitespace-nowrap px-1.5 py-2 text-center text-[11px] font-medium text-muted-foreground",
                  i === 0 && "border-l border-border",
                )}
              >
                {CAN_SHORT[option.value]}
              </th>
            ))}
            {LIMIT_OPTIONS.map((option, i) => (
              <th
                key={option.value}
                scope="col"
                title={option.label}
                className={cn(
                  "whitespace-nowrap px-1.5 py-2 text-center text-[11px] font-medium text-muted-foreground",
                  i === 0 && "border-l border-border",
                )}
              >
                {LIMIT_SHORT[option.value]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {skills.map((skill) => (
            <SkillRow
              key={skill.id}
              skill={skill}
              onChange={(patch) => onChange(skill.id, patch)}
              onRemove={() => onRemove(skill.id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SkillRow({
  skill,
  onChange,
  onRemove,
}: {
  skill: InventorySkill;
  onChange: (patch: Partial<InventorySkill>) => void;
  onRemove: () => void;
}) {
  return (
    <tr className="align-middle">
      <th
        scope="row"
        className="sticky left-0 z-10 bg-card px-3 py-2.5 font-medium"
      >
        <div className="flex items-center gap-2">
          <TechLogo name={skill.name} catalogId={skill.catalogId} size={22} />
          <span className="min-w-0 flex-1 truncate">{skill.name}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-destructive"
            aria-label={`Remove ${skill.name}`}
            onClick={onRemove}
          >
            <Trash2 />
          </Button>
        </div>
      </th>
      <td className="border-l border-border px-1.5 py-2.5">
        <YearsInput
          label={`${skill.name} professional years`}
          value={skill.professionalYears}
          onChange={(professionalYears) =>
            onChange({
              professionalYears,
              totalYears: Math.max(skill.totalYears, professionalYears),
              years: Math.max(skill.totalYears, professionalYears),
            })
          }
        />
      </td>
      <td className="px-1.5 py-2.5">
        <YearsInput
          label={`${skill.name} total years`}
          value={skill.totalYears}
          min={skill.professionalYears}
          onChange={(totalYears) =>
            onChange({
              totalYears,
              years: totalYears,
            })
          }
        />
      </td>
      {PROFICIENCY_OPTIONS.map((option, i) => (
        <td
          key={option.value}
          className={cn("px-1.5 py-2.5 text-center", i === 0 && "border-l border-border")}
        >
          <div className="flex justify-center">
            <Checkbox
              checked={skill.proficiency === option.value}
              onCheckedChange={(checked) =>
                onChange({ proficiency: checked === true ? option.value : "" })
              }
              aria-label={`${skill.name}: ${option.label}`}
            />
          </div>
        </td>
      ))}
      {CAN_OPTIONS.map((option, i) => (
        <td
          key={option.value}
          className={cn("px-1.5 py-2.5 text-center", i === 0 && "border-l border-border")}
        >
          <div className="flex justify-center">
            <Checkbox
              checked={skill.can.includes(option.value)}
              onCheckedChange={() => onChange({ can: toggleId(skill.can, option.value, SKILL_CAN) })}
              aria-label={`${skill.name}: ${option.label}`}
            />
          </div>
        </td>
      ))}
      {LIMIT_OPTIONS.map((option, i) => (
        <td
          key={option.value}
          className={cn("px-1.5 py-2.5 text-center", i === 0 && "border-l border-border")}
        >
          <div className="flex justify-center">
            <Checkbox
              checked={skill.limits.includes(option.value)}
              onCheckedChange={() =>
                onChange({ limits: toggleId(skill.limits, option.value, SKILL_LIMITS) })
              }
              aria-label={`${skill.name}: ${option.label}`}
            />
          </div>
        </td>
      ))}
    </tr>
  );
}
