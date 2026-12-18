export type JobStatus =
  | "inbox"
  | "evaluate"
  | "ready"
  | "applied"
  | "interview"
  | "rejected"
  | "accepted"
  | "skip";

export type DiscoverSub = "scans" | "schedules" | "activity" | "preferences";
export type SourceKind = "companies" | "pages" | "boards";

export const PROFILE_SECTIONS = [
  "basics",
  "contact",
  "links",
  "authorization",
  "background",
  "selfid",
  "answers",
  "memory",
] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

/** The CVs area: your curated library, the master record, and the studio. */
export const CV_PARTS = ["favourites", "master", "skills", "studio"] as const;
export type CvPart = (typeof CV_PARTS)[number];

export const SETTINGS_SECTIONS = [
  "general",
  "appearance",
  "storage",
  "ai",
  "freehire",
  "tracking",
  "help",
  "data",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export type AppRoute =
  | { section: "home" }
  | { section: "pipeline"; status: JobStatus }
  | { section: "discover"; sub: DiscoverSub }
  | { section: "discover"; sub: "run"; runId: string }
  | { section: "sources"; kind: SourceKind; slug?: string }
  | { section: "cvs"; part?: CvPart }
  | { section: "profile"; part?: ProfileSection }
  | { section: "settings"; part: SettingsSection }
  | { section: "apply"; jobId: string };

export type SectionId = AppRoute["section"];

export const JOB_STATUSES: JobStatus[] = [
  "inbox",
  "evaluate",
  "ready",
  "applied",
  "interview",
  "rejected",
  "accepted",
  "skip",
];

/** Visible pipeline tabs. Evaluate is folded into Inbox (score on the row). */
export const PIPELINE_TAB_STATUSES: JobStatus[] = JOB_STATUSES.filter(
  (s) => s !== "evaluate",
);

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  inbox: "Inbox",
  evaluate: "Evaluate",
  ready: "Filtered",
  applied: "Applied",
  interview: "Interview",
  rejected: "Rejected",
  accepted: "Accepted",
  skip: "Skipped",
};

const DISCOVER_SUBS: DiscoverSub[] = ["scans", "schedules", "activity", "preferences"];
const SOURCE_KINDS: SourceKind[] = ["companies", "pages", "boards"];

/** Landing route when the app opens with no (or unknown) hash. */
export const DEFAULT_ROUTE: AppRoute = { section: "home" };

/** Page shown under the home cover / after dismissing it with nowhere else to go. */
export const DEFAULT_CONTENT_ROUTE: AppRoute = {
  section: "pipeline",
  status: "inbox",
};

function pick<T extends string>(
  list: readonly T[],
  value: string | undefined,
): T | undefined {
  const v = (value || "").toLowerCase();
  return list.find((item) => item === v);
}

/**
 * Parse `#/section/...`. Old hashes (jobs, scan, portals, filters, companies,
 * activity, explore) are redirected to their new homes so bookmarks survive.
 */
export function parseHash(hash = window.location.hash): AppRoute {
  const raw = hash.replace(/^#\/?/, "").trim();
  const parts = raw.split("/").filter(Boolean);
  const section = (parts[0] || "home").toLowerCase();
  const second = parts[1];

  switch (section) {
    case "home":
      return { section: "home" };
    case "pipeline":
    case "jobs": {
      // Legacy #/pipeline/evaluate bookmarks land on Inbox (Evaluate tab removed).
      if ((second || "").toLowerCase() === "evaluate") {
        return { section: "pipeline", status: "inbox" };
      }
      const status = pick(JOB_STATUSES, second) ?? "inbox";
      return { section: "pipeline", status };
    }
    case "discover":
    case "scan":
    case "explore": {
      if ((second || "").toLowerCase() === "run") {
        const runId = decodeURIComponent(parts[2] || "active") || "active";
        return { section: "discover", sub: "run", runId };
      }
      const legacy = (second || "").toLowerCase();
      if (legacy === "schedule") return { section: "discover", sub: "schedules" };
      return {
        section: "discover",
        sub: pick(DISCOVER_SUBS, second) ?? "scans",
      };
    }
    case "activity":
      return { section: "discover", sub: "activity" };
    case "sources": {
      const kind = pick(SOURCE_KINDS, second) ?? "companies";
      return { section: "sources", kind, slug: parts[2] || undefined };
    }
    case "companies":
      return { section: "sources", kind: "companies", slug: second || undefined };
    case "portals":
      return { section: "sources", kind: "pages" };
    case "preferences":
    case "filters":
      return { section: "discover", sub: "preferences" };
    case "cvs":
    case "cv":
      return { section: "cvs", part: pick(CV_PARTS, second) };
    case "profile":
      // CVs used to live on the profile page.
      if ((second || "").toLowerCase() === "cvs") return { section: "cvs" };
      return { section: "profile", part: pick(PROFILE_SECTIONS, second) };
    case "settings":
      return {
        section: "settings",
        part: pick(SETTINGS_SECTIONS, second) ?? "general",
      };
    case "apply":
      return second
        ? { section: "apply", jobId: decodeURIComponent(second) }
        : DEFAULT_CONTENT_ROUTE;
    default:
      return DEFAULT_ROUTE;
  }
}

export function routeToHash(route: AppRoute): string {
  switch (route.section) {
    case "home":
      return "#/home";
    case "pipeline":
      return `#/pipeline/${route.status}`;
    case "discover":
      if (route.sub === "run") {
        return `#/discover/run/${encodeURIComponent(route.runId)}`;
      }
      return route.sub === "scans" ? "#/discover" : `#/discover/${route.sub}`;
    case "sources":
      return route.slug
        ? `#/sources/${route.kind}/${route.slug}`
        : `#/sources/${route.kind}`;
    case "cvs":
      return route.part && route.part !== "favourites" ? `#/cvs/${route.part}` : "#/cvs";
    case "profile":
      return route.part ? `#/profile/${route.part}` : "#/profile";
    case "settings":
      return route.part === "general" ? "#/settings" : `#/settings/${route.part}`;
    case "apply":
      return `#/apply/${encodeURIComponent(route.jobId)}`;
  }
}

export function navigate(route: AppRoute) {
  const next = routeToHash(route);
  if (window.location.hash !== next) {
    window.location.hash = next;
  }
}
