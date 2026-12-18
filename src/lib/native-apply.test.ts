import { describe, expect, it, vi } from "vitest";
import {
  NativeApplyError,
  buildCallScript,
  createNativeApply,
  parseEvalResult,
  type NativeDeps,
} from "./native-apply";

/** What the host returns: the page script's string result, JSON-encoded again. */
const hostReply = (value: unknown) => JSON.stringify(JSON.stringify({ ok: true, v: value }));

const BOUNDS = { x: 0, y: 0, width: 600, height: 400 };

function field(over: Record<string, unknown>) {
  return {
    index: 0,
    kind: "text",
    label: "",
    name: "",
    autocomplete: "",
    required: false,
    value: "",
    rect: { x: 0, y: 0, w: 1, h: 1 },
    ...over,
  };
}

function scan(fields: unknown[], submit: string | null = "Submit application") {
  return { fields, submit, title: "Apply", url: "https://jobs.example.com/apply", viewport: { w: 800, h: 600 } };
}

type Handler = (fn: string, args: unknown[]) => unknown;

/** Fake host: answers `apply_eval` by dispatching on which core function ran. */
function makeDeps(handler: Handler, over: Partial<NativeDeps> = {}) {
  const calls: { fn: string; args: unknown[] }[] = [];
  const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
    if (cmd === "apply_open") return 7;
    if (cmd === "apply_eval") {
      const script = String(args?.script);
      const fn = /px\.(\w+)\.apply\(null,/.exec(script)![1];
      const argsJson = /\.apply\(null,(\[.*\])\);return JSON\.stringify/s.exec(script)![1];
      const parsedArgs = JSON.parse(argsJson) as unknown[];
      calls.push({ fn, args: parsedArgs });
      return hostReply(handler(fn, parsedArgs));
    }
    return undefined;
  });
  let pageLoad: ((p: { url: string; finished: boolean }) => void) | null = null;
  const deps: NativeDeps = {
    invoke: invoke as unknown as NativeDeps["invoke"],
    listen: (async (_event: string, cb: (p: never) => void) => {
      pageLoad = cb as never;
      return () => {};
    }) as NativeDeps["listen"],
    sleep: async () => {},
    getProfile: async () => ({ firstName: "Ada", lastName: "Lovelace", email: "ada@example.com" }),
    getResume: async () => null,
    ...over,
  };
  return { deps, invoke, calls, firePageLoad: () => pageLoad?.({ url: "x", finished: true }) };
}

const TWO_FIELDS = [
  field({ index: 0, label: "First name", name: "first", required: true }),
  field({ index: 1, kind: "email", label: "Email", name: "email", required: true }),
];

/** jsdom returns empty client rects; page helpers treat that as hidden. */
function stubClientRects() {
  Element.prototype.getClientRects = function getClientRects() {
    return [{ x: 0, y: 0, width: 100, height: 24, top: 0, left: 0, bottom: 24, right: 100 }] as unknown as DOMRectList;
  };
  Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return { x: 0, y: 0, width: 100, height: 24, top: 0, left: 0, bottom: 24, right: 100, toJSON() {} } as DOMRect;
  };
}

describe("buildCallScript / parseEvalResult", () => {
  it("keeps native <select> options even when role=combobox", () => {
    document.body.innerHTML = `
      <label for="c">Country</label>
      <select id="c" role="combobox">
        <option value="">Select…</option>
        <option value="us">United States</option>
        <option value="ca">Canada</option>
      </select>
    `;
    const raw = JSON.stringify(window.eval(buildCallScript("scanApplicationForm", [80])));
    const scan = parseEvalResult<{ fields: { kind: string; combobox?: boolean; options?: { value: string }[] }[] }>(
      raw,
    );
    const country = scan.fields.find((f) => f.kind === "select");
    expect(country?.combobox).toBeFalsy();
    expect(country?.options?.map((o) => o.value)).toEqual(["", "us", "ca"]);
  });

  it("readNativeSelectOptions returns option rows for a select", () => {
    document.body.innerHTML = `<select id="s" data-px-field="0"><option value="a">Alpha</option><option value="b">Beta</option></select>`;
    const raw = JSON.stringify(
      window.eval(buildCallScript("readNativeSelectOptions", ['[data-px-field="0"]'])),
    );
    expect(parseEvalResult<{ value: string; label: string }[]>(raw)).toEqual([
      { value: "a", label: "Alpha" },
      { value: "b", label: "Beta" },
    ]);
  });

  it("listOpenComboboxOptions reads visible role=option nodes", () => {
    document.body.innerHTML = `
      <div role="listbox">
        <div role="option">United States</div>
        <div role="option">Canada</div>
        <div role="option" style="display:none">Hidden</div>
      </div>
    `;
    const raw = JSON.stringify(window.eval(buildCallScript("listOpenComboboxOptions", [])));
    expect(parseEvalResult<string[]>(raw)).toEqual(["United States", "Canada"]);
  });

  it("listOpenComboboxOptions scopes to the field's listbox, not other menus", () => {
    document.body.innerHTML = `
      <input id="phone" data-px-field="1" role="combobox" aria-controls="phone-list" />
      <div id="phone-list" role="listbox">
        <div role="option">+1</div>
        <div role="option">+44</div>
      </div>
      <input id="country" data-px-field="2" role="combobox" aria-controls="country-list" />
      <div id="country-list" role="listbox">
        <div role="option">United States</div>
        <div role="option">Canada</div>
      </div>
    `;
    const phone = parseEvalResult<string[]>(
      JSON.stringify(window.eval(buildCallScript("listOpenComboboxOptions", ['[data-px-field="1"]']))),
    );
    const country = parseEvalResult<string[]>(
      JSON.stringify(window.eval(buildCallScript("listOpenComboboxOptions", ['[data-px-field="2"]']))),
    );
    expect(phone).toEqual(["+1", "+44"]);
    expect(country).toEqual(["United States", "Canada"]);
  });

  it("runs a core function inside a page-like scope and returns a wrapped result", () => {
    document.body.innerHTML = `<input id="a" data-px-field="0" />`;
    const script = buildCallScript("applyFieldValue", ['[data-px-field="0"]', "text", "Ada"]);
    const raw = JSON.stringify(window.eval(script)); // as the host would hand it back
    expect(parseEvalResult<{ ok: boolean }>(raw)).toEqual({ ok: true });
    expect((document.getElementById("a") as HTMLInputElement).value).toBe("Ada");
  });

  it("scans a page with no visible form without failing", () => {
    document.body.innerHTML = "<p>nothing here</p>";
    const raw = JSON.stringify(window.eval(buildCallScript("scanApplicationForm", [80])));
    expect(parseEvalResult<{ fields: unknown[] }>(raw).fields).toEqual([]);
  });

  it("findApplyEntry prefers Easy Apply over a generic Apply link", () => {
    stubClientRects();
    document.body.innerHTML = `
      <a href="https://boards.greenhouse.io/acme/jobs/1">Apply</a>
      <button class="jobs-apply-button" aria-label="Easy Apply">Easy Apply</button>
    `;
    const raw = JSON.stringify(window.eval(buildCallScript("findApplyEntry", [])));
    const entry = parseEvalResult<{ kind: string; hasControl: boolean }>(raw);
    expect(entry.kind).toBe("easy_apply");
    expect(entry.hasControl).toBe(true);
    expect(document.querySelector("[data-px-apply]")?.textContent).toMatch(/easy apply/i);
  });

  it("findApplyEntry classifies company-site apply links", () => {
    stubClientRects();
    document.body.innerHTML = `<a href="https://boards.greenhouse.io/acme/jobs/1">Apply on company website</a>`;
    const raw = JSON.stringify(window.eval(buildCallScript("findApplyEntry", [])));
    const entry = parseEvalResult<{ kind: string; href: string }>(raw);
    expect(entry.kind).toBe("company_site");
    expect(entry.href).toContain("greenhouse.io");
  });

  it("detectApplyGate recognizes a sign-in wall without form fields", () => {
    stubClientRects();
    document.body.innerHTML = `
      <h1>Welcome Back</h1>
      <button>Sign in</button>
      <button>Continue with Google</button>
    `;
    const raw = JSON.stringify(window.eval(buildCallScript("detectApplyGate", [])));
    const gate = parseEvalResult<{ needsLogin: boolean; reason: string | null }>(raw);
    expect(gate.needsLogin).toBe(true);
    expect(gate.reason).toBeTruthy();
  });

  it("scanApplicationForm scopes fields to an Easy Apply modal root", () => {
    stubClientRects();
    document.body.innerHTML = `
      <input id="page-noise" name="search" />
      <div class="jobs-easy-apply-modal" data-px-easy-root="1">
        <label for="fn">First name</label>
        <input id="fn" name="firstName" />
        <button type="button">Next</button>
      </div>
    `;
    const raw = JSON.stringify(
      window.eval(buildCallScript("scanApplicationForm", [80, "[data-px-easy-root]"])),
    );
    const result = parseEvalResult<{ fields: { label: string }[]; submit: string | null }>(raw);
    expect(result.fields.map((f) => f.label)).toEqual(["First name"]);
    expect(result.submit).toMatch(/next/i);
  });


  it("reports page-side exceptions instead of throwing in the page", () => {
    const raw = JSON.stringify(window.eval(buildCallScript("clickElement", ["][bad selector"])));
    expect(() => parseEvalResult(raw)).toThrow(NativeApplyError);
  });

  it("rejects empty and failed replies", () => {
    expect(() => parseEvalResult("")).toThrow(NativeApplyError);
    expect(() =>
      parseEvalResult(JSON.stringify(JSON.stringify({ ok: false, e: "boom" }))),
    ).toThrow("boom");
  });

  it("attachFile fails closed when the drop target has no file input", () => {
    document.body.innerHTML = `<div id="dz">drop here</div>`;
    const tiny = btoa("hi");
    const res = parseEvalResult<{ ok: boolean; reason?: string }>(
      JSON.stringify(window.eval(buildCallScript("attachFile", ["#dz", "a.pdf", "application/pdf", tiny]))),
    );
    expect(res.ok).toBe(false);
    // jsdom lacks DataTransfer; real browsers fail with "drop did not attach".
    expect(res.reason).toMatch(/drop did not attach|DataTransfer|build:/i);
  });

  it("applies select / checkbox / radio values with change events", () => {
    document.body.innerHTML = `
      <select data-px-field="0"><option value="a">A</option><option value="b">B</option></select>
      <input type="checkbox" data-px-field="1" />
      <input type="radio" name="r" value="x" data-px-field="2" />
      <input type="radio" name="r" value="y" data-px-field="2" />`;
    const run = (sel: string, kind: string, value: unknown) =>
      parseEvalResult<{ ok: boolean; reason?: string }>(
        JSON.stringify(window.eval(buildCallScript("applyFieldValue", [sel, kind, value]))),
      );
    expect(run('[data-px-field="0"]', "select", "b").ok).toBe(true);
    expect(run('[data-px-field="0"]', "select", "zzz")).toEqual({ ok: false, reason: "no such option" });
    expect(run('[data-px-field="1"]', "checkbox", true).ok).toBe(true);
    expect(run('[data-px-field="2"]', "radio", "y").ok).toBe(true);
    expect((document.querySelector("select") as HTMLSelectElement).value).toBe("b");
    expect((document.querySelector('input[type=checkbox]') as HTMLInputElement).checked).toBe(true);
    expect((document.querySelector('input[value=y]') as HTMLInputElement).checked).toBe(true);
    expect(run('[data-px-field="9"]', "text", "x")).toEqual({ ok: false, reason: "missing" });
  });
});

describe("createNativeApply", () => {
  it("opens the page, scans the form and reports an embedded session", async () => {
    const { deps, invoke } = makeDeps((fn) => (fn === "scanApplicationForm" ? scan(TWO_FIELDS) : null));
    const api = createNativeApply(deps);
    const session = await api.start({ jobId: 7, url: "https://jobs.example.com/7", bounds: BOUNDS });
    expect(invoke).toHaveBeenCalledWith("apply_open", { url: "https://jobs.example.com/7", bounds: BOUNDS });
    expect(session.status).toBe("ready");
    expect(session.embedded).toBe(true);
    expect(session.visible).toBe(false);
    expect(session.fields.map((f) => f.label)).toEqual(["First name", "Email"]);
    expect(session.submitLabel).toBe("Submit application");
    await api.close();
  });

  it("reuses the webview via navigate when starting the next job", async () => {
    const { deps, invoke } = makeDeps((fn) => (fn === "scanApplicationForm" ? scan(TWO_FIELDS) : null));
    const api = createNativeApply(deps);
    await api.start({ jobId: 7, url: "https://jobs.example.com/7", bounds: BOUNDS });
    invoke.mockClear();
    const next = await api.start({
      jobId: 8,
      url: "https://jobs.example.com/8",
      bounds: { ...BOUNDS, width: 640 },
    });
    expect(invoke).toHaveBeenCalledWith("apply_navigate", { url: "https://jobs.example.com/8" });
    expect(invoke).toHaveBeenCalledWith("apply_set_bounds", {
      bounds: { ...BOUNDS, width: 640 },
    });
    expect(invoke).not.toHaveBeenCalledWith("apply_open", expect.anything());
    expect(invoke).not.toHaveBeenCalledWith("apply_close", expect.anything());
    expect(next.jobId).toBe(8);
    expect(next.status).toBe("ready");
    await api.close();
  });

  it("rejects non-http application links before opening anything", async () => {
    const { deps, invoke } = makeDeps(() => null);
    const api = createNativeApply(deps);
    await expect(api.start({ url: "file:///etc/passwd", bounds: BOUNDS })).rejects.toThrow(/http/i);
    expect(invoke).not.toHaveBeenCalledWith("apply_open", expect.anything());
  });

  it("reports no_form when nothing fillable is found", async () => {
    const { deps } = makeDeps((fn) => {
      if (fn === "scanApplicationForm") return scan([]);
      if (fn === "findApplyEntry") return { frameSrc: null, href: null, hasControl: false, kind: null };
      if (fn === "detectApplyGate") return { needsLogin: false, reason: null, url: "https://jobs.example.com/7" };
      if (fn === "findEasyApplyModal") return null;
      return null;
    });
    const api = createNativeApply(deps);
    const session = await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
    expect(session.status).toBe("no_form");
    expect(session.message).toMatch(/sign in or click through|open the original/i);
    await api.close();
  });

  it("surfaces a LinkedIn login gate message instead of a generic no_form", async () => {
    const { deps } = makeDeps((fn) => {
      if (fn === "scanApplicationForm") return scan([]);
      if (fn === "findApplyEntry") return { frameSrc: null, href: null, hasControl: false, kind: null };
      if (fn === "detectApplyGate") {
        return { needsLogin: true, reason: "linkedin", url: "https://www.linkedin.com/login" };
      }
      if (fn === "findEasyApplyModal") return null;
      return null;
    });
    const api = createNativeApply(deps);
    const session = await api.start({ url: "https://www.linkedin.com/jobs/view/1", bounds: BOUNDS });
    expect(session.status).toBe("no_form");
    expect(session.message).toMatch(/sign in to linkedin/i);
    await api.close();
  });

  it("clicks Easy Apply and scans the modal", async () => {
    let clicked = false;
    const { deps, calls } = makeDeps((fn) => {
      if (fn === "findEasyApplyModal") return clicked ? "[data-px-easy-root]" : null;
      if (fn === "scanApplicationForm") return scan(clicked ? TWO_FIELDS : []);
      if (fn === "findApplyEntry") {
        return { frameSrc: null, href: null, hasControl: true, kind: "easy_apply" };
      }
      if (fn === "detectApplyGate") {
        return { needsLogin: false, reason: null, url: "https://www.linkedin.com/jobs/view/1" };
      }
      if (fn === "clickElement") {
        clicked = true;
        return true;
      }
      return null;
    });
    const api = createNativeApply(deps);
    const session = await api.start({ url: "https://www.linkedin.com/jobs/view/1", bounds: BOUNDS });
    expect(calls.some((c) => c.fn === "clickElement" && c.args[0] === "[data-px-apply]")).toBe(true);
    expect(session.status).toBe("ready");
    expect(session.fields.map((f) => f.label)).toEqual(["First name", "Email"]);
    await api.close();
  });

  it("follows a company-site apply link from LinkedIn", async () => {
    let scans = 0;
    const { deps, invoke } = makeDeps((fn) => {
      if (fn === "scanApplicationForm") return scan(++scans > 10 ? TWO_FIELDS : []);
      if (fn === "findApplyEntry") {
        return {
          frameSrc: null,
          href: "https://boards.greenhouse.io/acme/jobs/99",
          hasControl: true,
          kind: "company_site",
        };
      }
      if (fn === "detectApplyGate") return { needsLogin: false, reason: null, url: "x" };
      if (fn === "findEasyApplyModal") return null;
      return null;
    });
    const api = createNativeApply(deps);
    const session = await api.start({ url: "https://www.linkedin.com/jobs/view/1", bounds: BOUNDS });
    expect(invoke).toHaveBeenCalledWith("apply_navigate", {
      url: "https://boards.greenhouse.io/acme/jobs/99",
    });
    expect(session.status).toBe("ready");
    await api.close();
  });

  it("follows an embedded ATS frame when the page has no form itself", async () => {
    let scans = 0;
    const { deps, invoke } = makeDeps((fn) => {
      if (fn === "scanApplicationForm") return scan(++scans > 10 ? TWO_FIELDS : []);
      if (fn === "findApplyEntry") {
        return {
          frameSrc: "https://boards.greenhouse.io/embed/job_app?for=acme",
          href: null,
          hasControl: false,
          kind: null,
        };
      }
      if (fn === "detectApplyGate") return { needsLogin: false, reason: null, url: "x" };
      if (fn === "findEasyApplyModal") return null;
      return null;
    });
    const api = createNativeApply(deps);
    const session = await api.start({ url: "https://acme.com/careers/7", bounds: BOUNDS });
    expect(invoke).toHaveBeenCalledWith("apply_navigate", {
      url: "https://boards.greenhouse.io/embed/job_app?for=acme",
    });
    expect(session.status).toBe("ready");
    await api.close();
  });

  it("fills a field through the page and re-scans", async () => {
    const { deps, calls } = makeDeps((fn) => {
      if (fn === "scanApplicationForm") return scan(TWO_FIELDS);
      if (fn === "applyFieldValue") return { ok: true };
      return null;
    });
    const api = createNativeApply(deps);
    await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
    await api.setField(0, "Ada");
    expect(calls.find((c) => c.fn === "applyFieldValue")?.args).toEqual(['[data-px-field="0"]', "text", "Ada"]);
    await expect(api.setField(42, "x")).rejects.toThrow(/unknown field/i);
    await api.close();
  });

  it("surfaces a failed fill instead of silently ignoring it", async () => {
    const { deps } = makeDeps((fn) => {
      if (fn === "scanApplicationForm") return scan(TWO_FIELDS);
      if (fn === "applyFieldValue") return { ok: false, reason: "missing" };
      return null;
    });
    const api = createNativeApply(deps);
    await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
    await expect(api.setField(0, "Ada")).rejects.toThrow(/couldn.t fill/i);
    await api.close();
  });

  it("fills only empty fields that match the profile", async () => {
    const fields = [
      field({ index: 0, label: "First name", name: "first", value: "" }),
      field({ index: 1, kind: "email", label: "Email", name: "email", value: "keep@me.com" }),
      field({ index: 2, label: "Favourite colour", name: "colour" }),
    ];
    const { deps, calls } = makeDeps((fn) => {
      if (fn === "scanApplicationForm") return scan(fields);
      if (fn === "applyFieldValue") return { ok: true };
      return null;
    });
    const api = createNativeApply(deps);
    await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
    const res = await api.fillFromProfile();
    expect(res.filled).toBe(1);
    const fills = calls.filter((c) => c.fn === "applyFieldValue");
    expect(fills).toHaveLength(1);
    expect(fills[0].args).toEqual(['[data-px-field="0"]', "text", "Ada"]);
    await api.close();
  });

  describe("submit", () => {
    const base = (fields = TWO_FIELDS.map((f) => ({ ...f, value: "filled" }))) =>
      makeDeps((fn) => {
        if (fn === "scanApplicationForm") return scan(fields);
        if (fn === "clickElement") return true;
        if (fn === "readSubmitOutcome") {
          return { url: "https://jobs.example.com/apply", text: "Thank you for applying!", invalid: [] };
        }
        return null;
      });

    it("never clicks without explicit confirmation", async () => {
      const { deps, calls } = base();
      const api = createNativeApply(deps);
      await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      await expect(api.submit({})).rejects.toThrow(/explicit confirmation/i);
      await expect(api.submit({ confirm: false })).rejects.toThrow(/explicit confirmation/i);
      expect(calls.some((c) => c.fn === "clickElement")).toBe(false);
      await api.close();
    });

    it("blocks when required fields are empty unless forced", async () => {
      const { deps, calls } = base(TWO_FIELDS);
      const api = createNativeApply(deps);
      await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      const blocked = await api.submit({ confirm: true });
      expect(blocked.submitResult?.outcome).toBe("blocked");
      expect(blocked.submitResult?.message).toMatch(/First name/);
      expect(calls.some((c) => c.fn === "clickElement")).toBe(false);

      const forced = await api.submit({ confirm: true, force: true });
      expect(calls.some((c) => c.fn === "clickElement" && c.args[0] === "[data-px-submit]")).toBe(true);
      expect(forced.submitResult?.outcome).toBe("submitted");
      await api.close();
    });

    it("clicks submit after confirmation and classifies the confirmation page", async () => {
      const { deps } = base();
      const api = createNativeApply(deps);
      await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      const res = await api.submit({ confirm: true });
      expect(res.status).toBe("submitted");
      expect(res.submitResult?.outcome).toBe("submitted");
      await api.close();
    });
  });

  describe("resume upload", () => {
    const fileField = field({ index: 2, kind: "file", label: "Resume/CV", name: "resume" });
    let attached = false;
    const handler: Handler = (fn) => {
      if (fn === "scanApplicationForm") {
        const f = attached ? { ...fileField, value: "cv.pdf" } : fileField;
        return scan([...TWO_FIELDS, f]);
      }
      if (fn === "attachFile") {
        attached = true;
        return { ok: true, method: "input" };
      }
      if (fn === "verifyFill") {
        return { mismatches: [], requiredEmpty: [], unverified: [], filesMissing: [] };
      }
      return null;
    };

    it("lets file fields be attached (not marked unsupported)", async () => {
      attached = false;
      const { deps } = makeDeps(handler);
      const api = createNativeApply(deps);
      const session = await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      expect(session.fields.find((f) => f.kind === "file")?.unsupported).toBe(false);
      expect(session.capabilities.upload).toBe(true);
      await api.close();
    });

    it("explains when no resume has been saved", async () => {
      attached = false;
      const { deps, calls } = makeDeps(handler);
      const api = createNativeApply(deps);
      await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      await expect(api.uploadResume(2)).rejects.toThrow(/no CV is set/i);
      expect(calls.some((c) => c.fn === "attachFile")).toBe(false);
      await api.close();
    });

    it("sends the saved resume bytes to the file field", async () => {
      attached = false;
      const { deps, calls } = makeDeps(handler, {
        getResume: async () => ({ name: "cv.pdf", mime: "application/pdf", base64: "JVBERi0x" }),
      });
      const api = createNativeApply(deps);
      await api.start({
        url: "https://jobs.example.com/7",
        role: "Backend Engineer",
        bounds: BOUNDS,
      });
      await api.uploadResume(2);
      expect(calls.find((c) => c.fn === "attachFile")?.args).toEqual([
        '[data-px-field="2"]',
        "Ada-Lovelace-CV.pdf",
        "application/pdf",
        "JVBERi0x",
      ]);
      await expect(api.uploadResume(0)).rejects.toThrow(/isn.t a file field/i);
      await api.close();
    });

    it("refuses non-résumé file fields", async () => {
      attached = false;
      const cover = field({ index: 2, kind: "file", label: "Cover letter", name: "cover" });
      const { deps } = makeDeps(
        (fn) => (fn === "scanApplicationForm" ? scan([...TWO_FIELDS, cover]) : handler(fn, [])),
        { getResume: async () => ({ name: "cv.pdf", mime: "application/pdf", base64: "AA==" }) },
      );
      const api = createNativeApply(deps);
      await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      await expect(api.uploadResume(2)).rejects.toThrow(/doesn.t look like a résumé/i);
      await api.close();
    });

    it("tells the user to attach manually when the page rejects the file", async () => {
      attached = false;
      const { deps } = makeDeps(
        (fn) => (fn === "attachFile" ? { ok: false, reason: "assign: nope" } : handler(fn, [])),
        { getResume: async () => ({ name: "cv.pdf", mime: "application/pdf", base64: "AA==" }) },
      );
      const api = createNativeApply(deps);
      await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      await expect(api.uploadResume(2)).rejects.toThrow(/attach it in the page/i);
      await api.close();
    });
  });

  describe("lifecycle", () => {
    it("closes only the webview it opened", async () => {
      const { deps, invoke } = makeDeps((fn) => (fn === "scanApplicationForm" ? scan(TWO_FIELDS) : null));
      const api = createNativeApply(deps);
      await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      await api.close();
      expect(invoke).toHaveBeenCalledWith("apply_close", { token: 7 });
      invoke.mockClear();
      await api.close(); // nothing left to close
      expect(invoke).not.toHaveBeenCalledWith("apply_close", expect.anything());
    });

    it("closes a view that finished opening after the session was closed", async () => {
      let release!: (token: number) => void;
      const { deps, invoke } = makeDeps(() => null);
      const original = invoke.getMockImplementation()!;
      invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) =>
        cmd === "apply_open"
          ? new Promise<number>((r) => {
              release = r;
            })
          : original(cmd, args),
      );
      const api = createNativeApply(deps);
      const started = api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      await vi.waitFor(() => expect(release).toBeTypeOf("function"));
      await api.close();
      release(9);
      await expect(started).rejects.toThrow(/closed/i);
      expect(invoke).toHaveBeenCalledWith("apply_close", { token: 9 });
    });

    it("surfaces a failed open as a start error", async () => {
      const { deps, invoke } = makeDeps(() => null);
      const original = invoke.getMockImplementation()!;
      invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "apply_open") throw "Couldn't open the embedded browser: boom";
        return original(cmd, args);
      });
      const api = createNativeApply(deps);
      await expect(api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS })).rejects.toThrow(/boom/);
      expect(api.hasSession()).toBe(false);
    });

    it("publishes field changes made directly in the page after a load finishes", async () => {
      let value = "";
      const { deps, firePageLoad } = makeDeps((fn) => {
        if (fn === "scanApplicationForm") {
          return scan([field({ index: 0, label: "First name", required: true, value }), TWO_FIELDS[1]]);
        }
        return null;
      });
      const api = createNativeApply(deps);
      await api.start({ url: "https://jobs.example.com/7", bounds: BOUNDS });
      const seen: string[] = [];
      api.subscribe((s) => seen.push(String(s.fields[0].value)));
      value = "typed in page";
      firePageLoad();
      await vi.waitFor(() => expect(seen).toContain("typed in page"));
      await api.close();
    });
  });
});
