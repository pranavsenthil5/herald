/**
 * Apply core: page-side scripts and pure helpers shared by the Node bridge
 * (Obscura / Chrome CDP flow) and the frontend (embedded Tauri webview).
 *
 * Page-side functions are serialized with `Function.prototype.toString` and run
 * inside the page, so they must be fully self-contained.
 */

export class ApplyError extends Error {
  /** @param {string} message @param {number} [status] @param {string} [code] */
  constructor(message, status = 400, code = "APPLY_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Page-side helpers. These are serialized into the page by `page.evaluate`, so
// they must be fully self-contained (no closures over module scope).
// ---------------------------------------------------------------------------

/** Mark and describe fillable form fields + the submit control.
 *  When `rootSelector` is set (e.g. an Easy Apply modal), only scan inside it. */
export function scanApplicationForm(maxFields, rootSelector) {
  const clean = (s) =>
    String(s == null ? "" : s)
      .replace(/\s+/g, " ")
      .trim();
  const stripStar = (s) => clean(String(s).replace(/[*✱]+\s*$/, ""));
  const textOfLabel = (lab) => {
    if (!lab) return "";
    const c = lab.cloneNode(true);
    c.querySelectorAll("input,select,textarea,button").forEach((n) => n.remove());
    return clean(c.textContent);
  };
  const isVisible = (el) => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  };
  const root =
    (typeof rootSelector === "string" &&
      rootSelector &&
      document.querySelector(rootSelector)) ||
    document;
  const labelOf = (el) => {
    const ids = el.getAttribute("aria-labelledby");
    if (ids) {
      const t = ids
        .split(/\s+/)
        .map((id) => {
          const n = document.getElementById(id);
          return n ? clean(n.textContent) : "";
        })
        .join(" ");
      if (clean(t)) return clean(t);
    }
    if (el.labels && el.labels.length) {
      const t = textOfLabel(el.labels[0]);
      if (t) return t;
    }
    const aria = clean(el.getAttribute("aria-label"));
    if (aria) return aria;
    const wrap = textOfLabel(el.closest("label"));
    if (wrap) return wrap;
    const box = el.closest("div,li,p,fieldset");
    if (box) {
      const lab = box.querySelector("label,legend");
      const t = textOfLabel(lab);
      if (t) return t;
    }
    return (
      clean(el.getAttribute("placeholder")) ||
      clean(el.getAttribute("name")) ||
      clean(el.getAttribute("id"))
    );
  };
  const groupLabelOf = (el) => {
    const fs = el.closest("fieldset");
    if (fs) {
      const lg = fs.querySelector("legend");
      if (lg && clean(lg.textContent)) return clean(lg.textContent);
    }
    const rg = el.closest("[role=radiogroup],[role=group]");
    if (rg) {
      const aria = clean(rg.getAttribute("aria-label"));
      if (aria) return aria;
      const ids = rg.getAttribute("aria-labelledby");
      if (ids) {
        const n = document.getElementById(ids.split(/\s+/)[0]);
        if (n && clean(n.textContent)) return clean(n.textContent);
      }
    }
    const box = el.closest("div,li,p");
    const parent = box && box.parentElement;
    if (parent) {
      const lab = Array.from(parent.children).find((c) => /^(LABEL|LEGEND)$/.test(c.tagName));
      const t = textOfLabel(lab);
      if (t) return t;
    }
    return "";
  };
  const requiredOf = (el, rawLabel) =>
    Boolean(el.required) ||
    el.getAttribute("aria-required") === "true" ||
    /[*✱]\s*$/.test(rawLabel || "");

  document
    .querySelectorAll("[data-px-field],[data-px-submit],[data-px-apply]")
    .forEach((n) => {
      n.removeAttribute("data-px-field");
      n.removeAttribute("data-px-submit");
      n.removeAttribute("data-px-apply");
    });

  const SKIP_TYPES = new Set(["hidden", "submit", "button", "image", "reset"]);
  const fields = [];
  const seenRadio = new Map();
  const els = Array.from(
    root.querySelectorAll('input,select,textarea,[role="combobox"]'),
  );
  for (const el of els) {
    if (fields.length >= maxFields) break;
    const tag = el.tagName.toLowerCase();
    const type = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : tag;
    if (SKIP_TYPES.has(type)) continue;
    if (el.disabled) continue;
    const isFile = type === "file";
    const isCombobox =
      el.getAttribute("role") === "combobox" ||
      (tag === "input" && /select__|react-select/i.test(el.className || ""));
    // react-select renders a dummy autosize <input> beside the real combobox.
    if (
      tag === "input" &&
      el.getAttribute("role") !== "combobox" &&
      el.closest('[class*="select__"], .select-shell') &&
      el.closest('[role="combobox"]')
    ) {
      continue;
    }
    if (!isFile && !isVisible(el) && !isCombobox) continue;
    // Skip search / honeypot-looking inputs.
    const nm = (el.getAttribute("name") || "") + " " + (el.getAttribute("id") || "");
    if (/honeypot|captcha|g-recaptcha|hcaptcha/i.test(nm)) continue;
    if (el.getAttribute("tabindex") === "-1" && !isFile && !isVisible(el) && !isCombobox) continue;

    const rect = el.getBoundingClientRect();
    const base = {
      name: el.getAttribute("name") || el.getAttribute("id") || "",
      autocomplete: el.getAttribute("autocomplete") || "",
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      },
    };

    if (type === "radio") {
      const gkey = (el.form ? "f" : "") + ":" + (el.getAttribute("name") || "");
      const optLabel = textOfLabel(el.labels && el.labels[0]) || clean(el.value);
      let f = seenRadio.get(gkey);
      if (!f) {
        const rawGroup = groupLabelOf(el) || labelOf(el);
        f = {
          ...base,
          index: fields.length,
          kind: "radio",
          label: stripStar(rawGroup),
          required: requiredOf(el, rawGroup),
          options: [],
          value: "",
        };
        seenRadio.set(gkey, f);
        fields.push(f);
      }
      f.options.push({ value: el.value, label: optLabel || el.value });
      if (el.checked) f.value = el.value;
      el.setAttribute("data-px-field", String(f.index));
      continue;
    }

    const rawLabel = labelOf(el);
    let kind =
      type === "select"
        ? "select"
        : type === "textarea"
          ? "textarea"
          : type === "checkbox"
            ? "checkbox"
            : isFile
              ? "file"
              : ["email", "tel", "url", "number", "date", "month", "time", "password"].includes(type)
                ? type
                : "text";
    // Custom menus (react-select etc.) are select-like; native <select> stays native
    // even when role="combobox" so we keep its <option> list for the sidebar.
    if (isCombobox && tag !== "select" && kind !== "file" && kind !== "password") kind = "select";
    const f = {
      ...base,
      index: fields.length,
      kind,
      label: stripStar(rawLabel),
      required: requiredOf(el, rawLabel),
      value: "",
    };
    if (isCombobox && tag !== "select" && f.kind === "select") {
      f.combobox = true;
      f.options = [];
      // Displayed value lives on a sibling, not the input.
      const shell =
        el.closest(
          '[class*="select-shell" i], [class*="select__container" i], [class*="select__control" i], [class*="value-container" i]',
        ) ||
        el.parentElement?.parentElement ||
        el.parentElement;
      const sv = shell?.querySelector(
        '.select__single-value, [class*="single-value" i], [class*="singleValue" i]',
      );
      f.value = clean(sv?.textContent || el.getAttribute("aria-valuetext") || el.value || "");
    } else if (f.kind === "select") {
      f.options = Array.from(el.options || []).map((o) => ({
        value: o.value,
        label: clean(o.textContent),
      }));
      f.value = el.value;
    } else if (f.kind === "checkbox") {
      f.value = Boolean(el.checked);
    } else if (f.kind === "file") {
      f.value = (el.files && el.files[0] && el.files[0].name) || "";
      f.unsupported = true;
    } else if (f.kind === "password") {
      f.value = "";
      f.unsupported = true;
    } else {
      f.value = el.value || "";
    }
    el.setAttribute("data-px-field", String(f.index));
    fields.push(f);
  }

  // Submit control: prefer one inside the first field's form / scan root.
  let submit = null;
  const firstEl = root.querySelector("[data-px-field]");
  const scope = (firstEl && firstEl.form) || root;
  const SUBMIT_RE =
    /^(submit|send|apply|finish|complete)\b|submit application|send application|review your application/i;
  const NEXT_RE = /^(next|continue|review)\b/i;
  const cands = Array.from(
    scope.querySelectorAll("button, input[type=submit], input[type=button], [role=button]"),
  ).filter((b) => isVisible(b) && !b.disabled);
  const controlLabel = (b) =>
    clean(b.innerText || b.textContent || b.value || b.getAttribute("aria-label"));
  // Prefer a final Submit over Next/Continue when both exist (Easy Apply last step).
  let btn =
    cands.find((b) => SUBMIT_RE.test(controlLabel(b))) ||
    cands.find(
      (b) =>
        (b.tagName === "BUTTON" && (b.getAttribute("type") || "submit").toLowerCase() === "submit") ||
        (b.tagName === "INPUT" && b.getAttribute("type") === "submit"),
    ) ||
    cands.find((b) => NEXT_RE.test(controlLabel(b)));
  if (btn) {
    btn.setAttribute("data-px-submit", "1");
    submit = controlLabel(btn) || "Submit";
  }

  return {
    fields,
    submit,
    title: document.title || "",
    url: location.href,
    viewport: { w: window.innerWidth || 1280, h: window.innerHeight || 720 },
    rootSelector: rootSelector || null,
  };
}

/**
 * Find the LinkedIn Easy Apply modal (or similar role=dialog with apply fields).
 * Tags it with data-px-easy-root and returns a selector, or null.
 */
export function findEasyApplyModal() {
  const isVisible = (el) => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  };
  document.querySelectorAll("[data-px-easy-root]").forEach((n) => n.removeAttribute("data-px-easy-root"));
  const selectors = [
    ".jobs-easy-apply-modal",
    ".jobs-easy-apply-content",
    '[data-test-modal-id*="easy-apply" i]',
    ".artdeco-modal.jobs-easy-apply-modal",
  ];
  let modal = null;
  for (const sel of selectors) {
    const hit = Array.from(document.querySelectorAll(sel)).find(isVisible);
    if (hit) {
      modal = hit;
      break;
    }
  }
  if (!modal) {
    modal = Array.from(document.querySelectorAll('[role="dialog"], .artdeco-modal'))
      .filter(isVisible)
      .find((el) => {
        const t = `${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`.slice(0, 2000);
        return /easy apply|contact info|resume|submit application/i.test(t);
      });
  }
  if (!modal) return null;
  modal.setAttribute("data-px-easy-root", "1");
  return "[data-px-easy-root]";
}

/**
 * Tag Next / Continue / Review inside the Easy Apply modal (not final Submit).
 * Returns { kind: 'next'|'review'|null, label }.
 */
export function findEasyApplyAdvance() {
  const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  const isVisible = (el) => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  };
  document.querySelectorAll("[data-px-easy-next]").forEach((n) => n.removeAttribute("data-px-easy-next"));
  const root =
    document.querySelector("[data-px-easy-root]") ||
    document.querySelector(".jobs-easy-apply-modal") ||
    document.querySelector('[role="dialog"]');
  if (!root) return { kind: null, label: null };
  const cands = Array.from(
    root.querySelectorAll("button, input[type=button], [role=button]"),
  ).filter((b) => isVisible(b) && !b.disabled);
  const labelOf = (b) => clean(b.innerText || b.textContent || b.value || b.getAttribute("aria-label"));
  // Do not treat final submit as "advance".
  const FINAL_RE = /submit application|^submit$|finish|done applying/i;
  const review = cands.find((b) => /^review\b/i.test(labelOf(b)) && !FINAL_RE.test(labelOf(b)));
  const next = cands.find((b) => /^(next|continue)\b/i.test(labelOf(b)));
  const el = review || next;
  if (!el) return { kind: null, label: null };
  el.setAttribute("data-px-easy-next", "1");
  return {
    kind: review ? "review" : "next",
    label: labelOf(el),
  };
}

/** Detect LinkedIn / Google login walls that block the apply form. */
export function detectApplyGate() {
  const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  const isVisible = (el) => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  };
  const url = String(location.href || "");
  const host = String(location.hostname || "").toLowerCase();
  const path = String(location.pathname || "").toLowerCase();

  let reason = null;
  if (
    host.includes("accounts.google.com") ||
    host.includes("account.google.com") ||
    (host.endsWith("google.com") && /oauth|signin|servicelogin/i.test(path + url))
  ) {
    reason = "google";
  } else if (
    (host.includes("linkedin.com") &&
      (/\/(login|uas|checkpoint|signup)/i.test(path) ||
        /[?&]session_redirect=/i.test(url) ||
        /authwall/i.test(path + url))) ||
    (host.includes("linkedin.com") &&
      Array.from(document.querySelectorAll("a, button, [role=button]"))
        .filter(isVisible)
        .some((el) =>
          /sign in|log in|continue with google|sign in with google/i.test(
            clean(el.innerText || el.textContent || el.getAttribute("aria-label")),
          ),
        ) &&
      !document.querySelector(
        ".jobs-easy-apply-modal, .jobs-apply-button, [data-px-easy-root], form input[type=email], form input[name=email]",
      ))
  ) {
    reason = "linkedin";
  } else {
    const signIn = Array.from(document.querySelectorAll("a, button, [role=button]"))
      .filter(isVisible)
      .find((el) =>
        /^(sign in|log in|continue with google|sign in with google)\b/i.test(
          clean(el.innerText || el.textContent || el.getAttribute("aria-label")),
        ),
      );
    // Only treat as a gate when the page looks like an auth wall, not a job form.
    if (
      signIn &&
      !document.querySelector("form input, form textarea, form select, [data-px-field]")
    ) {
      const body = clean(
        (document.body && (document.body.innerText || document.body.textContent)) || "",
      ).slice(0, 800);
      if (/sign in|log in|join now|agree.*continue|welcome back/i.test(body)) {
        reason = host.includes("linkedin") ? "linkedin" : "login";
      }
    }
  }

  return {
    needsLogin: Boolean(reason),
    reason,
    url,
  };
}

/** Find an Apply-like control / embedded ATS frame when no form is visible yet. */
export function findApplyEntry() {
  const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  const APPLY_RE =
    /^(apply( now| today| for this (job|role|position)| to this (job|role|position))?|start (your )?application|i.?m interested|i am interested)\b/i;
  const EASY_RE = /easy apply/i;
  const COMPANY_RE =
    /apply on company (site|website)|apply on (the )?company|company website|external apply|apply externally/i;
  const isVisible = (el) => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  };
  const labelOf = (c) =>
    clean(
      c.innerText ||
        c.textContent ||
        c.getAttribute("aria-label") ||
        c.getAttribute("title") ||
        "",
    );

  const frame = Array.from(document.querySelectorAll("iframe[src]"))
    .map((f) => f.src)
    .find((s) =>
      /greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|myworkdayjobs\.com/i.test(
        s,
      ),
    );
  const cands = Array.from(document.querySelectorAll("a, button, [role=button]")).filter(isVisible);

  const easy = cands.find(
    (c) =>
      EASY_RE.test(labelOf(c)) ||
      /jobs-apply-button|easy-apply/i.test(c.className || "") ||
      /easy apply/i.test(c.getAttribute("aria-label") || ""),
  );
  if (easy) {
    easy.setAttribute("data-px-apply", "1");
    return {
      frameSrc: frame || null,
      href: easy.tagName === "A" ? easy.href : null,
      hasControl: true,
      kind: "easy_apply",
    };
  }

  const company = cands.find((c) => {
    const lab = labelOf(c);
    if (COMPANY_RE.test(lab)) return true;
    if (c.tagName === "A" && c.href && !/linkedin\.com/i.test(c.href) && APPLY_RE.test(lab)) {
      return true;
    }
    return false;
  });
  if (company) {
    company.setAttribute("data-px-apply", "1");
    return {
      frameSrc: frame || null,
      href: company.tagName === "A" ? company.href : null,
      hasControl: true,
      kind: "company_site",
    };
  }

  const el = cands.find((c) => APPLY_RE.test(labelOf(c)));
  if (el) el.setAttribute("data-px-apply", "1");
  return {
    frameSrc: frame || null,
    href: el && el.tagName === "A" ? el.href : null,
    hasControl: Boolean(el),
    kind: el ? "apply" : null,
  };
}

/** Collect validation hints + page text after a submit attempt. */
export function readSubmitOutcome() {
  const controls = Array.from(document.querySelectorAll("input,select,textarea"));
  const invalid = controls
    .filter((n) => {
      if (n.getAttribute("aria-invalid") === "true") return true;
      try {
        return typeof n.checkValidity === "function" && !n.checkValidity() && n.type !== "hidden";
      } catch {
        return false;
      }
    })
    .map((n) => {
      const id = n.getAttribute("id");
      const lab = (id && document.querySelector(`label[for="${id}"]`)) || n.closest("label");
      return String((lab && lab.textContent) || n.getAttribute("name") || "field")
        .replace(/\s+/g, " ")
        .trim();
    });
  return {
    url: location.href,
    text: (document.body && document.body.innerText) || "",
    invalid,
  };
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested).
// ---------------------------------------------------------------------------

/** @param {string} url */
/** Pure helper: login / OAuth URL that blocks applying (for tests + callers). */
export function isApplyLoginGateUrl(url) {
  try {
    const u = new URL(String(url || ""));
    const host = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();
    const href = u.href.toLowerCase();
    if (
      host.includes("accounts.google.com") ||
      host.includes("account.google.com") ||
      (host.endsWith("google.com") && /oauth|signin|servicelogin/i.test(path + href))
    ) {
      return true;
    }
    if (
      host.includes("linkedin.com") &&
      (/\/(login|uas|checkpoint|signup)/i.test(path) ||
        /[?&]session_redirect=/i.test(href) ||
        /authwall/i.test(path + href))
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Pure helper: classify an apply control from its text / aria / href.
 * @returns {'easy_apply'|'company_site'|'apply'|null}
 */
export function classifyApplyControl({ text, ariaLabel, href, className } = {}) {
  const lab = String(text || ariaLabel || "")
    .replace(/\s+/g, " ")
    .trim();
  const cls = String(className || "");
  if (/easy apply/i.test(lab) || /jobs-apply-button|easy-apply/i.test(cls)) {
    return "easy_apply";
  }
  if (
    /apply on company (site|website)|apply on (the )?company|company website|external apply|apply externally/i.test(
      lab,
    )
  ) {
    return "company_site";
  }
  if (
    href &&
    !/linkedin\.com/i.test(String(href)) &&
    /^(apply( now| today| for this (job|role|position)| to this (job|role|position))?|start (your )?application)\b/i.test(
      lab,
    )
  ) {
    return "company_site";
  }
  if (
    /^(apply( now| today| for this (job|role|position)| to this (job|role|position))?|start (your )?application|i.?m interested|i am interested)\b/i.test(
      lab,
    )
  ) {
    return "apply";
  }
  return null;
}

export function assertHttpUrl(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    throw new ApplyError("This job has no valid application URL", 400);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new ApplyError("Only http(s) application links can be opened", 400);
  }
  return u.href;
}

/**
 * Stable identity for a field across rescans (indices reshuffle when the ATS
 * re-renders). Used to keep "intended" answers aligned with the live form.
 * @param {{ kind?: string, name?: string, label?: string }} f
 */
export function fieldStableKey(f) {
  return `${f?.kind || ""}\0${f?.name || ""}\0${f?.label || ""}`;
}

/**
 * Rebuild an index→value map from stable-key intended answers after a rescan.
 * @param {Array<{ index: number, kind?: string, name?: string, label?: string }>} fields
 * @param {Record<string, string>} intendedByKey
 */
export function intendedByIndex(fields, intendedByKey) {
  /** @type {Record<string, string>} */
  const out = {};
  if (!intendedByKey) return out;
  for (const f of fields || []) {
    const v = intendedByKey[fieldStableKey(f)];
    if (v != null && String(v).trim() !== "") out[String(f.index)] = String(v);
  }
  return out;
}

/**
 * Exact-then-unambiguous whole-word option picker for combobox menus.
 * Returns the option index, or -1 when nothing is safe to click.
 * @param {string[]} optionTexts
 * @param {string} value
 */
export function pickComboboxOption(optionTexts, value) {
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const want = norm(value);
  if (!want) return -1;
  const texts = optionTexts.map(norm);
  const exact = texts.indexOf(want);
  if (exact >= 0) return exact;
  const esc = want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const word = new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, "u");
  const hits = texts.flatMap((t, i) => (word.test(t) ? [i] : []));
  return hits.length === 1 ? hits[0] : -1;
}

const RESUME_LABEL_RX =
  /resume|résumé|\bcv\b|curr[ií]cul(?:um|o)|lebenslauf|резюме|życiorys|özgeçmiş|履歴書|職務経歴書|简历|簡歷|履歷|이력서|السيرة الذاتية|रिज्यूमे|बायोडाटा|riwayat hidup/iu;

/** @param {string | undefined} label */
export function isResumeLabel(label) {
  return RESUME_LABEL_RX.test(label || "");
}

/**
 * Read the form back after a fill. Self-contained for page.evaluate.
 * @param {{ index: number, kind: string, label: string, name?: string, required?: boolean, combobox?: boolean, options?: { value: string, label: string }[] }[]} fields
 * @param {Record<string, string>} answers map of index → intended value
 * @param {{ onlyAttempted?: boolean }} [opts] when true, required-empty only for fields we tried to fill
 * @returns {{ mismatches: string[], requiredEmpty: string[], unverified: string[], filesMissing: string[] }}
 */
export function verifyFill(fields, answers, opts) {
  const onlyAttempted = !!(opts && opts.onlyAttempted);
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const mismatches = [];
  const requiredEmpty = [];
  const unverified = [];
  const filesMissing = [];
  const blankish = (part) =>
    !part || /^(?:please\s+select|select|choose)(?:\.{3}|…)?$|^--$/i.test(part);
  const matchesWant = (want, ...parts) => {
    const w = norm(want);
    if (!w) return false;
    return parts.some((p) => {
      const t = norm(p);
      return t && (t === w || t.includes(w) || w.includes(t));
    });
  };

  for (const f of fields || []) {
    const intended = answers?.[String(f.index)] ?? answers?.[f.index];
    const attempted = typeof intended === "string" && intended.trim() !== "";
    const els = Array.from(document.querySelectorAll(`[data-px-field="${f.index}"]`));
    const el = els[0];
    const label = f.label || f.name || `field ${f.index}`;

    if (!el) {
      if (attempted) unverified.push(label);
      else if (f.required && !onlyAttempted) requiredEmpty.push(label);
      continue;
    }

    if (f.kind === "file") {
      const has = !!(el.files && el.files.length > 0);
      if (!has && (attempted || (f.required && !onlyAttempted))) {
        filesMissing.push(label);
      }
      continue;
    }

    if (f.kind === "checkbox") {
      const on = Boolean(el.checked);
      const wantOn = /^(true|yes|1|on|checked)$/i.test(String(intended ?? "").trim());
      if (attempted && wantOn !== on) mismatches.push(label);
      if (f.required && !on && (!onlyAttempted || attempted)) requiredEmpty.push(label);
      continue;
    }

    if (f.kind === "radio") {
      const chosen = els.find((n) => n.checked);
      const actual = chosen ? chosen.value || "" : "";
      const optLabel =
        (f.options || []).find((o) => o && String(o.value) === String(actual))?.label ||
        (chosen && chosen.labels && chosen.labels[0] && chosen.labels[0].textContent) ||
        "";
      if (attempted) {
        if (!chosen || !matchesWant(intended, actual, optLabel)) mismatches.push(label);
      } else if (f.required && !chosen && !onlyAttempted) {
        requiredEmpty.push(label);
      }
      continue;
    }

    if (f.combobox) {
      const shell =
        el.closest(
          '[class*="select-shell" i], [class*="select__container" i], [class*="select__control" i], [class*="value-container" i]',
        ) ||
        el.parentElement?.parentElement ||
        el.parentElement;
      const sv = shell?.querySelector(
        '.select__single-value, [class*="single-value" i], [class*="singleValue" i]',
      );
      const ph = shell?.querySelector('.select__placeholder, [class*="placeholder" i]');
      const actual = (sv?.textContent || "").trim();
      const intendedText = typeof intended === "string" ? intended : "";
      if (actual) {
        if (attempted && !matchesWant(intendedText, actual)) mismatches.push(label);
      } else if (ph && ph.getClientRects().length > 0) {
        if (attempted) mismatches.push(label);
        else if (f.required && !onlyAttempted) requiredEmpty.push(label);
      } else if (attempted) {
        unverified.push(label);
      } else if (f.required && !onlyAttempted) {
        requiredEmpty.push(label);
      }
      continue;
    }

    if (f.kind === "select" || el.tagName === "SELECT") {
      const sel = el;
      const opt = sel.selectedOptions && sel.selectedOptions[0];
      const value = String(sel.value || "").trim();
      const texts = [value, opt && opt.textContent, opt && opt.value]
        .map((part) => String(part || "").replace(/\s+/g, " ").trim())
        .filter((part) => !blankish(part));
      if (attempted) {
        if (!texts.some((part) => matchesWant(intended, part))) mismatches.push(label);
      } else if (f.required && !onlyAttempted && (blankish(value) || texts.length === 0)) {
        requiredEmpty.push(label);
      }
      continue;
    }

    const actual = String(el.value || "");
    if (attempted) {
      if (!matchesWant(intended, actual)) mismatches.push(label);
    } else if (f.required && !onlyAttempted && !norm(actual)) {
      requiredEmpty.push(label);
    }
  }

  return { mismatches, requiredEmpty, unverified, filesMissing };
}

/**
 * Options already present on a native `<select>` (no menu open needed).
 * @param {string} selector
 * @returns {{ value: string, label: string }[]}
 */
export function readNativeSelectOptions(selector) {
  const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const el = document.querySelector(selector);
  if (!el || el.tagName !== "SELECT") return [];
  return Array.from(el.options || []).map((o) => ({
    value: o.value,
    label: clean(o.textContent) || o.value,
  }));
}

function pxOptionVisible(n) {
  const st = window.getComputedStyle(n);
  if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") return false;
  const rects = n.getClientRects();
  if (!rects.length) return true; // jsdom / not laid out yet
  for (const r of rects) {
    if (r.width > 0 || r.height > 0) return true;
  }
  return false;
}

function pxMenuRootVisible(root) {
  if (!pxOptionVisible(root)) return false;
  // Collapsed react-select / aria menus stay in the DOM — ignore them.
  if (root.getAttribute("aria-hidden") === "true") return false;
  const st = window.getComputedStyle(root);
  if (st.pointerEvents === "none") return false;
  return true;
}

function pxComboboxControl(field) {
  if (!field) return null;
  return (
    (field.getAttribute("role") === "combobox" ? field : null) ||
    field.closest('[role="combobox"]') ||
    field.closest(
      '[class*="select__control" i], [class*="select-shell" i], [class*="control" i]',
    ) ||
    field
  );
}

/**
 * The single listbox/menu that belongs to this field — never every menu on the page.
 * @param {Element | null} field
 * @returns {Element | null}
 */
function pxListboxForField(field) {
  const combo = pxComboboxControl(field);
  const owned = [];
  for (const attr of ["aria-controls", "aria-owns"]) {
    const raw = (combo && combo.getAttribute(attr)) || (field && field.getAttribute(attr)) || "";
    for (const id of raw.split(/\s+/).filter(Boolean)) {
      const node = document.getElementById(id);
      if (node) owned.push(node);
    }
  }
  const visibleOwned = owned.filter(pxMenuRootVisible);
  if (visibleOwned.length) return visibleOwned[0];

  const candidates = Array.from(
    document.querySelectorAll(
      '[role="listbox"], [role="menu"], .select__menu, [class*="select__menu" i], [id*="react-select"][id*="listbox"]',
    ),
  ).filter(pxMenuRootVisible);
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  if (!field) return candidates[candidates.length - 1];

  // Nearest open menu to the field (portaled menus still sit near it spatially).
  const fr = field.getBoundingClientRect();
  const fcx = fr.left + fr.width / 2;
  const fcy = fr.bottom;
  let best = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    const r = c.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top;
    const dist = Math.abs(cx - fcx) + Math.abs(cy - fcy);
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return best;
}

/**
 * Dismiss any open select/combobox menus so the next open isn't contaminated.
 */
export function closeOpenComboboxMenus() {
  document.querySelectorAll("[data-px-option]").forEach((n) => n.removeAttribute("data-px-option"));
  const active = document.activeElement;
  if (active && typeof active.blur === "function") active.blur();
  for (const key of ["Escape", "Tab"]) {
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }),
    );
  }
  document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
  document.body.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  return true;
}

/**
 * Visible option labels in the open listbox for one field (combobox fill step).
 * Pass the field selector so country/phone menus don't leak into other fields.
 * @param {string} [selector]
 * @returns {string[]}
 */
export function listOpenComboboxOptions(selector) {
  const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  document.querySelectorAll("[data-px-option]").forEach((n) => n.removeAttribute("data-px-option"));

  const field = selector ? document.querySelector(selector) : null;
  const root = pxListboxForField(field);
  if (!root) return [];

  const nodes = Array.from(
    root.querySelectorAll(
      '[role="option"], [role="menuitem"], [role="menuitemradio"], .select__option, [class*="select__option" i], [class*="SelectOption" i]',
    ),
  );
  // Some listboxes ARE the option container's parent; options may be direct children with role.
  if (!nodes.length && root.getAttribute("role") === "option") nodes.push(root);

  const out = [];
  const seen = new Set();
  for (const n of nodes) {
    if (!pxOptionVisible(n)) continue;
    const t = clean(n.textContent);
    if (!t || seen.has(t.toLowerCase())) continue;
    if (n.getAttribute("aria-disabled") === "true" || n.getAttribute("data-disabled") != null) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    n.setAttribute("data-px-option", String(out.length - 1));
  }
  return out;
}

/**
 * Click the open option at `index` (tagged by listOpenComboboxOptions).
 * @param {number} index
 */
export function clickComboboxOption(index) {
  const el = document.querySelector(`[data-px-option="${Number(index)}"]`);
  if (!el) return false;
  el.click();
  return true;
}

/**
 * Open a combobox field (click control + ArrowDown) so its menu renders.
 * @param {string} selector
 */
export function openCombobox(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.scrollIntoView({ block: "center" });
  const control = pxComboboxControl(el) || el;
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    control.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, view: window, buttons: 1 }),
    );
  }
  if (typeof el.focus === "function") el.focus();
  if (typeof control.focus === "function") control.focus();
  for (const target of [el, control]) {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", keyCode: 40, bubbles: true }),
    );
  }
  return true;
}

/**
 * Map an application field to a value from the saved profile.
 *
 * Text-like fields get a string; select / radio fields get the `value` of the
 * option that matches the profile answer (sponsorship, work authorization,
 * voluntary self-ID, ...). Returns "" whenever there's no safe match, and
 * never guesses for open-ended questions unless an Answer-bank entry matches.
 *
 * Pure and self-contained: it is also serialized into pages with the rest of
 * this file, so helpers must live inside the function.
 */
export function matchProfileValue(field, profile) {
  if (!field || !profile) return "";
  const kind = field.kind;
  const TEXT = ["text", "email", "tel", "url", "textarea", "number", "date"];
  const CHOICE = ["select", "radio"];
  if (!TEXT.includes(kind) && !CHOICE.includes(kind)) return "";

  const hay = `${field.label || ""} ${field.name || ""} ${field.autocomplete || ""}`
    .toLowerCase()
    .replace(/[_-]+/g, " ");
  const has = (re) => re.test(hay);
  const addr = profile.address || {};
  const auth = profile.authorization || {};
  const bg = profile.background || {};
  const self = profile.selfId || {};
  const edu = (bg.education && bg.education[0]) || {};
  const full = [profile.firstName, profile.middleName, profile.lastName]
    .filter(Boolean)
    .join(" ");

  // ---- select / radio: choose the matching option's value -----------------
  if (CHOICE.includes(kind)) {
    const options = (field.options || []).filter(
      (o) => o && o.value !== "" && !/^\s*(select|choose|please|--|pick)/i.test(o.label || ""),
    );
    // Comboboxes often have no enumerable options until opened — return a
    // human Yes/No / profile string the combobox filler can type-filter.
    const yesNoWord = (v) => (v === "yes" ? "Yes" : v === "no" ? "No" : "");
    if (!options.length) {
      if (has(/sponsor/) || has(/require.*(work )?(visa|permit)|(visa|work permit).*(require|need)/)) {
        const future = has(/future|later|down the (line|road)|ever require|at any time/);
        const now = has(/\bnow\b|currently|at this time|present/);
        if (future && now) {
          const either =
            auth.requiresSponsorship === "yes" || auth.futureSponsorship === "yes"
              ? "yes"
              : auth.requiresSponsorship === "no" || auth.futureSponsorship === "no"
                ? "no"
                : "";
          return yesNoWord(either);
        }
        return yesNoWord(future ? auth.futureSponsorship : auth.requiresSponsorship);
      }
      if (
        has(/(legally |lawfully )?(authori[sz]ed|eligible|permitted|legal right|right) to work|work authori[sz]ation|eligib\w* to work/)
      ) {
        return yesNoWord(auth.authorizedToWork);
      }
      if (has(/years? of .*experience|experience.*years|length of .*experience|professional experience/)) {
        return bg.yearsExperience || "";
      }
      if (has(/\b(current )?(location|city)\b|city,\s*state|where are you (located|based)/)) {
        return profile.location || [addr.city, addr.region].filter(Boolean).join(", ") || "";
      }
      return "";
    }
    const text = (o) => `${o.label || ""} ${o.value || ""}`.toLowerCase();
    const find = (test) => {
      const o = options.find((opt) => test(text(opt), (opt.label || "").toLowerCase().trim()));
      return o ? o.value : "";
    };
    const DECLINE = /decline|prefer not|do not (wish|want)|don.?t (wish|want)|not to (say|disclose|answer|identify)|rather not|choose not/;
    const yesNo = (v) =>
      v === "yes"
        ? find((t, l) => /^yes\b/.test(l) || (/\byes\b/.test(l) && !/\bno\b/.test(l)))
        : v === "no"
          ? find((t, l) => /^no\b/.test(l) || /\b(not|don.?t|do not|n.t)\b/.test(l))
          : "";
    const yesNoDecline = (v) =>
      v === DECLINE_KEY ? find((t) => DECLINE.test(t)) : yesNo(v);
    const DECLINE_KEY = "decline";
    const byText = (want) => {
      const w = String(want || "").toLowerCase().trim();
      return w ? find((t, l) => l === w || t.includes(w)) : "";
    };

    if (has(/sponsor/) || has(/require.*(work )?(visa|permit)|(visa|work permit).*(require|need)/)) {
      const future = has(/future|later|down the (line|road)|ever require|at any time/);
      const now = has(/\bnow\b|currently|at this time|present/);
      if (future && now) {
        // "now or in the future": yes when either applies.
        const either =
          auth.requiresSponsorship === "yes" || auth.futureSponsorship === "yes"
            ? "yes"
            : auth.requiresSponsorship === "no" || auth.futureSponsorship === "no"
              ? "no"
              : "";
        return yesNo(either);
      }
      return yesNo(future ? auth.futureSponsorship : auth.requiresSponsorship);
    }
    if (
      has(/(legally |lawfully )?(authori[sz]ed|eligible|permitted|legal right|right) to work|work authori[sz]ation|eligib\w* to work/)
    ) {
      return yesNo(auth.authorizedToWork);
    }
    if (has(/years? of .*experience|experience.*years|length of .*experience|professional experience/)) {
      const want = String(bg.yearsExperience || "").trim();
      if (!want) return "";
      const esc = want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return (
        byText(want) ||
        find((t, l) => t.includes(want.toLowerCase()) || l.includes(want.toLowerCase()) || new RegExp(`\\b${esc}\\b`, "i").test(t))
      );
    }
    if (has(/relocat/)) return yesNo(profile.willingToRelocate);
    if (has(/hispanic|latin[oax]/)) return yesNoDecline(self.hispanic);
    if (has(/veteran|military service/)) {
      if (self.veteran === DECLINE_KEY) return find((t) => DECLINE.test(t));
      if (self.veteran === "veteran") {
        return find((t, l) => /veteran/.test(t) && !/\bnot\b|n.t a/.test(t) && !DECLINE.test(t));
      }
      if (self.veteran === "not-veteran") return find((t) => /\bnot\b|n.t a|^no\b/.test(t) && !DECLINE.test(t));
      return "";
    }
    if (has(/disabilit/)) {
      if (self.disability === DECLINE_KEY) return find((t) => DECLINE.test(t));
      if (self.disability === "yes") return find((t, l) => /^yes|have a disability|i have/.test(l) && !/\bno\b|don.?t|do not|not have/.test(l));
      if (self.disability === "no") return find((t, l) => /^no\b|don.?t have|do not have|not have a|no,? i/.test(l));
      return "";
    }
    if (has(/lgbt|sexual orientation|gender identity and/)) return yesNoDecline(self.lgbtq);
    if (has(/\bgender\b|\bsex\b/)) {
      const g = self.gender;
      if (g === DECLINE_KEY) return find((t) => DECLINE.test(t));
      if (g === "woman") return find((t, l) => /^(female|woman)\b/.test(l));
      if (g === "man") return find((t, l) => /^(male|man)\b/.test(l));
      if (g === "non-binary") return find((t) => /non.?binary|genderqueer|gender non/.test(t));
      if (g === "self-describe") return find((t) => /another|self.?describe|different|other/.test(t));
      return "";
    }
    if (has(/\brace\b|ethnic/)) {
      const r = self.race;
      if (r === DECLINE_KEY) return find((t) => DECLINE.test(t));
      if (r === "american-indian") return find((t) => /american indian|alaska/.test(t));
      if (r === "asian") return find((t) => /\basian\b/.test(t));
      if (r === "black") return find((t) => /black|african american/.test(t));
      if (r === "pacific-islander") return find((t) => /pacific|hawaiian/.test(t));
      if (r === "white") return find((t) => /\bwhite\b|caucasian/.test(t));
      if (r === "two-or-more") return find((t) => /two or more|multiple|more than one|mixed/.test(t));
      return "";
    }
    if (has(/citizenship|nationality/)) return byText(self.citizenship);
    if (has(/country of (origin|birth)/)) return byText(self.countryOfOrigin);
    if (has(/\bcountry\b/)) return byText(addr.country);
    if (has(/\b(state|province|region)\b/)) return byText(addr.region);
    if (has(/pronoun/)) return byText(profile.pronouns);
    if (has(/work (mode|arrangement|preference)|remote|on.?site|hybrid/)) {
      return byText(bg.workMode === "onsite" ? "on-site" : bg.workMode);
    }
    if (has(/employment type|job type|type of (employment|work)/)) return byText(bg.employmentType);
    return "";
  }

  // ---- text-like fields ---------------------------------------------------
  if (kind === "number" || kind === "date") {
    if (kind === "number") {
      if (has(/salary|compensation|pay expectation|expected pay/)) {
        return String(bg.desiredSalary || "").replace(/[^\d.]/g, "");
      }
      if (has(/years? of .*experience|experience.*years|years of exp/)) return bg.yearsExperience || "";
      return "";
    }
    if (has(/start date|available to start|availability|earliest/)) return auth.startDate || "";
    return "";
  }

  if (has(/linked ?in/)) return profile.linkedin || "";
  if (has(/git ?hub/)) return profile.github || "";
  if (has(/e ?mail/)) return profile.email || "";
  if (has(/phone|mobile|\btel\b|telephone/)) return profile.phone || "";
  if (has(/preferred (first )?name|nick ?name|goes by/)) return profile.preferredName || profile.firstName || "";
  if (has(/first name|given name|\bfname\b/)) return profile.firstName || "";
  if (has(/last name|family name|surname|\blname\b/)) return profile.lastName || "";
  if (has(/middle name/)) return profile.middleName || "";
  if (has(/\b(full|legal|your|candidate) name\b|^\s*name\s*$/)) return full;
  if (has(/pronoun/)) return profile.pronouns || "";
  if (has(/portfolio/)) return profile.portfolio || profile.website || "";
  if (has(/website|personal (site|page)|\burl\b/)) return profile.website || profile.portfolio || "";
  if (has(/zip|postal/)) return addr.postalCode || "";
  if (has(/address line 2|address 2|apt|suite|unit\b/)) return addr.line2 || "";
  if (has(/street|address line 1|address 1|^\s*address\s*$|mailing address/)) return addr.line1 || "";
  if (has(/\bstate\b|province|\bregion\b/) && !has(/united states/)) return addr.region || "";
  if (has(/\bcountry\b/)) return addr.country || "";
  if (has(/\bcity\b/) && addr.city) return addr.city;
  if (has(/\b(current )?(location|city)\b|city,\s*state|where are you (located|based)/)) {
    return (
      profile.location ||
      [addr.city, addr.region].filter(Boolean).join(", ") ||
      addr.city ||
      ""
    );
  }
  if (has(/current (company|employer)|present (company|employer)|\bemployer\b/)) return bg.currentCompany || "";
  if (has(/current (job )?(title|role|position)|job title/)) return bg.currentTitle || "";
  if (has(/salary|compensation|pay expectation|expected pay/)) return bg.desiredSalary || "";
  if (has(/years? of .*experience|experience.*years/)) return bg.yearsExperience || "";
  if (has(/school|university|college|institution/)) return edu.school || "";
  if (has(/\bdegree\b/)) return edu.degree || "";
  if (has(/major|field of study|discipline/)) return edu.field || "";
  if (has(/\bgpa\b|grade point/)) return edu.gpa || "";
  if (has(/graduation|graduated/)) return edu.graduation || "";
  if (has(/notice period/)) return auth.noticePeriod || "";
  if (has(/start date|available to start|availability|earliest/)) return auth.startDate || "";

  // Answer bank: only for open-ended questions, and only on a strong match.
  if ((kind === "textarea" || kind === "text") && Array.isArray(profile.answers)) {
    const STOP = new Set(["what", "why", "how", "tell", "about", "your", "you", "are", "the", "this", "that", "with", "have", "does", "please", "describe", "would", "will", "our", "for", "and", "from", "role", "position"]);
    const words = (str) =>
      String(str || "")
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP.has(w));
    const have = new Set(words(field.label));
    let best = "";
    let bestScore = 0;
    for (const a of profile.answers) {
      if (!a || !a.answer || !a.question) continue;
      const q = words(a.question);
      if (!q.length) continue;
      const hit = q.filter((w) => have.has(w)).length;
      const score = hit / q.length;
      if (hit >= 2 && score >= 0.6 && score > bestScore) {
        best = a.answer;
        bestScore = score;
      }
    }
    return best;
  }
  return "";
}

const SUCCESS_RE =
  /thank you for (applying|your (application|interest))|application (has been |was )?(submitted|received|sent)|we.?ve received your application|successfully submitted/i;

/**
 * @param {{ before: string, outcome: { url: string, text: string, invalid: string[] } }} p
 */
export function classifySubmitOutcome({ before, outcome }) {
  if (outcome.invalid?.length) {
    return {
      outcome: "blocked",
      message: `The form reported problems with: ${outcome.invalid.slice(0, 5).join(", ")}`,
    };
  }
  if (SUCCESS_RE.test(outcome.text || "")) {
    return { outcome: "submitted", message: "The page confirms your application was submitted." };
  }
  if (outcome.url && before && outcome.url !== before) {
    return {
      outcome: "unconfirmed",
      message: "The page changed after submitting, but no confirmation was detected. Check the preview or open the original.",
    };
  }
  return {
    outcome: "unconfirmed",
    message: "Submitted, but no confirmation message was detected.",
  };
}

// ---------------------------------------------------------------------------
// Page-side actions for the embedded webview. Unlike Chrome over CDP there is
// no native keyboard / file-chooser access, so values are applied with DOM
// events. They must run synchronously (the host does not await Promises).
// ---------------------------------------------------------------------------

/**
 * Apply one value to the field(s) matching `selector`.
 * @param {string} selector
 * @param {string} kind detected field kind
 * @param {string | boolean} value
 * @returns {{ ok: boolean, reason?: string }}
 */
export function applyFieldValue(selector, kind, value) {
  const fire = (el, types) => {
    for (const t of types) el.dispatchEvent(new Event(t, { bubbles: true }));
  };
  // Assign through the prototype setter so React's value tracker sees the change.
  const setNative = (el, v) => {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, v);
    else el.value = v;
  };
  const els = Array.from(document.querySelectorAll(selector));
  if (!els.length) return { ok: false, reason: "missing" };

  if (kind === "radio") {
    const want = String(value == null ? "" : value);
    const wantLower = want.toLowerCase();
    const labelOf = (n) => {
      if (n.labels && n.labels[0]) return String(n.labels[0].textContent || "").replace(/\s+/g, " ").trim();
      const wrap = n.closest("label");
      return wrap ? String(wrap.textContent || "").replace(/\s+/g, " ").trim() : "";
    };
    const el =
      els.find((n) => n.value === want) ||
      els.find((n) => String(n.value).toLowerCase() === wantLower) ||
      els.find((n) => labelOf(n).toLowerCase() === wantLower) ||
      els.find((n) => {
        const l = labelOf(n).toLowerCase();
        return l.startsWith(wantLower) || (wantLower.length > 2 && l.includes(wantLower));
      });
    if (!el) return { ok: false, reason: "no such option" };
    if (!el.checked) el.click();
    return { ok: true };
  }

  const el = els[0];
  if (kind === "checkbox") {
    const want = value === true || value === "true";
    if (Boolean(el.checked) !== want) el.click();
    return { ok: true };
  }
  if (kind === "select") {
    const want = String(value == null ? "" : value);
    if (!el.options) return { ok: false, reason: "not a select" };
    const opts = Array.from(el.options);
    const hit =
      opts.find((o) => o.value === want) ||
      opts.find((o) => String(o.textContent || "").replace(/\s+/g, " ").trim() === want) ||
      opts.find(
        (o) =>
          String(o.textContent || "")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase() === want.toLowerCase(),
      );
    if (!hit) return { ok: false, reason: "no such option" };
    setNative(el, hit.value);
    fire(el, ["input", "change"]);
    return { ok: true };
  }
  if (kind === "file" || kind === "password") {
    return { ok: false, reason: "unsupported" };
  }

  const text = String(value == null ? "" : value);
  el.focus();
  setNative(el, text);
  try {
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }),
    );
  } catch {
    fire(el, ["input"]);
  }
  fire(el, ["change"]);
  return { ok: true };
}

/** Scroll a field into view and focus it. */
export function focusFieldElement(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.scrollIntoView({ block: "center" });
  if (typeof el.focus === "function") el.focus();
  return true;
}

/** Click the first element matching `selector`. */
export function clickElement(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.click();
  return true;
}

/**
 * Attach a file to a file input (or a dropzone wrapping one) by building a
 * `File` from base64 bytes and assigning it through a DataTransfer.
 * @param {string} selector
 * @param {string} name
 * @param {string} mime
 * @param {string} b64
 * @returns {{ ok: boolean, reason?: string, method?: string }}
 */
export function attachFile(selector, name, mime, b64) {
  let target = document.querySelector(selector);
  if (!target) return { ok: false, reason: "missing" };

  let file;
  let dt;
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    file = new File([bytes], name, { type: mime });
    dt = new DataTransfer();
    dt.items.add(file);
  } catch (err) {
    return { ok: false, reason: "build: " + (err && err.message ? err.message : String(err)) };
  }

  const isFileInput = (n) =>
    n instanceof HTMLInputElement && String(n.type).toLowerCase() === "file";
  if (!isFileInput(target)) {
    const inner = target.querySelector && target.querySelector("input[type=file]");
    if (inner) target = inner;
  }

  if (isFileInput(target)) {
    try {
      target.files = dt.files;
    } catch (err) {
      return { ok: false, reason: "assign: " + (err && err.message ? err.message : String(err)) };
    }
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    return {
      ok: !!(target.files && target.files.length === 1),
      method: "input",
      reason: target.files && target.files.length === 1 ? undefined : "files did not stick",
    };
  }

  // Dropzone widgets: find a nested file input if any, else synthesize DnD.
  const nested =
    (target.querySelector && target.querySelector("input[type=file]")) ||
    (target.closest &&
      target.closest("form, [class*='upload' i], [class*='drop' i]")?.querySelector("input[type=file]"));
  if (nested && isFileInput(nested)) {
    try {
      nested.files = dt.files;
    } catch (err) {
      return { ok: false, reason: "assign: " + (err && err.message ? err.message : String(err)) };
    }
    nested.dispatchEvent(new Event("input", { bubbles: true }));
    nested.dispatchEvent(new Event("change", { bubbles: true }));
    return {
      ok: !!(nested.files && nested.files.length === 1),
      method: "nested-input",
      reason: nested.files && nested.files.length === 1 ? undefined : "files did not stick",
    };
  }

  for (const type of ["dragenter", "dragover", "drop"]) {
    let ev;
    try {
      ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
    } catch {
      ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", { value: dt });
    }
    target.dispatchEvent(ev);
  }
  // Drop path: only succeed if a nearby file input now holds a file.
  const nearby = Array.from(
    document.querySelectorAll("input[type=file]"),
  ).find((n) => n.files && n.files.length > 0 && n.files[0].name === name);
  if (nearby) return { ok: true, method: "drop" };
  return { ok: false, reason: "drop did not attach a file", method: "drop" };
}
