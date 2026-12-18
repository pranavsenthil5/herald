import { describe, expect, it, vi } from "vitest";
import type { ApplyField } from "@/api";
import {
  coerceFieldValue,
  profileSectionsFor,
  unsavedLeaves,
  routeFromArgs,
  runClientTool,
  type ApplyBridge,
} from "./assistant-tools";

const field = (over: Partial<ApplyField>): ApplyField => ({
  index: 0,
  kind: "text",
  label: "Field",
  name: "f",
  required: false,
  value: "",
  ...over,
});

function fakeApply(initial: ApplyField[]) {
  let fields = initial;
  const bridge: ApplyBridge = {
    jobId: 7,
    fields: () => fields,
    setField: vi.fn(async (index, value) => {
      fields = fields.map((f) => (f.index === index ? { ...f, value } : f));
      return fields;
    }),
    attachCv: vi.fn(async () => {}),
    autofill: vi.fn(async () => 3),
    focus: vi.fn(async () => {}),
  };
  return bridge;
}

describe("routeFromArgs", () => {
  it("builds real routes", () => {
    expect(routeFromArgs({ section: "cvs" })).toEqual({ route: { section: "cvs" } });
    expect(routeFromArgs({ section: "cvs", part: "studio" })).toEqual({
      route: { section: "cvs", part: "studio" },
    });
    expect(routeFromArgs({ section: "cvs", part: "skills" })).toEqual({
      route: { section: "cvs", part: "skills" },
    });
    // CVs used to be a profile section.
    expect(routeFromArgs({ section: "profile", part: "cvs" })).toEqual({ route: { section: "cvs" } });
    expect(routeFromArgs({ section: "profile", part: "memory" })).toEqual({
      route: { section: "profile", part: "memory" },
    });
    expect(routeFromArgs({ section: "pipeline", status: "applied" })).toEqual({
      route: { section: "pipeline", status: "applied" },
    });
    expect(routeFromArgs({ section: "discover" })).toEqual({
      route: { section: "discover", sub: "scans" },
    });
    expect(routeFromArgs({ section: "discover", sub: "activity" })).toEqual({
      route: { section: "discover", sub: "activity" },
    });
    expect(routeFromArgs({ section: "settings", part: "ai" })).toEqual({
      route: { section: "settings", part: "ai" },
    });
    expect(routeFromArgs({ section: "apply", jobId: 12 })).toEqual({
      route: { section: "apply", jobId: "12" },
    });
  });

  it("rejects anything the router would not produce", () => {
    expect("error" in routeFromArgs({ section: "admin" })).toBe(true);
    expect("error" in routeFromArgs({ section: "pipeline", status: "nope" })).toBe(true);
    expect("error" in routeFromArgs({ section: "profile", part: "nope" })).toBe(true);
    expect("error" in routeFromArgs({ section: "settings", part: "basics" })).toBe(true);
    expect("error" in routeFromArgs({ section: "apply" })).toBe(true);
    expect("error" in routeFromArgs({ section: "apply", jobId: "../x" })).toBe(true);
  });
});

describe("coerceFieldValue", () => {
  it("maps option labels to option values", () => {
    const f = field({
      kind: "select",
      options: [
        { value: "us", label: "United States" },
        { value: "ca", label: "Canada" },
      ],
    });
    expect(coerceFieldValue(f, "united states")).toEqual({ value: "us" });
    expect(coerceFieldValue(f, "ca")).toEqual({ value: "ca" });
    expect("error" in coerceFieldValue(f, "Mars")).toBe(true);
  });

  it("handles checkboxes and empty values", () => {
    expect(coerceFieldValue(field({ kind: "checkbox" }), "yes")).toEqual({ value: true });
    expect(coerceFieldValue(field({ kind: "checkbox" }), false)).toEqual({ value: false });
    expect("error" in coerceFieldValue(field({ kind: "text" }), "  ")).toBe(true);
  });
});

describe("runClientTool", () => {
  it("navigates through the router's own validation", async () => {
    const go = vi.fn();
    const ok = await runClientTool("navigate", { section: "profile", part: "links" }, { go, apply: null });
    expect(ok).toMatchObject({ ok: true, went: "profile/links" });
    expect(go).toHaveBeenCalledWith({ section: "profile", part: "links" });
    go.mockClear();
    const bad = await runClientTool("navigate", { section: "profile", part: "zzz" }, { go, apply: null });
    expect(bad).toHaveProperty("error");
    expect(go).not.toHaveBeenCalled();
  });

  it("explains when there is no open form", async () => {
    const res = await runClientTool("apply_fill_fields", { fields: [] }, { go: vi.fn(), apply: null });
    expect(String(res.error)).toMatch(/Apply mode/);
  });

  it("fills only empty, supported, non-password fields", async () => {
    const apply = fakeApply([
      field({ index: 0, label: "First name", value: "" }),
      field({ index: 1, label: "Last name", value: "Lovelace" }),
      field({ index: 2, kind: "password", label: "Password" }),
      field({ index: 3, kind: "file", label: "Resume" }),
      field({ index: 4, label: "Weird", unsupported: true }),
      field({ index: 5, kind: "select", label: "Country", options: [{ value: "us", label: "United States" }] }),
    ]);
    const res = (await runClientTool(
      "apply_fill_fields",
      {
        fields: [
          { index: 0, value: "Ada" },
          { index: 1, value: "Byron" },
          { index: 2, value: "hunter2" },
          { index: 3, value: "x" },
          { index: 4, value: "x" },
          { index: 5, value: "United States" },
          { index: 99, value: "x" },
        ],
      },
      { go: vi.fn(), apply },
    )) as { filled: number[]; skipped: { index: number; reason: string }[] };
    expect(res.filled).toEqual([0, 5]);
    expect(res.skipped.map((s) => s.index)).toEqual([1, 2, 3, 4, 99]);
    expect(apply.setField).toHaveBeenCalledTimes(2);
    expect(apply.setField).toHaveBeenCalledWith(5, "us");
    // Existing value untouched.
    expect(apply.fields().find((f) => f.index === 1)?.value).toBe("Lovelace");
  });

  it("overwrites a filled field only when asked", async () => {
    const apply = fakeApply([field({ index: 0, value: "Old" })]);
    const res = (await runClientTool(
      "apply_fill_fields",
      { fields: [{ index: 0, value: "New" }], overwrite: true },
      { go: vi.fn(), apply },
    )) as { filled: number[] };
    expect(res.filled).toEqual([0]);
    expect(apply.fields()[0].value).toBe("New");
  });

  it("never exposes password values and has no submit tool", async () => {
    const apply = fakeApply([field({ index: 0, kind: "password", value: "secret" })]);
    const res = (await runClientTool("apply_get_fields", {}, { go: vi.fn(), apply })) as {
      fields: { value: unknown }[];
    };
    expect(res.fields[0].value).toBe("");
    const submit = await runClientTool("apply_submit", {}, { go: vi.fn(), apply });
    expect(submit).toHaveProperty("error");
  });

  it("only attaches a CV to file fields", async () => {
    const apply = fakeApply([field({ index: 0 }), field({ index: 1, kind: "file" })]);
    expect(await runClientTool("apply_attach_cv", { index: 0 }, { go: vi.fn(), apply })).toHaveProperty("error");
    expect(await runClientTool("apply_attach_cv", { index: 1, cvId: "c1" }, { go: vi.fn(), apply })).toEqual({ ok: true });
    expect(apply.attachCv).toHaveBeenCalledWith(1, "c1");
  });

  it("runs the built-in autofill", async () => {
    const apply = fakeApply([field({ index: 0, required: true })]);
    const res = (await runClientTool("apply_autofill_profile", {}, { go: vi.fn(), apply })) as {
      filled: number;
      remainingRequired: unknown[];
    };
    expect(res.filled).toBe(3);
    expect(res.remainingRequired).toHaveLength(1);
  });
});

describe("profile update reporting", () => {
  it("says where a change lives on the Profile page", () => {
    expect(profileSectionsFor({ address: { city: "Lansing" }, email: "a@b.co" })).toEqual([
      { part: "contact", label: "Contact and location" },
    ]);
    expect(profileSectionsFor({ linkedin: "https://x", authorization: {} }).map((s) => s.part)).toEqual([
      "links",
      "authorization",
    ]);
  });

  it("detects values the saved profile does not actually hold", () => {
    const saved = { address: { city: "Lansing", line1: "" }, links: [{ label: "Site", url: "https://a.dev" }] };
    expect(unsavedLeaves({ address: { city: "Lansing" } }, saved)).toEqual([]);
    expect(unsavedLeaves({ address: { city: "Lansing", line1: "12 Oak St" } }, saved)).toEqual(["address.line1"]);
    expect(unsavedLeaves({ links: [{ label: "Site", url: "https://a.dev" }] }, saved)).toEqual([]);
    expect(unsavedLeaves({ links: [{ url: "x" }, { url: "y" }] }, saved).length).toBeGreaterThan(0);
  });
});
