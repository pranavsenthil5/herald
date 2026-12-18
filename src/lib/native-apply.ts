/**
 * Apply flow driven against the embedded Tauri webview (macOS WKWebView).
 *
 * The page lives in a native child webview owned by Rust (`apply_*` commands).
 * Scan / fill / submit logic is the same self-contained page script used by the
 * Node bridge (`shared/apply-core.mjs`), injected through the host's evaluate
 * call so page CSP can't block it. Everything here must stay synchronous
 * in-page: the host does not await Promises.
 */

import coreSource from "../../shared/apply-core.mjs?raw";
import {
  assertHttpUrl,
  classifySubmitOutcome,
  fieldStableKey,
  intendedByIndex,
  isResumeLabel,
  matchProfileValue,
  pickComboboxOption,
  type ScanResult,
  type ScannedField,
  type SubmitOutcome,
  type VerifyFillResult,
} from "../../shared/apply-core.mjs";
import { cvUploadName } from "../../shared/cv-upload-name.mjs";
import type { ApplyField, ApplyFillIssue, ApplySession, ApplySubmitResult, UserProfile } from "../api";

export type NativeBounds = { x: number; y: number; width: number; height: number };

export type ResumeFile = { name: string; mime: string; base64: string };

export type NativeDeps = {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  listen: <T = unknown>(event: string, cb: (payload: T) => void) => Promise<() => void>;
  sleep: (ms: number) => Promise<void>;
  getProfile: () => Promise<Partial<UserProfile>>;
  /** Resume bytes for upload, or null when none is configured. */
  getResume: (cvId?: string) => Promise<ResumeFile | null>;
};

const MAX_FIELDS = 80;
const FIELD_POLL_MS = 500;
const FIELD_MAX_POLLS = 10;
const LOAD_TIMEOUT_MS = 20_000;
const SUBMIT_SETTLE_MS = 1500;
const REFRESH_MS = 1500;

export class NativeApplyError extends Error {
  code: string;
  constructor(message: string, code = "APPLY_ERROR") {
    super(message);
    this.code = code;
  }
}

/** True inside the Tauri app (the embedded webview is only available there). */
export function isTauriApp(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// ---------------------------------------------------------------------------
// Script injection
// ---------------------------------------------------------------------------

const CORE_BODY = coreSource.replace(/^export /gm, "");

const CORE_EXPORTS = [
  "scanApplicationForm",
  "findApplyEntry",
  "findEasyApplyModal",
  "findEasyApplyAdvance",
  "detectApplyGate",
  "readSubmitOutcome",
  "applyFieldValue",
  "focusFieldElement",
  "clickElement",
  "attachFile",
  "verifyFill",
  "listOpenComboboxOptions",
  "clickComboboxOption",
  "openCombobox",
  "closeOpenComboboxMenus",
  "readNativeSelectOptions",
] as const;

const EASY_APPLY_STEPS = 8;

function issuesFromVerify(v: VerifyFillResult): ApplyFillIssue[] {
  const out: ApplyFillIssue[] = [];
  for (const field of v.mismatches) {
    out.push({ code: "fill-mismatch", message: `“${field}” didn't keep the value we set.`, field });
  }
  for (const field of v.requiredEmpty) {
    out.push({ code: "required-empty", message: `Required field “${field}” is still empty.`, field });
  }
  for (const field of v.unverified) {
    out.push({ code: "fill-unverified", message: `Couldn't verify “${field}” on the page.`, field });
  }
  for (const field of v.filesMissing) {
    out.push({ code: "file-missing", message: `No file attached to “${field}”.`, field });
  }
  return out;
}

type CoreFn = (typeof CORE_EXPORTS)[number];

/**
 * Build a self-contained script that runs one core function in the page and
 * returns `JSON.stringify({ ok, v | e })`. The core is evaluated once per page
 * load and cached on `window`.
 */
export function buildCallScript(fn: CoreFn, args: unknown[]): string {
  return (
    "(function(){try{" +
    "var px=window.__pxApply||(window.__pxApply=(function(){" +
    CORE_BODY +
    "\nreturn {" +
    CORE_EXPORTS.join(",") +
    "};})());" +
    `var v=px.${fn}.apply(null,${JSON.stringify(args)});` +
    "return JSON.stringify({ok:true,v:v===undefined?null:v});" +
    "}catch(e){return JSON.stringify({ok:false,e:String(e&&e.message||e)});}})()"
  );
}

/** Decode the host's reply: the script's string result, JSON-encoded once more. */
export function parseEvalResult<T>(raw: string): T {
  if (!raw) {
    throw new NativeApplyError("The page didn't respond (it may still be loading).", "NO_RESULT");
  }
  let inner: unknown;
  try {
    inner = JSON.parse(raw);
  } catch {
    throw new NativeApplyError("Unreadable response from the page.", "BAD_RESULT");
  }
  let parsed: { ok?: boolean; v?: T; e?: string };
  try {
    parsed = typeof inner === "string" ? JSON.parse(inner) : (inner as typeof parsed);
  } catch {
    throw new NativeApplyError("Unreadable response from the page.", "BAD_RESULT");
  }
  if (!parsed || parsed.ok !== true) {
    throw new NativeApplyError(parsed?.e || "The page script failed.", "SCRIPT_FAILED");
  }
  return parsed.v as T;
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

type Listener = (session: ApplySession) => void;

type PageLoad = { url: string; finished: boolean };

export function defaultNativeDeps(
  extras: Pick<NativeDeps, "getProfile" | "getResume">,
): NativeDeps {
  return {
    invoke: async (cmd, args) => {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke(cmd, args) as never;
    },
    listen: async (event, cb) => {
      const { listen } = await import("@tauri-apps/api/event");
      return listen(event, (e) => cb(e.payload as never));
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    ...extras,
  };
}

const sel = (index: number) => `[data-px-field="${Number(index)}"]`;

export function createNativeApply(deps: NativeDeps) {
  type State = {
    id: string;
    jobId: number | null;
    /** Role title for employer-facing CV filename. */
    role: string;
    url: string;
    pageUrl: string;
    title: string;
    status: ApplySession["status"];
    message: string | null;
    fields: ApplyField[];
    submitLabel: string | null;
    viewport: { w: number; h: number };
    submitResult: ApplySubmitResult | null;
    fillIssues: ApplyFillIssue[];
    /** Values we last wrote, keyed by fieldStableKey (survives rescan). */
    intended: Record<string, string>;
    /** Selector for LinkedIn Easy Apply modal when active. */
    easyRoot: string | null;
  };

  let counter = 0;
  /** Token of the webview this controller opened (guards against closing a newer one). */
  let viewToken: number | null = null;
  let s: State | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let finishedLoads = 0;
  let unlisten: (() => void) | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastPublished = "";
  const listeners = new Set<Listener>();

  function enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  }

  function need(): State {
    if (!s) throw new NativeApplyError("Apply session not found or expired", "APPLY_GONE");
    return s;
  }

  function toApplyField(f: ScannedField): ApplyField {
    return {
      index: f.index,
      kind: f.kind as ApplyField["kind"],
      label: f.label,
      name: f.name,
      required: f.required,
      value: f.value,
      options: f.options,
      combobox: f.combobox || undefined,
      // Files can be attached from the saved resume here; passwords never.
      unsupported: f.kind === "password",
      rect: f.rect,
    };
  }

  function publicState(st: State): ApplySession {
    return {
      id: st.id,
      jobId: st.jobId,
      url: st.url,
      pageUrl: st.pageUrl,
      title: st.title,
      status: st.status,
      message: st.message,
      fields: st.fields,
      submitLabel: st.submitLabel,
      viewport: st.viewport,
      capabilities: { screenshot: false, upload: true },
      visible: false,
      embedded: true,
      notice: null,
      submitResult: st.submitResult,
      fillIssues: st.fillIssues,
    };
  }

  async function runVerify(st: State) {
    try {
      const answers = intendedByIndex(st.fields, st.intended);
      const v = await evalCore<VerifyFillResult>("verifyFill", st.fields, answers, {
        onlyAttempted: true,
      });
      st.fillIssues = issuesFromVerify(v);
    } catch {
      /* keep previous issues */
    }
  }

  function remember(st: State, f: ApplyField, value: string) {
    st.intended[fieldStableKey(f)] = value;
  }

  async function evalCore<T>(fn: CoreFn, ...args: unknown[]): Promise<T> {
    const raw = await deps.invoke<string>("apply_eval", {
      script: buildCallScript(fn, args),
    });
    return parseEvalResult<T>(raw);
  }

  async function rescan(st: State): Promise<ScanResult> {
    const prevByKey = new Map(
      st.fields
        .filter((f) => f.combobox && f.options?.length)
        .map((f) => [fieldStableKey(f), f.options!] as const),
    );
    // Prefer the Easy Apply modal when present so job-page fields are ignored.
    let root: string | null = st.easyRoot;
    try {
      const modal = await evalCore<string | null>("findEasyApplyModal");
      if (modal) {
        root = modal;
        st.easyRoot = modal;
      } else if (st.easyRoot) {
        st.easyRoot = null;
        root = null;
      }
    } catch {
      /* keep prior root */
    }
    const scan = await evalCore<ScanResult>(
      "scanApplicationForm",
      MAX_FIELDS,
      root || undefined,
    );
    st.fields = scan.fields.map((raw) => {
      const f = toApplyField(raw);
      if (f.combobox && !(f.options && f.options.length)) {
        const cached = prevByKey.get(fieldStableKey(f));
        if (cached?.length) f.options = cached;
      }
      return f;
    });
    st.submitLabel = scan.submit;
    st.title = scan.title;
    st.pageUrl = scan.url;
    st.viewport = scan.viewport;
    return scan;
  }

  const fillable = (fields: ApplyField[]) =>
    fields.filter((f) => f.kind !== "file" && f.kind !== "password");

  async function waitForForm(st: State): Promise<boolean> {
    for (let i = 0; i < FIELD_MAX_POLLS; i++) {
      try {
        await rescan(st);
      } catch {
        /* page navigating */
      }
      if (fillable(st.fields).length >= 2) return true;
      await deps.sleep(FIELD_POLL_MS);
    }
    return fillable(st.fields).length >= 1;
  }

  /** Wait until another page load finishes (or the timeout passes). */
  async function waitForLoad(previous: number, timeoutMs = LOAD_TIMEOUT_MS) {
    const step = 100;
    for (let waited = 0; waited < timeoutMs; waited += step) {
      if (finishedLoads > previous) return;
      await deps.sleep(step);
    }
  }

  async function navigate(url: string) {
    const before = finishedLoads;
    await deps.invoke("apply_navigate", { url });
    await waitForLoad(before);
  }

  async function detectLoginGate(st: State): Promise<boolean> {
    try {
      const gate = await evalCore<{ needsLogin: boolean; reason: string | null }>("detectApplyGate");
      if (!gate?.needsLogin) return false;
      st.status = "no_form";
      st.message =
        gate.reason === "google"
          ? "Sign in with Google in the page (a sign-in window may open). Your session stays saved after you quit."
          : gate.reason === "linkedin"
            ? "Sign in to LinkedIn in the page (Google sign-in works here). Your session stays saved after you quit."
            : "Sign in on the page to continue. Your session stays saved after you quit.";
      return true;
    } catch {
      return false;
    }
  }

  async function reachForm(st: State) {
    if (await waitForForm(st)) return;
    if (await detectLoginGate(st)) return;

    type Entry = {
      frameSrc: string | null;
      href: string | null;
      hasControl: boolean;
      kind?: "easy_apply" | "company_site" | "apply" | null;
    };
    let entry: Entry = { frameSrc: null, href: null, hasControl: false, kind: null };
    try {
      entry = await evalCore<Entry>("findApplyEntry");
    } catch {
      /* ignore */
    }
    try {
      if (entry.kind === "easy_apply" && entry.hasControl) {
        await evalCore("clickElement", "[data-px-apply]");
        // Easy Apply opens a modal — wait for it, not a full navigation.
        for (let i = 0; i < FIELD_MAX_POLLS; i++) {
          await deps.sleep(FIELD_POLL_MS);
          try {
            const modal = await evalCore<string | null>("findEasyApplyModal");
            if (modal) {
              st.easyRoot = modal;
              break;
            }
          } catch {
            /* keep polling */
          }
        }
      } else if (entry.frameSrc && /^https?:/i.test(entry.frameSrc)) {
        await navigate(entry.frameSrc);
      } else if (entry.href && /^https?:/i.test(entry.href)) {
        await navigate(entry.href);
      } else if (entry.hasControl) {
        await evalCore("clickElement", "[data-px-apply]");
        await waitForLoad(finishedLoads, 3000);
      }
    } catch {
      /* fall through to the scan below */
    }

    if (await waitForForm(st)) return;
    if (await detectLoginGate(st)) return;

    st.status = "no_form";
    st.message =
      "Couldn't find the application form automatically. Sign in or click through in the page, or open the original posting.";
  }

  /** After filling a step, click Easy Apply Next/Review (never final Submit). */
  async function advanceEasyApply(st: State): Promise<boolean> {
    if (!st.easyRoot) return false;
    let advance: { kind: string | null; label: string | null } = { kind: null, label: null };
    try {
      advance = await evalCore("findEasyApplyAdvance");
    } catch {
      return false;
    }
    if (!advance.kind) return false;
    try {
      await evalCore("clickElement", "[data-px-easy-next]");
    } catch {
      return false;
    }
    await deps.sleep(FIELD_POLL_MS);
    await rescan(st);
    return true;
  }

  /**
   * Single-pass rediscovery used by the refresh timer after login / SPA updates.
   * Avoids the long waitForForm poll so the interval stays light.
   */
  async function rediscoverForm(st: State) {
    try {
      const modal = await evalCore<string | null>("findEasyApplyModal");
      if (modal) st.easyRoot = modal;
    } catch {
      /* ignore */
    }
    try {
      await rescan(st);
    } catch {
      return;
    }
    if (fillable(st.fields).length >= 1) {
      st.status = "ready";
      st.message = null;
      return;
    }
    if (await detectLoginGate(st)) return;

    type Entry = {
      frameSrc: string | null;
      href: string | null;
      hasControl: boolean;
      kind?: string | null;
    };
    let entry: Entry = { frameSrc: null, href: null, hasControl: false };
    try {
      entry = await evalCore<Entry>("findApplyEntry");
    } catch {
      return;
    }
    try {
      if (entry.kind === "easy_apply" && entry.hasControl) {
        await evalCore("clickElement", "[data-px-apply]");
        await deps.sleep(FIELD_POLL_MS);
        const modal = await evalCore<string | null>("findEasyApplyModal").catch(() => null);
        if (modal) st.easyRoot = modal;
        await rescan(st);
      } else if (entry.frameSrc && /^https?:/i.test(entry.frameSrc)) {
        await navigate(entry.frameSrc);
        await rescan(st);
      } else if (entry.href && /^https?:/i.test(entry.href)) {
        await navigate(entry.href);
        await rescan(st);
      } else if (entry.hasControl) {
        await evalCore("clickElement", "[data-px-apply]");
        await deps.sleep(FIELD_POLL_MS);
        await rescan(st);
      }
    } catch {
      return;
    }
    if (fillable(st.fields).length >= 1) {
      st.status = "ready";
      st.message = null;
    }
  }

  function emit(force = false) {
    if (!s) return;
    const state = publicState(s);
    const hash = JSON.stringify(state);
    if (!force && hash === lastPublished) return;
    lastPublished = hash;
    for (const cb of listeners) cb(state);
  }

  function stopTimers() {
    if (timer) clearInterval(timer);
    timer = null;
    unlisten?.();
    unlisten = null;
  }

  async function close(): Promise<boolean> {
    const had = s != null;
    s = null;
    stopTimers();
    try {
      await chain;
    } catch {
      /* ignore */
    }
    const token = viewToken;
    viewToken = null;
    if (token != null) await deps.invoke("apply_close", { token }).catch(() => {});
    return had;
  }

  async function start(p: {
    jobId?: number | null;
    url: string;
    role?: string;
    bounds: NativeBounds;
  }): Promise<ApplySession> {
    let url: string;
    try {
      url = assertHttpUrl(p.url);
    } catch (err) {
      throw new NativeApplyError(
        err instanceof Error ? err.message : String(err),
        "BAD_URL",
      );
    }

    // Reuse the embedded webview across Focused Apply job switches so the
    // stage doesn't tear down / resize; just navigate to the next URL.
    const reuse = viewToken != null;
    if (reuse) {
      s = null;
      if (timer) clearInterval(timer);
      timer = null;
      try {
        await chain;
      } catch {
        /* ignore */
      }
      unlisten?.();
      unlisten = null;
    } else {
      await close();
      finishedLoads = 0;
    }
    lastPublished = "";

    const st: State = {
      id: `native-${++counter}`,
      jobId: p.jobId ?? null,
      role: String(p.role ?? "").trim(),
      url,
      pageUrl: url,
      title: "",
      status: "loading",
      message: null,
      fields: [],
      submitLabel: null,
      viewport: { w: 1280, h: 720 },
      easyRoot: null,
      submitResult: null,
      fillIssues: [],
      intended: {},
    };
    s = st;

    unlisten = await deps.listen<PageLoad>("apply://page-load", (ev) => {
      if (!ev?.finished) return;
      finishedLoads += 1;
      // Pick up whatever the user navigated to or filled in themselves.
      if (s === st) void refresh().catch(() => {});
    });

    try {
      if (reuse) {
        await deps.invoke("apply_set_bounds", { bounds: p.bounds }).catch(() => {});
        await navigate(url);
      } else {
        viewToken = await deps.invoke<number>("apply_open", { url, bounds: p.bounds });
      }
    } catch (err) {
      if (s === st) s = null;
      stopTimers();
      if (!reuse) {
        const token = viewToken;
        viewToken = null;
        if (token != null) await deps.invoke("apply_close", { token }).catch(() => {});
      }
      throw new NativeApplyError(
        typeof err === "string" ? err : err instanceof Error ? err.message : String(err),
        "APPLY_START_FAILED",
      );
    }
    if (s !== st) {
      // Closed (e.g. the panel unmounted) while the view was opening.
      if (!reuse) {
        const token = viewToken;
        viewToken = null;
        if (token != null) await deps.invoke("apply_close", { token }).catch(() => {});
      }
      throw new NativeApplyError("Apply session was closed", "APPLY_GONE");
    }

    try {
      await enqueue(async () => {
        if (!reuse) await waitForLoad(0);
        await reachForm(st);
        if (st.status === "loading") st.status = "ready";
      });
    } catch (err) {
      await close();
      throw new NativeApplyError(
        err instanceof Error ? err.message : String(err),
        "APPLY_START_FAILED",
      );
    }

    // Keep the field list in sync with edits made directly in the page.
    timer = setInterval(() => {
      void refresh().catch(() => {});
    }, REFRESH_MS);

    return publicState(st);
  }

  /** True when rail already shows success (skip re-classifying a vanished form). */
  function submitAlreadySettled(st: State): boolean {
    if (st.status === "submitted") return true;
    const outcome = st.submitResult?.outcome;
    return outcome === "submitted" || outcome === "unconfirmed";
  }

  /**
   * If a ready form disappears (typical after the user submits in the webview),
   * classify the page outcome so the rail can show SuccessCard.
   */
  async function detectPageSubmit(st: State, beforeUrl: string, hadForm: boolean) {
    if (!hadForm || submitAlreadySettled(st)) return;
    if (st.submitLabel || st.fields.length > 0) return;
    let outcome: SubmitOutcome;
    try {
      outcome = await evalCore<SubmitOutcome>("readSubmitOutcome");
    } catch {
      outcome = { url: st.pageUrl || beforeUrl, text: "", invalid: [] };
    }
    const result = classifySubmitOutcome({ before: beforeUrl, outcome });
    if (result.outcome === "blocked") return;
    st.submitResult = result;
    if (result.outcome === "submitted") st.status = "submitted";
  }

  /** Re-scan the page unless an operation is in flight. */
  let refreshing = false;
  async function refresh(): Promise<ApplySession> {
    const st = need();
    if (refreshing) return publicState(st);
    refreshing = true;
    try {
      return await enqueue(async () => {
        if (s !== st) return publicState(st);
        try {
          const hadForm =
            st.status === "ready" && Boolean(st.submitLabel || st.fields.length > 0);
          const beforeUrl = st.pageUrl;
          await rescan(st);
          if (st.status === "no_form") {
            if (fillable(st.fields).length >= 1) {
              st.status = "ready";
              st.message = null;
            } else {
              // After sign-in, try one lightweight rediscovery (no long poll).
              await rediscoverForm(st);
            }
          }
          await detectPageSubmit(st, beforeUrl, hadForm);
        } catch {
          /* keep last known fields */
        }
        emit();
        return publicState(st);
      });
    } finally {
      refreshing = false;
    }
  }

  function fieldAt(st: State, index: number): ApplyField {
    const f = st.fields.find((x) => x.index === Number(index));
    if (!f) throw new NativeApplyError("Unknown field", "BAD_FIELD");
    return f;
  }

  /** Open a combobox (or empty select) and cache visible option labels on the field. */
  async function listFieldOptions(index: number): Promise<ApplySession> {
    const st = need();
    return enqueue(async () => {
      const f = fieldAt(st, index);
      if (f.kind !== "select" && f.kind !== "radio") {
        throw new NativeApplyError("That field isn't a dropdown", "BAD_FIELD");
      }
      if (f.options?.length && !f.combobox) return publicState(st);

      // Native <select>: read options from the element itself.
      const native = await evalCore<{ value: string; label: string }[]>(
        "readNativeSelectOptions",
        sel(index),
      ).catch(() => [] as { value: string; label: string }[]);
      if (native.length) {
        f.options = native;
        f.combobox = false;
        emit();
        return publicState(st);
      }

      if (f.combobox || !f.options?.length) {
        // Close any leftover country/phone menus before opening this field.
        await evalCore("closeOpenComboboxMenus").catch(() => {});
        await deps.sleep(60);
        const opened = await evalCore<boolean>("openCombobox", sel(index));
        if (!opened) {
          throw new NativeApplyError(`Couldn't open “${f.label || "field"}”.`, "FILL_FAILED");
        }
        let labels: string[] = [];
        for (let i = 0; i < 10; i++) {
          await deps.sleep(80 + i * 40);
          // Scope to this field so other listboxes aren't mixed in.
          labels = await evalCore<string[]>("listOpenComboboxOptions", sel(index));
          if (labels.length) break;
        }
        if (labels.length) {
          f.options = labels.map((label) => ({ value: label, label }));
        }
        await evalCore("closeOpenComboboxMenus").catch(() => {});
      }
      emit();
      return publicState(st);
    });
  }

  async function applyCombobox(f: ApplyField, value: string) {
    await evalCore("closeOpenComboboxMenus").catch(() => {});
    await deps.sleep(40);
    const opened = await evalCore<boolean>("openCombobox", sel(f.index));
    if (!opened) throw new NativeApplyError(`Couldn't open “${f.label || "field"}”.`, "FILL_FAILED");
    // Type to filter without Enter (Enter can submit).
    await deps.invoke("apply_eval", {
      script: buildCallScript("focusFieldElement", [sel(f.index)]),
    }).catch(() => {});
    // Clear then type via page script to avoid host keyboard focus issues.
    await evalCore("applyFieldValue", sel(f.index), "text", "");
    if (value) {
      const typed = value.slice(0, 80);
      await evalCore("applyFieldValue", sel(f.index), "text", typed);
      await deps.sleep(120);
    }
    const options = await evalCore<string[]>("listOpenComboboxOptions", sel(f.index));
    const pick = pickComboboxOption(options, value);
    if (pick < 0) {
      await evalCore("clickElement", "body").catch(() => {});
      throw new NativeApplyError(
        `No safe match for “${value}” in “${f.label || "field"}”.`,
        "BAD_OPTION",
      );
    }
    const clicked = await evalCore<boolean>("clickComboboxOption", pick);
    if (!clicked) {
      throw new NativeApplyError(`Couldn't select “${value}”.`, "FILL_FAILED");
    }
    await deps.sleep(80);
  }

  async function applyValue(st: State, f: ApplyField, value: string | boolean) {
    if (f.kind === "password") {
      throw new NativeApplyError("Password fields can't be filled here.", "UNSUPPORTED");
    }
    if (f.kind === "file") {
      throw new NativeApplyError("Use Upload resume for file fields.", "UNSUPPORTED");
    }
    // react-select and other menus: no native <option> list (or flagged combobox).
    if (f.kind === "select" && (f.combobox || !(f.options && f.options.length))) {
      await applyCombobox(f, String(value ?? ""));
      remember(st, f, String(value ?? ""));
      return;
    }
    if (
      (f.kind === "select" || f.kind === "radio") &&
      f.options?.length &&
      !f.options.some(
        (o) =>
          o.value === String(value ?? "") ||
          o.label === String(value ?? "") ||
          o.label.toLowerCase() === String(value ?? "").toLowerCase(),
      )
    ) {
      throw new NativeApplyError("That option isn't available", "BAD_OPTION");
    }
    let write: string | boolean = value;
    if ((f.kind === "select" || f.kind === "radio") && f.options?.length) {
      const raw = String(value ?? "");
      const hit =
        f.options.find((o) => o.value === raw) ||
        f.options.find((o) => o.label === raw) ||
        f.options.find((o) => o.label.toLowerCase() === raw.toLowerCase());
      if (hit) write = hit.value;
    }
    const res = await evalCore<{ ok: boolean; reason?: string }>(
      "applyFieldValue",
      sel(f.index),
      f.kind,
      write,
    );
    if (!res.ok) {
      throw new NativeApplyError(
        `Couldn't fill “${f.label || f.name || "field"}”${res.reason ? ` (${res.reason})` : ""}.`,
        "FILL_FAILED",
      );
    }
    remember(st, f, String(write ?? ""));
  }

  async function setField(index: number, value: string | boolean): Promise<ApplySession> {
    const st = need();
    return enqueue(async () => {
      await applyValue(st, fieldAt(st, index), value);
      await rescan(st);
      await runVerify(st);
      emit();
      return publicState(st);
    });
  }

  async function focusField(index: number): Promise<ApplySession> {
    const st = need();
    return enqueue(async () => {
      fieldAt(st, index);
      await evalCore("focusFieldElement", sel(index));
      await rescan(st);
      emit();
      return publicState(st);
    });
  }

  /** Fill one Easy Apply / ATS step from the profile. Returns how many fields were set. */
  async function fillCurrentStep(
    st: State,
    profile: Record<string, string>,
  ): Promise<{ filled: number; failed: string[] }> {
    let filled = 0;
    const failed: string[] = [];
    const targets = st.fields
      .filter((f) => !f.value && f.kind !== "file" && f.kind !== "password")
      .map((f) => ({
        key: fieldStableKey(f),
        index: f.index,
        kind: f.kind,
        label: f.label,
        name: f.name,
        options: f.options,
        combobox: f.combobox,
        value: f.value,
        required: f.required,
      }));
    for (const t of targets) {
      const v = matchProfileValue(t, profile);
      if (!v) continue;
      const live =
        st.fields.find((f) => fieldStableKey(f) === t.key) ||
        st.fields.find((f) => f.index === t.index) ||
        (t as ApplyField);
      try {
        await applyValue(st, live, v);
        filled += 1;
      } catch (err) {
        failed.push(t.label || t.name || String(t.index));
        st.fillIssues = [
          ...(st.fillIssues || []),
          {
            code: "fill-unverified",
            message: `Couldn't set “${t.label || t.name || t.index}”: ${
              err instanceof Error ? err.message : String(err)
            }`,
            field: t.label || undefined,
          },
        ];
      }
    }
    return { filled, failed };
  }

  /** Fill empty text-like fields from the saved profile. Never overwrites.
   *  For LinkedIn Easy Apply, advances Next/Review after each step (not Submit). */
  async function fillFromProfile(): Promise<ApplySession & { filled: number }> {
    const st = need();
    const profile = (await deps.getProfile()) as Record<string, string>;
    return enqueue(async () => {
      let filled = 0;
      const failed: string[] = [];
      for (let step = 0; step < EASY_APPLY_STEPS; step++) {
        const round = await fillCurrentStep(st, profile);
        filled += round.filled;
        failed.push(...round.failed);
        await rescan(st);
        const advanced = await advanceEasyApply(st);
        if (!advanced) break;
      }
      await rescan(st);
      await runVerify(st);
      if (failed.length && !st.fillIssues.length) {
        st.fillIssues = failed.map((field) => ({
          code: "fill-unverified" as const,
          message: `Couldn't set “${field}”.`,
          field,
        }));
      }
      emit();
      return { ...publicState(st), filled };
    });
  }

  /** Attach the saved resume to a file field. */
  async function uploadResume(index: number, cvId?: string): Promise<ApplySession> {
    const st = need();
    const resume = await deps.getResume(cvId);
    if (!resume) {
      throw new NativeApplyError(
        "No CV is set. Add one in Profile first.",
        "NO_RESUME",
      );
    }
    const profile = await deps.getProfile();
    const fullName = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    const extMatch = String(resume.name).match(/(\.[A-Za-z0-9]{1,8})$/);
    const uploadName = cvUploadName({
      fullName,
      ext: extMatch?.[1] || ".pdf",
    });
    return enqueue(async () => {
      const f = fieldAt(st, index);
      if (f.kind !== "file") {
        throw new NativeApplyError("That isn't a file field", "BAD_FIELD");
      }
      if (!isResumeLabel(f.label || f.name)) {
        throw new NativeApplyError(
          "That upload doesn't look like a résumé/CV field. Attach the file in the page instead.",
          "NOT_RESUME",
        );
      }
      const res = await evalCore<{ ok: boolean; reason?: string; method?: string }>(
        "attachFile",
        sel(index),
        uploadName,
        resume.mime,
        resume.base64,
      );
      if (!res.ok) {
        throw new NativeApplyError(
          `The page didn't accept the file${res.reason ? ` (${res.reason})` : ""}. Attach it in the page instead.`,
          "UPLOAD_FAILED",
        );
      }
      remember(st, f, uploadName);
      await deps.sleep(400);
      await rescan(st);
      const after =
        st.fields.find((x) => fieldStableKey(x) === fieldStableKey(f)) ||
        st.fields.find((x) => x.index === index);
      if (!after?.value) {
        throw new NativeApplyError(
          "The page didn't keep the file. Attach it in the page instead.",
          "UPLOAD_FAILED",
        );
      }
      await runVerify(st);
      emit();
      return publicState(st);
    });
  }

  /**
   * Click the submit control. Requires `confirm === true`.
   */
  async function submit(opts: { confirm?: boolean; force?: boolean } = {}): Promise<ApplySession> {
    if (opts.confirm !== true) {
      throw new NativeApplyError("Submitting requires explicit confirmation", "CONFIRM_REQUIRED");
    }
    const st = need();
    return enqueue(async () => {
      await rescan(st);
      if (!st.submitLabel) {
        throw new NativeApplyError("Couldn't find a submit button on this page", "NO_SUBMIT");
      }
      const missing = st.fields
        .filter((f) => f.required && !f.value)
        .map((f) => f.label || f.name || "field");
      if (missing.length && !opts.force) {
        st.submitResult = {
          outcome: "blocked",
          message: `Fill the required fields first: ${missing.slice(0, 6).join(", ")}`,
          missing,
        };
        emit();
        return publicState(st);
      }
      const before = st.pageUrl;
      await evalCore("clickElement", "[data-px-submit]");
      await deps.sleep(SUBMIT_SETTLE_MS);
      let outcome: SubmitOutcome;
      try {
        outcome = await evalCore<SubmitOutcome>("readSubmitOutcome");
      } catch {
        outcome = { url: before, text: "", invalid: [] };
      }
      st.submitResult = classifySubmitOutcome({ before, outcome });
      if (st.submitResult.outcome === "submitted") st.status = "submitted";
      try {
        await rescan(st);
      } catch {
        /* page navigated away */
      }
      emit(true);
      return publicState(st);
    });
  }

  return {
    start,
    close,
    refresh,
    setField,
    focusField,
    fillFromProfile,
    uploadResume,
    listFieldOptions,
    submit,
    subscribe(cb: Listener) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    setBounds: (bounds: NativeBounds) => deps.invoke("apply_set_bounds", { bounds }),
    setVisible: (visible: boolean) => deps.invoke("apply_set_visible", { visible }),
    hasSession: () => s != null,
  };
}

export type NativeApply = ReturnType<typeof createNativeApply>;
