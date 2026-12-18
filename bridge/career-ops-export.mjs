/**
 * Materialize career-ops User Layer files into HERALD_DATA so headless
 * evaluators (Codex / openai-eval) can read cv.md + profile.yml + _profile.md.
 *
 * Herald remains the source of truth: master CV, profile, preferences.
 * modes/_profile.md and modes/_custom.md are seeded once (prefer sibling
 * career-ops-data) and left alone afterward.
 */

import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { dataRoot, workspaceRoot } from "./paths.mjs";
import { isMasterEmpty, normalizeMaster, readMaster } from "./cv-master.mjs";
import { writeInventoryMarkdown } from "./skill-inventory.mjs";
import { getProfile, locationFromAddress } from "./profile.mjs";
import { getPreferences } from "./assistant/preferences.mjs";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2025-02" / "2025-02-15" → "Feb 2025"; other strings pass through. */
export function isoToMonth(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const m = s.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (!m) return s;
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return s;
  return `${MONTHS[idx]} ${m[1]}`;
}

function fullName(profile) {
  const parts = [profile?.firstName, profile?.middleName, profile?.lastName]
    .map((x) => String(x ?? "").trim())
    .filter(Boolean);
  if (parts.length) return parts.join(" ");
  return String(profile?.profileName || "").trim() || "Candidate";
}

function dateRangeLine(exp) {
  const start = isoToMonth(exp.start);
  if (!start) return "";
  if (exp.current) return `${start} – Present`;
  const end = isoToMonth(exp.end);
  return end ? `${start} – ${end}` : start;
}

/**
 * Serialize master + profile contact into career-ops cv.md layout.
 * @param {ReturnType<typeof normalizeMaster>} master
 * @param {Record<string, any>} profile
 */
export function masterToCareerOpsMd(master, profile = {}) {
  const m = normalizeMaster(master);
  const lines = [];
  lines.push(`# ${fullName(profile)}`);
  lines.push("");
  if (profile.email) lines.push(String(profile.email).trim());
  if (profile.linkedin) lines.push(String(profile.linkedin).trim());
  if (profile.github) lines.push(String(profile.github).trim());
  if (profile.portfolio) lines.push(String(profile.portfolio).trim());
  if (profile.website) lines.push(String(profile.website).trim());
  lines.push("");

  if (m.summary) {
    lines.push("## Professional Summary");
    lines.push("");
    lines.push(m.summary);
    lines.push("");
  }

  if (m.skills.length) {
    lines.push("## Technical Skills");
    lines.push("");
    for (const g of m.skills) {
      const label = g.category || "Skills";
      lines.push(`- **${label}:** ${g.items.join(", ")}.`);
    }
    lines.push("");
  }

  if (m.experience.length) {
    lines.push("## Work Experience");
    lines.push("");
    for (const exp of m.experience) {
      lines.push(`### ${exp.company || exp.role || "Role"}`);
      const titleBits = [];
      if (exp.role) titleBits.push(`**${exp.role}**`);
      if (exp.location) titleBits.push(exp.location);
      if (titleBits.length) {
        lines.push(
          titleBits.length === 2
            ? `${titleBits[0]} — ${titleBits[1]}`
            : titleBits[0],
        );
      }
      const dates = dateRangeLine(exp);
      if (dates) lines.push(dates);
      lines.push("");
      for (const b of exp.bullets) {
        lines.push(`- ${b.text}`);
      }
      lines.push("");
    }
  }

  if (m.projects.length) {
    lines.push("## Projects");
    lines.push("");
    for (const p of m.projects) {
      lines.push(`### ${p.name || "Project"}`);
      if (p.url) lines.push(`[Link](${p.url})`);
      if (p.tech) lines.push(p.tech);
      lines.push("");
      for (const b of p.bullets) lines.push(`- ${b.text}`);
      lines.push("");
    }
  }

  if (m.education.length) {
    lines.push("## Education");
    lines.push("");
    for (const e of m.education) {
      lines.push(`### ${e.school || "School"}`);
      const degree = [e.degree, e.field].filter(Boolean).join(" in ");
      const grad = isoToMonth(e.graduation);
      const rest = grad
        ? `Graduated ${grad}`
        : e.location || "";
      if (degree) {
        lines.push(rest ? `**${degree}** — ${rest}` : `**${degree}**`);
      } else if (rest) {
        lines.push(rest);
      }
      if (e.gpa) lines.push(`GPA: ${e.gpa}`);
      lines.push("");
      if (e.details) lines.push(`- ${e.details}`);
      lines.push("");
    }
  }

  if (m.awards.length) {
    lines.push("## Publications");
    lines.push("");
    for (const a of m.awards) {
      const detail = [a.detail, a.org, a.year].filter(Boolean).join(" — ");
      lines.push(detail ? `- **${a.title}:** ${detail}` : `- ${a.title}`);
    }
    lines.push("");
  }

  if (m.certifications.length) {
    lines.push("## Certifications");
    lines.push("");
    for (const c of m.certifications) {
      const detail = [c.detail, c.org, c.year].filter(Boolean).join(" — ");
      lines.push(detail ? `- **${c.title}:** ${detail}` : `- ${c.title}`);
    }
    lines.push("");
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function yamlStr(value) {
  const s = String(value ?? "");
  if (s === "") return '""';
  if (/^[\w.@/+-]+$/.test(s) && !/^(true|false|null|yes|no)$/i.test(s)) {
    return s;
  }
  return JSON.stringify(s);
}

function yamlList(items, indent = 2) {
  const pad = " ".repeat(indent);
  if (!items.length) return `${pad}[]`;
  return items.map((x) => `${pad}- ${yamlStr(x)}`).join("\n");
}

function countryLabel(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (/^(usa|us|united states)$/i.test(s)) return "United States";
  return s;
}

const EAD_STATUSES = new Set(["f1-stem-opt", "f1-opt"]);

function visaStatusText(auth) {
  const status = String(auth?.status || "").trim();
  const other = String(auth?.statusOther || "").trim();
  if (other) return other;
  if (!status) return "";
  const map = {
    "f1-stem-opt":
      "F-1 STEM OPT on EAD; currently work-authorized in the United States, but employers that require working without EAD or without sponsorship are a hard mismatch",
    "f1-opt":
      "F-1 OPT on EAD; currently work-authorized in the United States, but employers that require working without EAD or without sponsorship are a hard mismatch",
    citizen: "US citizen",
    "permanent-resident": "US permanent resident",
    h1b: "H-1B work authorization",
  };
  return map[status.toLowerCase()] || status.replace(/-/g, " ");
}

function authFlag(auth, key) {
  return String(auth?.[key] || "").toLowerCase() === "yes";
}

function onEadStatus(auth) {
  const status = String(auth?.status || "")
    .trim()
    .toLowerCase();
  if (EAD_STATUSES.has(status)) return true;
  const blob = `${visaStatusText(auth)} ${auth?.statusOther || ""}`.toLowerCase();
  return /\bead\b|\bopt\b|\bstem opt\b/.test(blob);
}

/**
 * Build a minimal career-ops config/profile.yml from PX profile + preferences.
 * @param {Record<string, any>} profile
 * @param {Record<string, any>} prefs
 */
export function buildProfileYml(profile, prefs = {}) {
  const name = fullName(profile);
  const location =
    String(profile.location || "").trim() ||
    locationFromAddress(profile.address) ||
    "";
  const country =
    countryLabel(profile.authorization?.workCountry) ||
    countryLabel(profile.address?.country) ||
    "United States";
  const titles = Array.isArray(prefs.titlesMustMatch)
    ? prefs.titlesMustMatch.filter(Boolean)
    : [];
  const minSalary = Number(prefs.minSalaryUSD) || 0;
  const needsSponsorship = authFlag(profile.authorization, "requiresSponsorship");
  const needsFutureSponsorship = authFlag(
    profile.authorization,
    "futureSponsorship",
  );
  const onEad = onEadStatus(profile.authorization);
  const authYes = authFlag(profile.authorization, "authorizedToWork");
  const authorizedIn = authYes ? [country] : [];
  const visa = visaStatusText(profile.authorization);

  const lines = [];
  lines.push("# Auto-generated by Herald from Profile + Preferences.");
  lines.push("# Do not edit by hand — rewrite on every evaluate/cover/tailor run.");
  lines.push("");
  lines.push("candidate:");
  lines.push(`  full_name: ${yamlStr(name)}`);
  lines.push(`  email: ${yamlStr(profile.email || "")}`);
  lines.push(`  phone: ${yamlStr(profile.phone || "")}`);
  lines.push(`  location: ${yamlStr(location || "Not provided")}`);
  lines.push(`  linkedin: ${yamlStr(profile.linkedin || "")}`);
  lines.push(`  portfolio_url: ${yamlStr(profile.portfolio || profile.website || "")}`);
  lines.push(`  github: ${yamlStr(profile.github || "")}`);
  if (profile.headline) lines.push(`  title: ${yamlStr(profile.headline)}`);
  if (profile.background?.yearsExperience) {
    lines.push(
      `  years_of_experience: ${yamlStr(profile.background.yearsExperience)}`,
    );
  }
  lines.push("");
  lines.push("target_roles:");
  lines.push("  primary:");
  lines.push(titles.length ? yamlList(titles, 4) : '    - "Software Engineer"');
  lines.push("  archetypes: []");
  lines.push("");
  lines.push("narrative:");
  lines.push(`  headline: ${yamlStr(profile.headline || profile.bio || "")}`);
  lines.push('  exit_story: ""');
  lines.push("  superpowers: []");
  lines.push("  proof_points: []");
  lines.push("");
  lines.push("compensation:");
  if (minSalary > 0) {
    lines.push(
      `  target_range: ${yamlStr(`USD ${minSalary.toLocaleString("en-US")} minimum`)}`,
    );
    lines.push(`  currency: USD`);
    lines.push(`  minimum: ${yamlStr(String(minSalary))}`);
  } else {
    lines.push('  target_range: ""');
    lines.push("  currency: USD");
    lines.push('  minimum: ""');
  }
  lines.push('  location_flexibility: ""');
  lines.push("");
  lines.push("location:");
  lines.push(`  country: ${yamlStr(country)}`);
  lines.push(`  city: ${yamlStr(profile.address?.city || "")}`);
  lines.push(`  timezone: ${yamlStr(profile.timezone || "")}`);
  lines.push(`  visa_status: ${yamlStr(visa)}`);
  lines.push("  authorized_in:");
  lines.push(authorizedIn.length ? yamlList(authorizedIn, 4) : "    []");
  lines.push(`  needs_sponsorship: ${needsSponsorship}`);
  lines.push(`  needs_future_sponsorship: ${needsFutureSponsorship}`);
  lines.push(`  on_ead: ${onEad}`);
  lines.push("");
  lines.push("language:");
  lines.push("  output: en");
  lines.push("");
  lines.push("spend_tier: standard");
  lines.push("");
  return lines.join("\n");
}

function stubProfileMd(profile, prefs) {
  const titles = (prefs.titlesMustMatch || []).join(", ") || "software engineering roles";
  const min = Number(prefs.minSalaryUSD) || 0;
  const auth = profile.authorization || {};
  const visa = visaStatusText(auth) || "not stated";
  const needsNow = authFlag(auth, "requiresSponsorship");
  const needsLater = authFlag(auth, "futureSponsorship");
  const onEad = onEadStatus(auth);
  const sponsorshipLine = [
    `Needs sponsorship now: ${needsNow ? "yes" : "no"}`,
    `Needs sponsorship later: ${needsLater ? "yes" : "no"}`,
    `On EAD/OPT: ${onEad ? "yes" : "no"}`,
  ].join(". ");
  return `# User Profile Context

## Your Target Roles
${titles}. Prefer roles matching Preferences title filters.

## Your Adaptive Framing
Frame claims only from cv.md. Do not invent metrics or authorship. Skill inventory is fit evidence only and is not CV authorship.

## Your Comp Targets
${min > 0 ? `USD ${min.toLocaleString("en-US")} annual minimum from Preferences.` : "No compensation floor set in Preferences."}

## Your Location Policy
${visa}. ${sponsorshipLine}.
Work authorization and sponsorship come from Profile / profile.yml.
In evaluations: JD language requiring work without EAD and/or without sponsorship is a hard stop (Skip) when On EAD/OPT is yes, or either sponsorship answer is yes. Being currently authorized to work does not cancel that clash.
`;
}

function stubCustomMd() {
  return `# Local job-search workflow rules

- Never submit applications or send messages on the user's behalf.
- Prefer facts from cv.md and Profile over improvisation.
`;
}

async function seedModeFile(destRel, siblingRel, stubFn, seeded) {
  const dest = join(dataRoot(), destRel);
  if (existsSync(dest)) return;
  await mkdir(join(dest, ".."), { recursive: true });
  const sibling = join(workspaceRoot, "career-ops-data", siblingRel);
  if (existsSync(sibling)) {
    await copyFile(sibling, dest);
    seeded.push(destRel);
    return;
  }
  await writeFile(dest, stubFn(), "utf8");
  seeded.push(destRel);
}

/**
 * Write career-ops User Layer files under dataRoot().
 * @param {{ master?: ReturnType<typeof normalizeMaster>, profile?: Record<string, any>, prefs?: Record<string, any> }} [opts]
 *        Optional overrides for tests; production reads live stores.
 */
export async function exportCareerOpsUserLayer(opts = {}) {
  const root = dataRoot();
  let master = opts.master;
  if (!master) {
    const read = await readMaster();
    master = read.master;
  } else {
    master = normalizeMaster(master);
  }

  if (isMasterEmpty(master)) {
    const err = new Error(
      "Master CV is empty — add experience or a summary in CVs → Master before evaluating.",
    );
    err.code = "EMPTY_MASTER_CV";
    err.status = 400;
    throw err;
  }

  const profile = opts.profile ?? getProfile();
  let prefs = opts.prefs;
  if (!prefs) {
    try {
      prefs = await getPreferences();
    } catch {
      prefs = {};
    }
  }

  const seeded = [];
  const cvPath = join(root, "cv.md");
  const profileYmlPath = join(root, "config", "profile.yml");
  const profileMdPath = join(root, "modes", "_profile.md");
  const customMdPath = join(root, "modes", "_custom.md");

  await mkdir(join(root, "config"), { recursive: true });
  await mkdir(join(root, "modes"), { recursive: true });

  await writeFile(cvPath, masterToCareerOpsMd(master, profile), "utf8");
  await writeFile(profileYmlPath, buildProfileYml(profile, prefs), "utf8");
  const inventory = await writeInventoryMarkdown();

  await seedModeFile(
    "modes/_profile.md",
    "modes/_profile.md",
    () => stubProfileMd(profile, prefs),
    seeded,
  );
  await seedModeFile(
    "modes/_custom.md",
    "modes/_custom.md",
    () => stubCustomMd(),
    seeded,
  );

  return {
    cvPath,
    profileYmlPath,
    profileMdPath,
    customMdPath,
    inventoryPath: inventory.path,
    seeded,
  };
}

/** One-line summary for eval logs. */
export function exportSummaryLine(result) {
  const parts = ["cv.md", "config/profile.yml", "skill-inventory.md"];
  if (result.seeded?.length) {
    parts.push(`seeded ${result.seeded.join(", ")}`);
  }
  return `Exported career-ops user layer (${parts.join(", ")})`;
}
