/**
 * Assistant tools.
 *
 * Three kinds:
 *  - `server`   run here on the bridge and feed straight back to the model.
 *  - `proposal` need the user's confirmation; handed to the UI, which saves
 *               (or not) and reports back.
 *  - `client`   act on the live UI (navigate, fill the apply form); handed to
 *               the UI, which runs them and reports back.
 *
 * There is deliberately no tool that submits an application.
 */

import {
  ADDRESS_FIELDS,
  AUTHORIZATION_FIELDS,
  BACKGROUND_SCALARS,
  EDUCATION_FIELDS,
  PROFILE_FIELDS,
  SELF_ID_FIELDS,
  getProfile,
  normalizeProfile,
  validateProfile,
} from "../profile.mjs";
import { listCvs } from "../cvs.mjs";
import { PREF_LISTS, PREF_NUMBERS, getPreferences, preferencesPatchProblems } from "./preferences.mjs";
import { getCvText } from "./cv-text.mjs";
import { listInboxJobs } from "../db.mjs";
import { getCachedJdText } from "../job-details.mjs";
import { listMemories, MEMORY_KINDS, cleanMemoryInput, MemoryError } from "./memory.mjs";

const MAX_JD_CHARS = 12_000;
const MAX_JOBS = 25;

const fn = (name, description, parameters) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", additionalProperties: false, ...parameters } },
});

/** @type {Array<{ kind: "server" | "proposal" | "client", def: any }>} */
const TOOLS = [
  {
    kind: "server",
    def: fn(
      "get_profile",
      "Read the user's saved profile (name, contact, links, work authorization, background, saved answers). Voluntary self-identification data (gender, race, veteran, disability, etc.) is excluded unless includeSelfId is true; only set that when an application question asks for it.",
      { properties: { includeSelfId: { type: "boolean" } } },
    ),
  },
  {
    kind: "server",
    def: fn("list_cvs", "List the user's CVs (id, label, file name, tags, which is the default).", { properties: {} }),
  },
  {
    kind: "server",
    def: fn(
      "get_cv_text",
      "Read the text content of a CV. Omit cvId for the default CV. Use it to answer questions about experience or to write application answers.",
      { properties: { cvId: { type: "string" } } },
    ),
  },
  {
    kind: "server",
    def: fn(
      "list_jobs",
      "List jobs in the pipeline. Filter by status and/or a text query on company or role.",
      {
        properties: {
          status: { type: "string", enum: ["inbox", "evaluate", "ready", "applied", "interview", "rejected", "accepted", "skip"] },
          query: { type: "string" },
          limit: { type: "integer", minimum: 1, maximum: MAX_JOBS },
        },
      },
    ),
  },
  {
    kind: "server",
    def: fn(
      "get_job",
      "Get one job (company, role, location, status, url) with its cached job description when available.",
      { properties: { jobId: { type: "integer" } }, required: ["jobId"] },
    ),
  },
  {
    kind: "server",
    def: fn(
      "recall_memory",
      "Search what you have previously learned about the user. Everything recent is already in your context; use this to look for older items.",
      { properties: { query: { type: "string" } } },
    ),
  },
  {
    kind: "server",
    def: fn(
      "get_preferences",
      "Read the user's job-search preferences from Discover → Job preferences: titles to match or exclude, seniority, locations to allow/always allow/block, minimum salary and maximum posting age.",
      { properties: {} },
    ),
  },
  {
    kind: "proposal",
    def: fn(
      "propose_memory",
      "Propose remembering something useful about the user for future conversations (a link, a name, a preference, a reusable answer, a fact from their CV). The user is asked to confirm; nothing is saved until they do. Do not propose things already in memory or the profile.",
      {
        properties: {
          kind: { type: "string", enum: MEMORY_KINDS },
          key: { type: "string", description: "Short title, e.g. 'Portfolio site'" },
          value: { type: "string" },
        },
        required: ["kind", "key", "value"],
      },
    ),
  },
  {
    kind: "proposal",
    def: fn(
      "propose_profile_update",
      "Propose changes to the structured profile (the same data application forms are filled from). Use this for identity, contact, ADDRESS, work authorization and reusable answers. Career facts (headline, bio, current job title/company, education and skills) are owned by Master CV once saved: navigate to cvs with part master so the user can edit them there. Do not propose competing copies in profile or memory. Pass only the fields to change. Shape: top-level strings (" + PROFILE_FIELDS.join(", ") + "); address {" + ADDRESS_FIELDS.join(", ") + "} (an OBJECT with those string keys, never a single string); authorization {" + AUTHORIZATION_FIELDS.join(", ") + "}; background {" + BACKGROUND_SCALARS.join(", ") + ", skills: string[], education: [{" + EDUCATION_FIELDS.join(", ") + "}]}; links [{label, url}]; answers [{question, answer}] (send the full list). Example: {\"address\":{\"line1\":\"12 Oak St\",\"city\":\"Lansing\",\"region\":\"MI\",\"postalCode\":\"48912\",\"country\":\"United States\"}}. Unknown keys are rejected. The user must press Save before anything changes.",
      {
        properties: {
          patch: { type: "object", description: "Partial profile object." },
          summary: { type: "string", description: "One line describing the change for the confirmation card." },
        },
        required: ["patch", "summary"],
      },
    ),
  },
  {
    kind: "proposal",
    def: fn(
      "propose_preferences_update",
      "Propose changes to the user's job-search preferences (Discover → Job preferences). Use this for 'look for X roles', 'add Remote', 'exclude interns', 'minimum salary 120k'. List fields (" + Object.keys(PREF_LISTS).join(", ") + ") each take an object with add, remove and/or set arrays of strings; prefer add/remove so existing values are kept. Numbers (" + PREF_NUMBERS.join(", ") + ") take a number (maxPostingAgeDays may be null). Example: {\"titlesMustMatch\":{\"add\":[\"Software Engineer\"]},\"locationsAllow\":{\"add\":[\"Remote\"]},\"minSalaryUSD\":120000}. The user must press Save; the Job preferences tab then updates live.",
      {
        properties: {
          patch: { type: "object", description: "Preference changes." },
          summary: { type: "string", description: "One line describing the change for the confirmation card." },
        },
        required: ["patch", "summary"],
      },
    ),
  },
  {
    kind: "client",
    def: fn(
      "navigate",
      "Take the user to a page in the app. section is one of: pipeline (status), discover (sub: scans|schedules|activity|preferences), sources (kind: companies|pages|boards, optional slug), preferences, cvs (optional part: favourites|master|skills|studio), profile (optional part), settings (part), apply (jobId).",
      {
        properties: {
          section: { type: "string", enum: ["pipeline", "discover", "sources", "preferences", "cvs", "profile", "settings", "apply"] },
          status: { type: "string", enum: ["inbox", "evaluate", "ready", "applied", "interview", "rejected", "accepted", "skip"] },
          sub: { type: "string", enum: ["scans", "schedules", "activity", "preferences"] },
          kind: { type: "string", enum: ["companies", "pages", "boards"] },
          slug: { type: "string" },
          part: {
            type: "string",
            enum: [
              "basics", "contact", "links", "authorization", "background", "selfid", "answers", "memory",
              "favourites", "master", "skills", "studio",
              "general", "appearance", "storage", "ai", "tracking", "help", "data",
            ],
          },
          jobId: { type: "integer" },
        },
        required: ["section"],
      },
    ),
  },
  {
    kind: "client",
    def: fn(
      "apply_get_fields",
      "Read the fields of the application form currently open in Apply mode (index, label, kind, required, current value, options). Call this before filling.",
      { properties: {} },
    ),
  },
  {
    kind: "client",
    def: fn(
      "apply_fill_fields",
      "Fill fields of the open application form. By default only empty fields are filled; set overwrite true only when the user explicitly asked to replace existing values. Password and file fields are never filled this way. Never invent facts: ask the user instead.",
      {
        properties: {
          fields: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                index: { type: "integer" },
                value: { type: ["string", "boolean"] },
              },
              required: ["index", "value"],
            },
          },
          overwrite: { type: "boolean" },
        },
        required: ["fields"],
      },
    ),
  },
  {
    kind: "client",
    def: fn(
      "apply_attach_cv",
      "Attach one of the user's CVs to a file field of the open application form. Omit cvId for the default CV.",
      { properties: { index: { type: "integer" }, cvId: { type: "string" } }, required: ["index"] },
    ),
  },
  {
    kind: "client",
    def: fn(
      "apply_autofill_profile",
      "Run the built-in autofill: fills empty, recognised fields from the saved profile and answer bank.",
      { properties: {} },
    ),
  },
  {
    kind: "client",
    def: fn(
      "apply_plan_answers",
      "Draft answers for the open application from the user's profile, CV text, and this job's details/evaluation. Returns a gated answer map — show them to the user, then fill with apply_fill_fields. Does not generate a CV.",
      { properties: { cvId: { type: "string" } } },
    ),
  },
  {
    kind: "client",
    def: fn(
      "apply_focus_field",
      "Move the user to a specific field of the application form.",
      { properties: { index: { type: "integer" } }, required: ["index"] },
    ),
  },
];

const BY_NAME = new Map(TOOLS.map((t) => [t.def.function.name, t]));

export const TOOL_DEFS = TOOLS.map((t) => t.def);

export const FORBIDDEN_TOOL_NAMES = ["submit", "apply_submit", "submit_application"];

export function toolKind(name) {
  return BY_NAME.get(name)?.kind ?? null;
}

export function parseArgs(raw) {
  if (raw && typeof raw === "object") return raw;
  const text = String(raw || "").trim();
  if (!text) return {};
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Arguments must be an object");
  return parsed;
}

function stripSelfId(profile) {
  const { selfId: _s, ...rest } = profile;
  return rest;
}

function clip(text, max) {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);

/** Allowed leaf keys for each nested profile object. */
const NESTED = {
  address: ADDRESS_FIELDS,
  authorization: AUTHORIZATION_FIELDS,
  selfId: SELF_ID_FIELDS,
  background: [...BACKGROUND_SCALARS, "education", "skills"],
};

function scalarOk(v) {
  return typeof v === "string" || typeof v === "number" || typeof v === "boolean";
}

/**
 * Strictly check a patch against the profile's real shape. `normalizeProfile`
 * silently drops anything it doesn't recognise, which would let a "saved"
 * change vanish, so everything unknown or mis-typed is reported instead.
 * @returns {string[]} problems (empty when fine)
 */
export function profilePatchProblems(patch) {
  const problems = [];
  if (!isObj(patch)) return ["patch must be an object"];
  const top = new Set(PROFILE_FIELDS);
  const nestedKeys = Object.keys(NESTED);
  for (const [k, v] of Object.entries(patch)) {
    if (k === "version") continue;
    if (NESTED[k]) {
      if (!isObj(v)) {
        problems.push(`"${k}" must be an object with keys: ${NESTED[k].join(", ")} (not a single string)`);
        continue;
      }
      for (const [kk, vv] of Object.entries(v)) {
        if (!NESTED[k].includes(kk)) {
          problems.push(`"${k}.${kk}" isn't a profile field. Valid ${k} keys: ${NESTED[k].join(", ")}`);
        } else if (k === "background" && kk === "skills") {
          if (!Array.isArray(vv) || !vv.every((x) => typeof x === "string")) problems.push('"background.skills" must be an array of strings');
        } else if (k === "background" && kk === "education") {
          if (!Array.isArray(vv) || !vv.every(isObj)) problems.push('"background.education" must be an array of objects');
          else {
            for (const e of vv) {
              for (const ek of Object.keys(e)) {
                if (!EDUCATION_FIELDS.includes(ek)) problems.push(`"background.education[].${ek}" isn't valid. Valid keys: ${EDUCATION_FIELDS.join(", ")}`);
              }
            }
          }
        } else if (!scalarOk(vv)) {
          problems.push(`"${k}.${kk}" must be a string`);
        }
      }
    } else if (k === "links") {
      if (!Array.isArray(v) || !v.every((l) => isObj(l) && (l.url || l.label))) problems.push('"links" must be an array of {label, url}');
    } else if (k === "answers") {
      if (!Array.isArray(v) || !v.every((a) => isObj(a) && (a.question || a.answer))) problems.push('"answers" must be an array of {question, answer}');
    } else if (top.has(k)) {
      if (!scalarOk(v)) problems.push(`"${k}" must be a string`);
    } else {
      problems.push(
        `"${k}" isn't a profile field. Top-level fields: ${PROFILE_FIELDS.join(", ")}, ${["links", "answers", ...nestedKeys].join(", ")}`,
      );
    }
  }
  return problems;
}

/**
 * Validate a profile patch without saving. Returns the patch or throws with a
 * message the model can act on.
 */
export function checkProfilePatch(patch) {
  const problems = profilePatchProblems(patch);
  if (problems.length) throw new Error(`Can't apply that change: ${problems.join("; ")}`);
  const { version: _v, ...rest } = patch;
  const current = getProfile();
  const merged = { ...current };
  for (const [k, v] of Object.entries(rest)) {
    merged[k] = isObj(v) && isObj(current[k]) ? { ...current[k], ...v } : v;
  }
  const next = normalizeProfile(merged);
  validateProfile(next);
  return rest;
}

/**
 * Run a server-side tool. Always resolves with a JSON-serialisable result;
 * failures become `{ error }` so the model can recover.
 * @param {string} name
 * @param {Record<string, any>} args
 * @param {{ profileId?: string }} [ctx]
 */
export async function runServerTool(name, args, ctx = {}) {
  try {
    switch (name) {
      case "get_profile": {
        const p = getProfile();
        return args.includeSelfId === true ? p : stripSelfId(p);
      }
      case "list_cvs": {
        const cvs = await listCvs();
        return {
          cvs: cvs.map((c) => ({
            id: c.id,
            label: c.label,
            fileName: c.fileName,
            tags: c.tags,
            isDefault: c.isDefault,
            kind: c.kind,
          })),
        };
      }
      case "get_cv_text": {
        const res = await getCvText(args.cvId ? String(args.cvId) : undefined);
        return res ?? { error: "No CV found. The user hasn't uploaded one yet." };
      }
      case "list_jobs": {
        const status = args.status ? String(args.status) : undefined;
        const q = String(args.query || "").trim().toLowerCase();
        const limit = Math.max(1, Math.min(MAX_JOBS, Number(args.limit) || 15));
        const jobs = listInboxJobs(status ? { status } : { includeDone: true })
          .filter((j) => !q || `${j.company} ${j.role}`.toLowerCase().includes(q))
          .slice(0, limit)
          .map((j) => ({
            id: j.id,
            company: j.company,
            role: j.role,
            status: j.status,
            location: j.location,
            url: j.url,
          }));
        return { jobs };
      }
      case "get_job": {
        const id = Number(args.jobId);
        const job = listInboxJobs({ includeDone: true }).find((j) => j.id === id);
        if (!job) return { error: "Job not found." };
        const jd = getCachedJdText(id);
        return {
          id: job.id,
          company: job.company,
          role: job.role,
          status: job.status,
          location: job.location,
          compensation: job.compensation,
          url: job.url,
          note: job.note,
          description: jd ? clip(jd, MAX_JD_CHARS) : null,
          descriptionNote: jd ? undefined : "The job description hasn't been fetched yet; open the job in the pipeline to load it.",
        };
      }
      case "get_preferences":
        return await getPreferences();
      case "recall_memory": {
        return {
          memories: listMemories({ profileId: ctx.profileId, q: args.query, limit: 30 }).map((m) => ({
            kind: m.kind,
            key: m.key,
            value: m.value,
            updatedAt: m.updatedAt,
          })),
        };
      }
      default:
        return { error: `Unknown tool "${name}".` };
    }
  } catch (err) {
    return { error: err?.message || String(err) };
  }
}

/**
 * Validate a proposal before it reaches the user. Returns an error result for
 * the model, or null when the proposal is fine.
 */
export function validateProposal(name, args) {
  try {
    if (name === "propose_memory") {
      cleanMemoryInput({ ...args, source: "chat" });
    } else if (name === "propose_profile_update") {
      checkProfilePatch(args.patch);
    } else if (name === "propose_preferences_update") {
      const problems = preferencesPatchProblems(args.patch);
      if (problems.length) throw new Error(`Can't apply that change: ${problems.join("; ")}`);
    }
    return null;
  } catch (err) {
    return { error: err instanceof MemoryError || err instanceof Error ? err.message : String(err) };
  }
}
