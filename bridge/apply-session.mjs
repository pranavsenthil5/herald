/**
 * Apply sessions for Herald.
 *
 * Opens a job's application URL in an anonymous Obscura CDP page, finds the
 * application form, and lets the UI fill it field by field. Nothing is ever
 * submitted without an explicit `confirm: true` from the caller.
 *
 * Rendering: screenshots (`Page.captureScreenshot`) need a render-enabled
 * Obscura build. Without one the session still works in "fields" mode — the
 * panel shows the extracted fields as a native form and values are applied
 * through DOM/keyboard events. `capabilities.screenshot` tells the UI which.
 */

import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  startSession as defaultStartSession,
  stopSession as defaultStopSession,
  getSession as defaultGetSession,
  openPage as defaultOpenPage,
} from "./obscura-browser.mjs";
import { getProfile as defaultGetProfile } from "./profile.mjs";
import { readCv as defaultReadCv } from "./cvs.mjs";
import { launchVisiblePage as defaultLaunchVisible } from "./visible-browser.mjs";

export const APPLY_IDLE_MS = 10 * 60 * 1000;
const NAVIGATE_TIMEOUT_MS = 20_000;
const FIELD_POLL_MS = 500;
const FIELD_MAX_POLLS = 10;
const MAX_FIELDS = 80;
const MAX_TEXT_LEN = 20_000;
const SUBMIT_SETTLE_MS = 1500;

import {
  ApplyError,
  scanApplicationForm,
  findApplyEntry,
  findEasyApplyModal,
  detectApplyGate,
  readSubmitOutcome,
  assertHttpUrl,
  matchProfileValue,
  classifySubmitOutcome,
  pickComboboxOption,
  isResumeLabel,
  verifyFill,
  listOpenComboboxOptions,
  clickComboboxOption,
  openCombobox,
  closeOpenComboboxMenus,
  fieldStableKey,
  intendedByIndex,
} from "../shared/apply-core.mjs";
import { cvUploadName } from "../shared/cv-upload-name.mjs";
import { getDb } from "./db.mjs";

// Re-exported so existing importers (server, tests) keep working.
export {
  ApplyError,
  scanApplicationForm,
  findApplyEntry,
  readSubmitOutcome,
  assertHttpUrl,
  matchProfileValue,
  classifySubmitOutcome,
  pickComboboxOption,
  isResumeLabel,
  verifyFill,
  fieldStableKey,
  intendedByIndex,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Manager
// ---------------------------------------------------------------------------

/**
 * @typedef {object} ApplyDeps
 * @property {Function} [startSession]
 * @property {Function} [stopSession]
 * @property {Function} [getSession]
 * @property {Function} [openPage]
 * @property {Function} [launchVisible]
 * @property {() => Record<string,string>} [getProfile]
 * @property {(cvId?: string) => Promise<{ name: string, mime: string, base64: string } | null>} [getResume]
 * @property {number} [idleMs]
 * @property {(ms:number)=>Promise<void>} [sleep]
 */

/** @param {ApplyDeps} [deps] */
export function createApplyManager(deps = {}) {
  const d = {
    startSession: defaultStartSession,
    stopSession: defaultStopSession,
    getSession: defaultGetSession,
    openPage: defaultOpenPage,
    launchVisible: defaultLaunchVisible,
    getProfile: defaultGetProfile,
    getResume: async (cvId) => {
      try {
        const cv = await defaultReadCv(cvId);
        return cv ? { name: cv.name, mime: cv.mime, base64: cv.base64 } : null;
      } catch {
        return null;
      }
    },
    idleMs: APPLY_IDLE_MS,
    sleep,
    ...deps,
  };

  function issuesFromVerify(v) {
    const out = [];
    for (const field of v.mismatches || []) {
      out.push({ code: "fill-mismatch", message: `"${field}" didn't keep the value we set.`, field });
    }
    for (const field of v.requiredEmpty || []) {
      out.push({ code: "required-empty", message: `Required field "${field}" is still empty.`, field });
    }
    for (const field of v.unverified || []) {
      out.push({ code: "fill-unverified", message: `Couldn't verify "${field}" on the page.`, field });
    }
    for (const field of v.filesMissing || []) {
      out.push({ code: "file-missing", message: `No file attached to "${field}".`, field });
    }
    return out;
  }

  async function runVerify(s) {
    try {
      const answers = intendedByIndex(s.fields, s.intended || {});
      const v = await s.page.evaluate(verifyFill, s.fields, answers, { onlyAttempted: true });
      s.fillIssues = issuesFromVerify(v);
    } catch {
      /* keep previous */
    }
  }

  function remember(s, f, value) {
    if (!s.intended) s.intended = {};
    s.intended[fieldStableKey(f)] = String(value ?? "");
  }

  /** @type {Map<string, any>} */
  const sessions = new Map();

  /**
   * Shared headed Chrome window. Kept across job switches so Focused Apply
   * can `page.goto` the next URL without relaunching (and resizing) Chrome.
   * @type {null | {
   *   page: import('puppeteer-core').Page,
   *   close: () => Promise<void>,
   *   dead: boolean,
   * }}
   */
  let chromeLive = null;
  /** Session id currently bound to `chromeLive` (user closing the window ends it). */
  let chromeOwnerId = null;

  function get(id) {
    const s = sessions.get(id);
    if (!s) throw new ApplyError("Apply session not found or expired", 404, "APPLY_GONE");
    return s;
  }

  async function discardChrome() {
    const handle = chromeLive;
    chromeLive = null;
    chromeOwnerId = null;
    if (handle && !handle.dead) await handle.close().catch(() => {});
  }

  /** Open or reuse the visible Chrome window. */
  async function acquireChrome(placement) {
    if (chromeLive && !chromeLive.dead) {
      return { page: chromeLive.page, close: async () => discardChrome(), engine: "chrome" };
    }
    const launched = await d.launchVisible({ placement });
    const live = { page: launched.page, close: launched.close, dead: false };
    chromeLive = live;
    launched.onClosed(() => {
      live.dead = true;
      if (chromeLive === live) chromeLive = null;
      const owner = chromeOwnerId;
      chromeOwnerId = null;
      if (owner) void close(owner).catch(() => {});
    });
    return { page: live.page, close: async () => discardChrome(), engine: "chrome" };
  }

  function touch(s) {
    s.lastActivity = Date.now();
    clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      void close(s.id).catch(() => {});
    }, d.idleMs);
    s.timer.unref?.();
  }

  /** Serialize page operations per session. */
  function enqueue(s, fn) {
    const run = s.chain.then(() => fn());
    s.chain = run.catch(() => {});
    return run;
  }

  function publicState(s) {
    return {
      id: s.id,
      jobId: s.jobId,
      url: s.url,
      pageUrl: s.pageUrl,
      title: s.title,
      status: s.status,
      message: s.message || null,
      fields: s.fields,
      submitLabel: s.submitLabel,
      viewport: s.viewport,
      capabilities: { screenshot: s.screenshot, upload: true },
      visible: s.engine === "chrome",
      notice: s.notice || null,
      submitResult: s.submitResult || null,
      fillIssues: s.fillIssues || [],
    };
  }

  async function rescan(s) {
    const prevByKey = new Map(
      (s.fields || [])
        .filter((f) => f.combobox && f.options?.length)
        .map((f) => [fieldStableKey(f), f.options]),
    );
    let root = s.easyRoot || undefined;
    try {
      const modal = await s.page.evaluate(findEasyApplyModal);
      if (modal) {
        s.easyRoot = modal;
        root = modal;
      } else {
        s.easyRoot = null;
        root = undefined;
      }
    } catch {
      /* keep prior */
    }
    const scan = await s.page.evaluate(scanApplicationForm, MAX_FIELDS, root);
    s.fields = scan.fields.map((f) => {
      const next = {
        ...f,
        // Bridge can attach résumé files; passwords stay unsupported.
        unsupported: f.kind === "password" ? true : f.kind === "file" ? false : f.unsupported,
      };
      if (next.combobox && !(next.options && next.options.length)) {
        const cached = prevByKey.get(fieldStableKey(next));
        if (cached?.length) next.options = cached;
      }
      return next;
    });
    s.submitLabel = scan.submit;
    s.title = scan.title;
    s.pageUrl = scan.url;
    s.viewport = scan.viewport;
    return scan;
  }

  const fillable = (fields) => fields.filter((f) => f.kind !== "file" && f.kind !== "password");

  async function waitForForm(s) {
    for (let i = 0; i < FIELD_MAX_POLLS; i++) {
      try {
        await rescan(s);
      } catch {
        /* page navigating */
      }
      if (fillable(s.fields).length >= 2) return true;
      await d.sleep(FIELD_POLL_MS);
    }
    return fillable(s.fields).length >= 1;
  }

  async function probeScreenshot(s) {
    try {
      await s.page.screenshot({ type: "jpeg", quality: 40, encoding: "base64" });
      s.screenshot = true;
    } catch {
      s.screenshot = false;
    }
  }

  async function gotoUrl(s, url) {
    await s.page.goto(url, { waitUntil: "domcontentloaded", timeout: NAVIGATE_TIMEOUT_MS });
  }

  async function detectLoginGate(s) {
    try {
      const gate = await s.page.evaluate(detectApplyGate);
      if (!gate?.needsLogin) return false;
      s.status = "no_form";
      s.message =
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

  async function reachForm(s) {
    try {
      await gotoUrl(s, s.url);
    } catch (err) {
      s.status = "error";
      s.message = `Couldn't open the application page: ${err?.message || err}`;
      return;
    }
    if (await waitForForm(s)) return;
    if (await detectLoginGate(s)) return;

    // No form yet: Easy Apply, company site, embedded ATS, or Apply control.
    let entry = { frameSrc: null, href: null, hasControl: false, kind: null };
    try {
      entry = await s.page.evaluate(findApplyEntry);
    } catch {
      /* ignore */
    }
    try {
      if (entry.kind === "easy_apply" && entry.hasControl) {
        await s.page.evaluate(() => document.querySelector("[data-px-apply]")?.click());
        for (let i = 0; i < FIELD_MAX_POLLS; i++) {
          await sleep(FIELD_POLL_MS);
          try {
            const modal = await s.page.evaluate(findEasyApplyModal);
            if (modal) {
              s.easyRoot = modal;
              break;
            }
          } catch {
            /* keep polling */
          }
        }
      } else if (entry.frameSrc && /^https?:/i.test(entry.frameSrc)) {
        await gotoUrl(s, entry.frameSrc);
      } else if (entry.href && /^https?:/i.test(entry.href)) {
        await gotoUrl(s, entry.href);
      } else if (entry.hasControl) {
        await s.page.evaluate(() => document.querySelector("[data-px-apply]")?.click());
      }
    } catch {
      /* fall through to the scan below */
    }
    if (await waitForForm(s)) return;
    if (await detectLoginGate(s)) return;

    s.status = "no_form";
    s.message =
      "Couldn't find the application form automatically. Sign in or click through in the page, or open the original posting.";
  }

  let startLock = Promise.resolve();

  /**
   * Start (or replace) the apply session for a job. Starts are serialized so a
   * quick re-open (or a double mount in dev) replaces rather than collides.
   * `visible` opens a real browser window (placed per `placement`); it falls
   * back to the hidden Obscura page when no browser can be launched.
   * @param {{ jobId?: number, url: string, visible?: boolean, placement?: object | null }} p
   */
  function start(p) {
    const run = startLock.then(() => doStart(p));
    startLock = run.catch(() => {});
    return run;
  }

  /** Open the hidden Obscura page (shared single CDP session). */
  async function openHidden() {
    if (d.getSession()) {
      throw new ApplyError(
        "The browser is busy (a verification may be running). Try again in a moment.",
        409,
        "APPLY_BUSY",
      );
    }
    try {
      await d.startSession({ stealth: true });
    } catch (err) {
      if (/already running/i.test(err?.message || "")) {
        throw new ApplyError("The browser is busy. Try again in a moment.", 409, "APPLY_BUSY");
      }
      throw new ApplyError(err?.message || String(err), 500, "APPLY_START_FAILED");
    }
    try {
      const handle = await d.openPage();
      return { ...handle, engine: "obscura" };
    } catch (err) {
      await d.stopSession().catch(() => {});
      throw new ApplyError(err?.message || String(err), 500, "APPLY_START_FAILED");
    }
  }

  async function doStart({ jobId, url, visible = false, placement = null }) {
    const safeUrl = assertHttpUrl(url);
    // One apply session at a time. Keep the Chrome window when we're about to
    // open another visible session (next job in Focused Apply).
    for (const id of [...sessions.keys()]) {
      await close(id, { retainChrome: visible });
    }

    let handle = null;
    let notice = null;
    if (visible) {
      try {
        handle = await acquireChrome(placement);
      } catch (err) {
        notice = `${err?.message || err} Using the hidden browser instead.`;
      }
    }
    if (!handle) {
      // Leaving visible mode (or Chrome failed): drop any retained window.
      await discardChrome();
      handle = await openHidden();
    }

    const s = {
      id: randomUUID(),
      jobId: jobId ?? null,
      url: safeUrl,
      pageUrl: safeUrl,
      title: "",
      engine: handle.engine,
      notice,
      page: handle.page,
      closePage: handle.close,
      status: "loading",
      message: null,
      easyRoot: null,
      fields: [],
      submitLabel: null,
      viewport: { w: 1280, h: 720 },
      screenshot: false,
      submitResult: null,
      fillIssues: [],
      intended: {},
      chain: Promise.resolve(),
      lastActivity: Date.now(),
      timer: null,
    };
    sessions.set(s.id, s);
    touch(s);
    if (s.engine === "chrome") {
      chromeOwnerId = s.id;
    } else {
      // Hidden Obscura: user can't close a window; nothing to bind.
      handle.onClosed?.(() => {
        void close(s.id).catch(() => {});
      });
    }

    try {
      await enqueue(s, async () => {
        await reachForm(s);
        if (s.status === "loading") s.status = "ready";
        if (s.engine === "chrome") {
          // The real window is the view; no screenshot preview needed.
          s.screenshot = false;
          try {
            await s.page.bringToFront();
          } catch {
            /* best effort */
          }
        } else {
          await probeScreenshot(s);
        }
      });
    } catch (err) {
      await close(s.id);
      throw new ApplyError(err?.message || String(err), 500, "APPLY_START_FAILED");
    }
    return publicState(s);
  }

  function state(id) {
    return publicState(get(id));
  }

  /** True when rail already shows success (skip re-classifying a vanished form). */
  function submitAlreadySettled(s) {
    if (s.status === "submitted") return true;
    const outcome = s.submitResult?.outcome;
    return outcome === "submitted" || outcome === "unconfirmed";
  }

  /**
   * If a ready form disappears (typical after the user submits in the page),
   * classify the page outcome so the rail can show SuccessCard.
   */
  async function detectPageSubmit(s, beforeUrl, hadForm) {
    if (!hadForm || submitAlreadySettled(s)) return;
    if (s.submitLabel || (s.fields && s.fields.length > 0)) return;
    let outcome;
    try {
      outcome = await s.page.evaluate(readSubmitOutcome);
    } catch {
      outcome = { url: s.pageUrl || beforeUrl, text: "", invalid: [] };
    }
    const result = classifySubmitOutcome({ before: beforeUrl, outcome });
    if (result.outcome === "blocked") return;
    s.submitResult = result;
    if (result.outcome === "submitted") s.status = "submitted";
  }

  /** Sync read for the stream loop; re-scans only when asked. */
  async function refresh(id) {
    const s = get(id);
    return enqueue(s, async () => {
      try {
        const hadForm =
          s.status === "ready" && Boolean(s.submitLabel || (s.fields && s.fields.length > 0));
        const beforeUrl = s.pageUrl;
        await rescan(s);
        await detectPageSubmit(s, beforeUrl, hadForm);
      } catch {
        /* keep last known fields */
      }
      return publicState(s);
    });
  }

  /** @returns {Promise<{ frame: string, width: number, height: number } | null>} */
  async function frame(id) {
    const s = get(id);
    if (!s.screenshot) return null;
    return enqueue(s, async () => {
      try {
        const frame = await s.page.screenshot({ type: "jpeg", quality: 60, encoding: "base64" });
        return { frame: String(frame), width: s.viewport.w, height: s.viewport.h };
      } catch {
        return null;
      }
    });
  }

  function fieldAt(s, index) {
    const f = s.fields.find((x) => x.index === Number(index));
    if (!f) throw new ApplyError("Unknown field", 400);
    return f;
  }

  const sel = (index) => `[data-px-field="${Number(index)}"]`;

  async function applyCombobox(s, f, value) {
    const page = s.page;
    const selector = sel(f.index);
    await page.evaluate(closeOpenComboboxMenus).catch(() => {});
    await d.sleep(40);
    const opened = await page.evaluate(openCombobox, selector);
    if (!opened) throw new ApplyError(`Couldn't open "${f.label || "field"}"`, 400);
    const text = String(value ?? "").slice(0, 80);
    await page.evaluate(
      (q) => {
        const el = document.querySelector(q);
        if (!el) return;
        el.focus();
        if ("value" in el) el.value = "";
        el.dispatchEvent(new Event("input", { bubbles: true }));
      },
      selector,
    );
    if (text) {
      try {
        await page.type(selector, text, { delay: 15 });
      } catch {
        await page.keyboard.type(text);
      }
    }
    await d.sleep(120);
    const options = await page.evaluate(listOpenComboboxOptions, selector);
    const pick = pickComboboxOption(options, String(value ?? ""));
    if (pick < 0) {
      await page.evaluate(closeOpenComboboxMenus).catch(() => {});
      throw new ApplyError(`No safe match for "${value}" in "${f.label || "field"}"`, 400);
    }
    const clicked = await page.evaluate(clickComboboxOption, pick);
    if (!clicked) throw new ApplyError(`Couldn't select "${value}"`, 400);
    await d.sleep(80);
  }

  async function applyValue(s, f, value) {
    const page = s.page;
    const selector = sel(f.index);
    if (!s.intended) s.intended = {};
    switch (f.kind) {
      case "file":
        throw new ApplyError("Use upload for file fields.", 400);
      case "password":
        throw new ApplyError("Password fields can't be filled here.", 400);
      case "select": {
        if (f.combobox || !(f.options && f.options.length)) {
          await applyCombobox(s, f, String(value ?? ""));
          remember(s, f, String(value ?? ""));
          return;
        }
        const want = String(value ?? "");
        const hit =
          f.options?.find((o) => o.value === want) ||
          f.options?.find((o) => o.label === want) ||
          f.options?.find((o) => o.label.toLowerCase() === want.toLowerCase());
        if (!hit && f.options?.length) {
          throw new ApplyError("That option isn't available", 400);
        }
        await page.select(selector, hit ? hit.value : want);
        remember(s, f, hit ? hit.value : want);
        return;
      }
      case "checkbox": {
        const want = value === true || value === "true";
        await page.evaluate(
          (q, w) => {
            const el = document.querySelector(q);
            if (el && Boolean(el.checked) !== w) el.click();
          },
          selector,
          want,
        );
        remember(s, f, want ? "true" : "false");
        return;
      }
      case "radio": {
        const want = String(value ?? "");
        const hit =
          f.options?.find((o) => o.value === want) ||
          f.options?.find((o) => o.label === want) ||
          f.options?.find((o) => o.label.toLowerCase() === want.toLowerCase());
        if (!hit && f.options?.length) {
          throw new ApplyError("That option isn't available", 400);
        }
        const write = hit ? hit.value : want;
        // Prefer applyFieldValue so label/case matching stays in one place.
        const res = await page.evaluate(
          (q, w) => {
            const els = Array.from(document.querySelectorAll(q));
            if (!els.length) return { ok: false, reason: "missing" };
            const wantLower = String(w).toLowerCase();
            const labelOf = (n) => {
              if (n.labels && n.labels[0]) return String(n.labels[0].textContent || "").replace(/\s+/g, " ").trim();
              const wrap = n.closest("label");
              return wrap ? String(wrap.textContent || "").replace(/\s+/g, " ").trim() : "";
            };
            const el =
              els.find((n) => n.value === w) ||
              els.find((n) => String(n.value).toLowerCase() === wantLower) ||
              els.find((n) => labelOf(n).toLowerCase() === wantLower) ||
              els.find((n) => {
                const l = labelOf(n).toLowerCase();
                return l.startsWith(wantLower) || (wantLower.length > 2 && l.includes(wantLower));
              });
            if (!el) return { ok: false, reason: "no such option" };
            if (!el.checked) el.click();
            return { ok: true };
          },
          selector,
          write,
        );
        if (!res?.ok) throw new ApplyError(res?.reason || "Couldn't select that option", 400);
        remember(s, f, write);
        return;
      }
      case "date":
      case "month":
      case "time": {
        const text = String(value ?? "");
        await page.evaluate(
          (q, v) => {
            const el = document.querySelector(q);
            if (!el) return;
            el.value = v;
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          },
          selector,
          text,
        );
        remember(s, f, text);
        return;
      }
      default: {
        const text = String(value ?? "").slice(0, MAX_TEXT_LEN);
        await page.evaluate((q) => {
          const el = document.querySelector(q);
          if (!el) return;
          el.focus();
          el.value = "";
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }, selector);
        if (text) {
          try {
            await page.keyboard.sendCharacter(text);
          } catch {
            await page.type(selector, text);
          }
        }
        await page.evaluate((q) => {
          const el = document.querySelector(q);
          if (el) el.dispatchEvent(new Event("change", { bubbles: true }));
        }, selector);
        remember(s, f, text);
      }
    }
  }

  async function setField(id, index, value) {
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      const f = fieldAt(s, index);
      await applyValue(s, f, value);
      await rescan(s);
      await runVerify(s);
      return publicState(s);
    });
  }

  async function focusField(id, index) {
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      fieldAt(s, index);
      await s.page.evaluate((q) => {
        const el = document.querySelector(q);
        if (!el) return;
        el.scrollIntoView({ block: "center" });
        el.focus();
      }, sel(index));
      await rescan(s);
      return publicState(s);
    });
  }

  /**
   * Ensure a select/combobox field has option labels for the sidebar dropdown.
   * Opens the page menu when needed; keeps `combobox` so writes still use menu fill.
   * @param {string} id
   * @param {number} index
   */
  async function listFieldOptions(id, index) {
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      const f = fieldAt(s, index);
      if (f.kind !== "select" && f.kind !== "radio") {
        throw new ApplyError("That field isn't a dropdown", 400);
      }
      if (f.options?.length && !f.combobox) return publicState(s);

      const native = await s.page
        .evaluate((q) => {
          const clean = (x) => String(x ?? "").replace(/\s+/g, " ").trim();
          const el = document.querySelector(q);
          if (!el || el.tagName !== "SELECT") return [];
          return Array.from(el.options || []).map((o) => ({
            value: o.value,
            label: clean(o.textContent) || o.value,
          }));
        }, sel(index))
        .catch(() => []);
      if (native.length) {
        f.options = native;
        f.combobox = false;
        return publicState(s);
      }

      if (f.combobox || !f.options?.length) {
        await s.page.evaluate(closeOpenComboboxMenus).catch(() => {});
        await d.sleep(60);
        const opened = await s.page.evaluate(openCombobox, sel(index));
        if (!opened) throw new ApplyError(`Couldn't open "${f.label || "field"}"`, 400);
        let labels = [];
        for (let i = 0; i < 10; i++) {
          await d.sleep(80 + i * 40);
          labels = await s.page.evaluate(listOpenComboboxOptions, sel(index));
          if (labels.length) break;
        }
        if (labels.length) {
          f.options = labels.map((label) => ({ value: label, label }));
        }
        await s.page.evaluate(closeOpenComboboxMenus).catch(() => {});
      }
      return publicState(s);
    });
  }

  /** Raw input forwarded from the live preview. */
  async function input(id, ev) {
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      const p = s.page;
      switch (ev?.type) {
        case "click": {
          const x = Number(ev.x);
          const y = Number(ev.y);
          if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ApplyError("Bad coordinates", 400);
          await p.mouse.click(x, y);
          break;
        }
        case "type":
          if (typeof ev.text !== "string" || !ev.text) throw new ApplyError("Nothing to type", 400);
          await p.keyboard.type(ev.text.slice(0, MAX_TEXT_LEN));
          break;
        case "key":
          if (typeof ev.key !== "string" || ev.key.length > 20) throw new ApplyError("Bad key", 400);
          await p.keyboard.press(ev.key);
          break;
        case "scroll": {
          const dy = Number(ev.dy);
          if (!Number.isFinite(dy)) throw new ApplyError("Bad scroll", 400);
          await p.evaluate((n) => window.scrollBy(0, n), Math.max(-2000, Math.min(2000, dy)));
          break;
        }
        default:
          throw new ApplyError("Unknown input type", 400);
      }
      await rescan(s);
      return publicState(s);
    });
  }

  /** Fill empty text-like fields from the saved profile. Never overwrites. */
  async function fillFromProfile(id) {
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      const profile = d.getProfile();
      let filled = 0;
      const targets = s.fields
        .filter((f) => !f.value && f.kind !== "file" && f.kind !== "password")
        .map((f) => ({ ...f, key: fieldStableKey(f) }));
      for (const t of targets) {
        const v = matchProfileValue(t, profile);
        if (!v) continue;
        const live =
          s.fields.find((f) => fieldStableKey(f) === t.key) ||
          s.fields.find((f) => f.index === t.index) ||
          t;
        try {
          await applyValue(s, live, v);
          filled += 1;
        } catch (err) {
          s.fillIssues = [
            ...(s.fillIssues || []),
            {
              code: "fill-unverified",
              message: `Couldn't set "${t.label || t.name || t.index}": ${err?.message || err}`,
              field: t.label || undefined,
            },
          ];
        }
      }
      await rescan(s);
      await runVerify(s);
      return { ...publicState(s), filled };
    });
  }

  /**
   * Attach a library CV to a résumé-labelled file field via CDP uploadFile.
   * @param {string} id
   * @param {number} index
   * @param {string} [cvId]
   */
  async function uploadResume(id, index, cvId) {
    const s = get(id);
    touch(s);
    const resume = await d.getResume(cvId);
    if (!resume) {
      throw new ApplyError("No CV is set. Add one in Profile first.", 400, "NO_RESUME");
    }
    const profile = d.getProfile() || {};
    const fullName = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    const extMatch = String(resume.name).match(/(\.[A-Za-z0-9]{1,8})$/);
    const uploadName = cvUploadName({
      fullName,
      ext: extMatch?.[1] || ".pdf",
    });
    return enqueue(s, async () => {
      const f = fieldAt(s, index);
      if (f.kind !== "file") throw new ApplyError("That isn't a file field", 400);
      if (!isResumeLabel(f.label || f.name)) {
        throw new ApplyError(
          "That upload doesn't look like a résumé/CV field. Attach the file in the page instead.",
          400,
          "NOT_RESUME",
        );
      }
      const handle = await s.page.$(sel(index));
      if (!handle) throw new ApplyError("File field is gone from the page", 400);
      const dir = await mkdtemp(join(tmpdir(), "px-apply-"));
      const path = join(dir, uploadName.replace(/[^\w.\-]+/g, "_") || "resume.pdf");
      try {
        await writeFile(path, Buffer.from(resume.base64, "base64"));
        if (typeof handle.uploadFile !== "function") {
          throw new ApplyError("This browser can't attach files automatically.", 400);
        }
        await handle.uploadFile(path);
      } finally {
        await handle.dispose?.().catch(() => {});
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
      remember(s, f, uploadName);
      await d.sleep(400);
      await rescan(s);
      const after =
        s.fields.find((x) => fieldStableKey(x) === fieldStableKey(f)) ||
        s.fields.find((x) => x.index === Number(index));
      if (!after?.value) {
        throw new ApplyError(
          "The page didn't keep the file. Attach it in the page instead.",
          400,
          "UPLOAD_FAILED",
        );
      }
      await runVerify(s);
      return publicState(s);
    });
  }

  /**
   * Click the submit control. Requires `confirm === true`.
   * @param {string} id
   * @param {{ confirm?: boolean, force?: boolean }} opts
   */
  async function submit(id, { confirm, force } = {}) {
    if (confirm !== true) {
      throw new ApplyError("Submitting requires explicit confirmation", 400, "CONFIRM_REQUIRED");
    }
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      await rescan(s);
      if (!s.submitLabel) {
        throw new ApplyError("Couldn't find a submit button on this page", 400, "NO_SUBMIT");
      }
      const missing = s.fields
        .filter((f) => f.required && (f.kind === "checkbox" ? !f.value : !f.value))
        .map((f) => f.label || f.name || "field");
      if (missing.length && !force) {
        s.submitResult = {
          outcome: "blocked",
          message: `Fill the required fields first: ${missing.slice(0, 6).join(", ")}`,
          missing,
        };
        return publicState(s);
      }
      const before = s.pageUrl;
      await s.page.evaluate(() => document.querySelector("[data-px-submit]")?.click());
      await d.sleep(SUBMIT_SETTLE_MS);
      let outcome;
      try {
        outcome = await s.page.evaluate(readSubmitOutcome);
      } catch {
        outcome = { url: before, text: "", invalid: [] };
      }
      s.submitResult = classifySubmitOutcome({ before, outcome });
      if (s.submitResult.outcome === "submitted") s.status = "submitted";
      try {
        await rescan(s);
      } catch {
        /* page navigated away */
      }
      return publicState(s);
    });
  }

  /**
   * @param {string} id
   * @param {{ retainChrome?: boolean }} [opts] When true, leave the headed
   *   Chrome window open for the next visible session (job switch).
   */
  async function close(id, opts = {}) {
    const s = sessions.get(id);
    if (!s) return false;
    sessions.delete(id);
    clearTimeout(s.timer);
    try {
      await s.chain;
    } catch {
      /* ignore */
    }
    if (s.engine === "chrome" && opts.retainChrome && chromeLive && !chromeLive.dead) {
      // Keep the window; the next doStart will navigate it.
      if (chromeOwnerId === id) chromeOwnerId = null;
    } else {
      if (s.engine === "chrome") {
        await discardChrome();
      } else {
        await s.closePage?.().catch(() => {});
      }
    }
    if (
      s.engine === "obscura" &&
      ![...sessions.values()].some((x) => x.engine === "obscura")
    ) {
      await d.stopSession().catch(() => {});
    }
    return true;
  }

  async function closeAll() {
    for (const id of [...sessions.keys()]) await close(id);
  }

  function list() {
    return [...sessions.values()].map((s) => ({
      id: s.id,
      jobId: s.jobId,
      url: s.url,
      pageUrl: s.pageUrl,
      title: s.title,
      status: s.status,
      visible: s.engine === "chrome",
      fieldCount: Array.isArray(s.fields) ? s.fields.length : 0,
    }));
  }

  return {
    start,
    state,
    list,
    refresh,
    frame,
    setField,
    focusField,
    input,
    fillFromProfile,
    uploadResume,
    listFieldOptions,
    submit,
    close,
    closeAll,
    hasActive: () => sessions.size > 0,
    /** True while an apply session holds the shared hidden Obscura browser. */
    hasActiveObscura: () => [...sessions.values()].some((x) => x.engine === "obscura"),
    _sessions: sessions,
  };
}

export const applyManager = createApplyManager();

/** Used by Verify: only the hidden Obscura browser is shared with it. */
export function hasActiveApplySession() {
  return applyManager.hasActiveObscura();
}
