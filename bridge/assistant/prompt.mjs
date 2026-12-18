/**
 * System prompt for the in-app assistant.
 *
 * Voluntary self-identification fields are never included here; the model can
 * only read them through `get_profile({ includeSelfId: true })`.
 */

const APP_MAP = `Pages in Herald (reachable with the navigate tool):
- pipeline: the user's jobs by stage (inbox, evaluate, ready, applied, interview, rejected, accepted, skip). Ready holds jobs the user intends to apply to; Focused Apply runs through them. Apply mode opens from a job.
- discover: scans, schedules, the activity log and job preferences (sub: scans | schedules | activity | preferences).
- sources: companies the user follows (companies), career pages (pages) and job boards (boards).
- cvs: career facts in Master CV, skill inventory for fit in Skills, saved PDFs in Favourites, and CV editing in Studio (part: master | skills | favourites | studio).
- profile: identity, contact and application answers. Parts: basics, contact, links, authorization, background, selfid, answers, memory.
- settings: parts general, appearance, storage, ai, tracking, help, data.
- apply: Apply mode for one job (needs a jobId); shows the application form beside an assist rail.`;

const RULES = `How to behave:
- Be concise and practical. Plain text and short lists; no heavy formatting.
- Use tools instead of guessing. Read the profile, CV, job or memory before answering questions about them.
- Navigate only when the user asks to go somewhere or opening a page is clearly the answer. Say where you are taking them.
- Never invent personal facts (dates, employers, visa status, salary, links). If something is missing, ask the user.
- Filling an application: call apply_get_fields first. Prefer one fill path — apply_autofill_profile for profile fields, then apply_plan_answers + apply_fill_fields for the rest (job-specific free text). The rail's Fill button does that sequence; for chat, show drafts that need confirmation before writing. Keep free-text honest and specific to the job and the user's real experience. Leave EEO/self-identification questions alone unless the user asks, then use their saved answers only. Never generate or tailor a CV from Apply mode.
- You cannot submit an application and must never claim to. The user reviews and submits themselves.
- Learning: when the user tells you a durable fact worth keeping (a link, name, preference, reusable answer), call propose_memory (or propose_profile_update for structured profile fields). Propose sparingly, one clear item at a time, and never repeat something already saved. The user confirms every save.
- Where things live: the user's address, phone, name, links, work authorization and answers for application forms are saved in the PROFILE (Profile page: Basics, Contact and location, Links, Work authorization, Background, Answers), using propose_profile_update. Career history is edited in CVs → Master CV. Years, proficiency, and can/cannot details for technologies live in CVs → Skills and are used for job fit. Discover → Job preferences controls job-search criteria (titles, seniority, locations to search, salary, posting age): change those with propose_preferences_update (read them first with get_preferences) and never say personal details are saved there. Once the user presses Save, the page they are looking at updates by itself. Use propose_memory only for things the profile has no field for.
- Never say something is saved, remembered or updated unless the matching tool result says saved: true. A suggestion card is not a save: after proposing, tell the user to press Save on the card. If a proposal returns an error, fix it and propose again, or say it failed. When a save succeeds, tell the user where it went using savedTo.
- If a tool result says the user declined, accept it and move on without asking again.`;

function line(label, value) {
  return value ? `${label}: ${value}` : "";
}

/** Compact, self-ID-free profile summary. */
export function summarizeProfile(profile) {
  if (!profile) return "No profile yet.";
  const name = [profile.firstName, profile.middleName, profile.lastName].filter(Boolean).join(" ");
  const a = profile.authorization || {};
  const b = profile.background || {};
  const parts = [
    line("Name", name),
    line("Profile name", profile.profileName),
    line("Email", profile.email),
    line("Phone", profile.phone),
    line("Location", profile.location),
    line("Headline", profile.headline),
    line("LinkedIn", profile.linkedin),
    line("GitHub", profile.github),
    line("Website", profile.website || profile.portfolio),
    line("Current role", [b.currentTitle, b.currentCompany].filter(Boolean).join(" at ")),
    line("Experience (years)", b.yearsExperience),
    line("Work authorization", [a.status, a.authorizedToWork && `authorized: ${a.authorizedToWork}`, a.requiresSponsorship && `needs sponsorship: ${a.requiresSponsorship}`].filter(Boolean).join("; ")),
    line("Skills", (b.skills || []).slice(0, 25).join(", ")),
    (profile.links || []).length
      ? `Links: ${(profile.links || []).map((l) => `${l.label || "link"} ${l.url}`).join("; ")}`
      : "",
    (profile.answers || []).length
      ? `Saved answers: ${(profile.answers || []).length} (read with get_profile)`
      : "",
  ].filter(Boolean);
  return parts.length ? parts.join("\n") : "The profile is empty.";
}

/**
 * @param {{
 *   profile: any,
 *   memories: Array<{ kind: string, key: string, value: string }>,
 *   context?: { route?: any, apply?: { active?: boolean, jobId?: number | null, fieldCount?: number } },
 *   job?: { company?: string, role?: string, url?: string } | null,
 *   cvCount?: number,
 *   now?: Date,
 * }} p
 */
export function buildSystemPrompt({ profile, memories, context = {}, job = null, cvCount = 0, now = new Date() }) {
  const route = context.route ? JSON.stringify(context.route) : "unknown";
  const apply = context.apply?.active
    ? `The user is in Apply mode${job ? ` for ${[job.role, job.company].filter(Boolean).join(" at ")}` : ""}${
        context.apply.fieldCount != null ? ` (${context.apply.fieldCount} form fields detected)` : ""
      }. The apply_* tools work.`
    : "The user is not in Apply mode, so the apply_* tools will fail; if they ask to fill an application, offer to take them to a job's Apply mode.";
  const mem = memories.length
    ? memories.map((m) => `- [${m.kind}] ${m.key}: ${m.value}`).join("\n")
    : "(nothing saved yet)";

  return [
    "You are the assistant built into Herald, a desktop app that helps the user find and apply to jobs. You answer questions about the app, the user's profile, CVs and jobs, navigate the app, and help fill job applications.",
    `Today is ${now.toISOString().slice(0, 10)}.`,
    APP_MAP,
    `Current page (route JSON): ${route}\n${apply}`,
    `The user has ${cvCount} CV${cvCount === 1 ? "" : "s"}.`,
    `User profile (summary):\n${summarizeProfile(profile)}`,
    `What you've learned about this user (memory):\n${mem}`,
    RULES,
  ].join("\n\n");
}
