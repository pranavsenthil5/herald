export type EnvCheck = {
  id: string;
  label: string;
  severity: "required" | "recommended" | "optional" | string;
  ok: boolean;
  detail: string;
  path?: string | null;
  version?: string;
  installUrl?: string;
};

export type EnvironmentReport = {
  ok: boolean;
  product?: string;
  appRoot?: string;
  checks: EnvCheck[];
};

export type PortalEntry = {
  name: string;
  careers_url?: string;
  api?: string;
  provider?: string;
  enabled?: boolean;
  max_pages?: number;
  channel?: string;
  since_days?: number;
  notes?: string;
  [key: string]: unknown;
};

export type PortalCounts = {
  total: number;
  enabled: number;
  disabled: number;
};

export type TitleFilter = {
  positive?: string[];
  negative?: string[];
  seniority_boost?: string[];
};

export type LocationFilter = {
  allow?: string[];
  block?: string[];
  always_allow?: string[];
  [key: string]: unknown;
};

export type SalaryFilter = {
  min?: number;
  max?: number;
  currency?: string;
};

export type PortalsResponse = {
  tracked_companies: PortalEntry[];
  job_boards: PortalEntry[];
  search_queries?: unknown[];
  title_filter?: TitleFilter | null;
  location_filter?: LocationFilter | null;
  salary_filter?: SalaryFilter | null;
  max_posting_age_days?: number | null;
  counts?: {
    tracked_companies: PortalCounts;
    job_boards: PortalCounts;
  };
  bulk_changed?: number;
  import?: {
    seedPath: string;
    filtersPath: string | null;
    backup: string | null;
    dataRoot: string;
  };
};

export type JobStatus =
  | "inbox"
  | "evaluate"
  | "ready"
  | "applied"
  | "interview"
  | "rejected"
  | "accepted"
  | "skip";

export type InboxJob = {
  id?: number;
  line: number;
  done: boolean;
  status?: JobStatus;
  url: string;
  company: string;
  role: string;
  location?: string;
  compensation?: string;
  postedAt?: string;
  note?: string;
  appliedAt?: string;
  statusChangedAt?: string;
  labels?: Record<string, string>;
  externalIds?: Record<string, string>;
  evaluationId?: number;
  tailoredCvId?: string;
  hasCover?: boolean;
  /** Fit score (0–5) from the linked evaluation, when one exists. */
  score?: number;
  verdict?: string;
};

export type FreehireCapabilities = {
  jobSource: boolean;
  pullPipeline: boolean;
  pushPipeline: boolean;
  pullProfile: boolean;
  pushProfile: boolean;
  pullCv: boolean;
  pushCv: boolean;
};

export type FreehireSettings = {
  enabled: boolean;
  hasKey: boolean;
  apiKey: string;
  capabilities: FreehireCapabilities;
  searchDefaults: {
    q: string;
    countries: string;
    work_mode: string;
    seniority: string;
    posted_within_days: number;
    limit: number;
  };
  lastSyncAt: string | null;
  lastSyncSummary: Record<string, unknown> | null;
};

export type FreehireSyncSummary = {
  pulled: number;
  pushed: number;
  skipped: number;
  created: number;
  conflicts: number;
  errors: string[];
  profile?: string | null;
  cv?: string | null;
};

export type FreehireConflict = {
  id: number;
  provider: string;
  entityType: string;
  localId: string | null;
  remoteId: string | null;
  field: string;
  localValue: unknown;
  remoteValue: unknown;
  localUpdatedAt?: string | null;
  remoteUpdatedAt?: string | null;
  status: string;
  resolution?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
};

export type JobEvaluation = {
  id: number;
  jobId?: number | null;
  score?: number | null;
  verdict?: string | null;
  action?: string | null;
  band?: { id: string; label: string; decision: string; min: number } | null;
  summary?: {
    strengths?: string[];
    hardStops?: string[];
    softGaps?: string[];
    requirementMatches?: { requirement: string; priority: "required" | "preferred" | null; match: "matched" | "partial" | "missing" | null; jdEvidence: string | null; candidateEvidence: string | null }[];
    eligibility?: "explicit_conflict" | "needs_confirmation" | "no_stated_conflict" | null;
    eligibilityReason?: string | null;
    confidence?: "High" | "Medium" | "Low" | null;
    confidenceReason?: string | null;
    finalDecision?: string | null;
    yearsRequired?: { min: number; max: number } | null;
    yearsCandidate?: number | null;
    yearsDelta?: number | null;
    technicality?: "low" | "medium" | "high" | null;
    technicalityFit?: "strong" | "partial" | "weak" | null;
  } | null;
  reportMd?: string;
  provider?: string;
  model?: string;
  createdAt?: string;
};

export type WorkerLogEntry = {
  ts?: string;
  stream: "stdout" | "stderr" | string;
  line: string;
};

export type WorkerSnapshot = {
  id: string;
  kind: string;
  status: "running" | "done" | "error" | "cancelled" | string;
  phase?: string | null;
  jobId?: number | null;
  startedAt?: string;
  finishedAt?: string | null;
  error?: string | null;
  result?: unknown;
  log?: WorkerLogEntry[];
};

export type JobCounts = Record<JobStatus, number>;

export type JobDetailBlock =
  | { type: "p"; text: string }
  | { type: "h"; text: string }
  | { type: "ul"; items: string[] };

export type JobDetailSection = {
  id: string;
  key: string;
  title: string;
  collapsed: boolean;
  blocks: JobDetailBlock[];
};

export type JobDetailFacts = {
  workplace?: "remote" | "hybrid" | "onsite";
  employmentType?: string;
  yearsExperience?: { min: number; max: number };
  compensation?: string[];
};

export type JobDetail = {
  jobId: number;
  state: "ok" | "miss" | "closed";
  sections: JobDetailSection[];
  facts: JobDetailFacts;
  source: string | null;
  evidence: string | null;
  fetchedAt: string;
};

export type VerifyVerdict = "active" | "expired" | "uncertain" | "skipped";

export type VerifyInboxResult = {
  checked: number;
  active: number;
  expired: number;
  uncertain: number;
  skipped: number;
  results: Array<{
    url: string;
    id?: number;
    company?: string;
    role?: string;
    result: VerifyVerdict;
    reason?: string;
  }>;
};

export type ActivityKind =
  | "verify_run"
  | "job_expired"
  | "job_status"
  | "job_removed"
  | "scan_completed"
  | "triage_run"
  | "auto_filter_run"
  | "evaluate_run"
  | "bulk_status";

export type ActivityEntry = {
  id: number;
  ts: string;
  kind: ActivityKind;
  jobId?: number;
  url?: string;
  company?: string;
  title?: string;
  message: string;
  details?: Record<string, unknown>;
};

/** An activity that is in flight right now (not yet in the log). */
export type RunningActivity = {
  id: string;
  kind: ActivityKind;
  startedAt: string;
  title: string;
  progress?: { done: number; total: number };
  stats: { label: string; value: number }[];
  current?: string;
};

export type ScheduleIntervalUnit = "hours" | "days" | "weeks";

export type ScanSchedule = {
  id: number;
  name: string;
  enabled: boolean;
  /** Derived compat: hours equivalent of the interval. */
  cadenceHours: number;
  intervalUnit: ScheduleIntervalUnit;
  intervalEvery: number;
  preferredTime?: string | null;
  weekdays: number[];
  timezone: string;
  scanType: string;
  options: Record<string, unknown>;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  lastStatus?: string | null;
  lastMessage?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type ScanRun = {
  id?: number | string;
  timestamp?: string;
  status?: string;
  companies?: string | number;
  boards?: string | number;
  found?: string | number;
  new_added?: string | number;
  added?: string | number;
  dupes?: string | number;
  errors?: string | number;
  scanned?: string | number;
  filtered?: string | number;
  raw?: string;
  live?: boolean;
  scanType?: string;
  logs?: { stream: string; line: string }[];
  receipt?: Record<string, unknown> | null;
  [key: string]: unknown;
};

export type CompanySummary = {
  id: number;
  name: string;
  slug: string;
  website: string;
  careersUrl: string;
  notes: string;
  aliases: string[];
  tracked: boolean;
  /** True when the company follows the global tracking defaults. */
  useDefaults: boolean;
  /** Effective limits (defaults or the company's own overrides). */
  lifetimeLimit: number;
  periodLimit: number | null;
  periodDays: number;
  /** The company's own stored limits, kept while it follows the defaults. */
  customLimits: TrackingDefaults;
  blacklisted: boolean;
  counts: {
    inbox: number;
    applied: number;
    interview: number;
    rejected: number;
    accepted: number;
    skip: number;
    lifetimeApplied: number;
    periodApplied: number;
  };
  atLimit: boolean;
  bestScore: number | null;
  lastApplied?: string | null;
  /** ISO submission dates for applied-state jobs (heatmap / month strip). */
  appliedAts: string[];
  /** Applied-state jobs with no recorded submission date. */
  undatedApplied: number;
};

export type TrackingDefaults = {
  lifetimeLimit: number;
  periodLimit: number | null;
  periodDays: number;
};

export type CompanyJob = InboxJob & {
  /** Fit score (0–5) from the latest evaluation, when one exists. */
  score?: number;
  verdict?: string;
};

export type CompanyHistoryEvent = {
  id: number;
  from?: string | null;
  to: JobStatus;
  note?: string | null;
  at: string;
  role?: string;
  url?: string;
};

export type CompanyDetail = CompanySummary & {
  defaults: TrackingDefaults;
  jobs: CompanyJob[];
  history: CompanyHistoryEvent[];
  activity: { weekStart: string; applied: number }[];
  evidence?: { silenceDays?: number | null; responsiveness?: string };
};

export type YesNo = "" | "yes" | "no";

export type ProfileAddress = {
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
};

export type ProfileLink = { label: string; url: string };

export type ProfileAuthorization = {
  authorizedToWork: string;
  workCountry: string;
  requiresSponsorship: string;
  futureSponsorship: string;
  status: string;
  statusOther: string;
  expiry: string;
  startDate: string;
  noticePeriod: string;
};

export type ProfileEducation = {
  school: string;
  degree: string;
  field: string;
  graduation: string;
  gpa: string;
};

export type ProfileBackground = {
  currentTitle: string;
  currentCompany: string;
  yearsExperience: string;
  desiredSalary: string;
  salaryCurrency: string;
  workMode: string;
  employmentType: string;
  education: ProfileEducation[];
  skills: string[];
};

export type ProfileSelfId = {
  gender: string;
  race: string;
  hispanic: string;
  veteran: string;
  disability: string;
  lgbtq: string;
  countryOfOrigin: string;
  citizenship: string;
};

export type ProfileAnswer = { id: string; question: string; answer: string };

export type UserProfile = {
  version: number;
  profileName: string;
  firstName: string;
  middleName: string;
  lastName: string;
  preferredName: string;
  pronouns: string;
  email: string;
  phone: string;
  website: string;
  portfolio: string;
  linkedin: string;
  location: string;
  headline: string;
  github: string;
  bio: string;
  timezone: string;
  willingToRelocate: string;
  address: ProfileAddress;
  links: ProfileLink[];
  authorization: ProfileAuthorization;
  background: ProfileBackground;
  selfId: ProfileSelfId;
  answers: ProfileAnswer[];
};

export type ProfileState = {
  profile: UserProfile;
  onboardingCompleted: boolean;
  onboardingStep?: number;
  completeness?: number;
};

const FLAT_KEYS = [
  "profileName",
  "firstName",
  "middleName",
  "lastName",
  "preferredName",
  "pronouns",
  "email",
  "phone",
  "website",
  "portfolio",
  "linkedin",
  "location",
  "headline",
  "github",
  "bio",
  "timezone",
  "willingToRelocate",
] as const;

function blank<T extends Record<string, string>>(keys: (keyof T)[]): T {
  return Object.fromEntries(keys.map((k) => [k, ""])) as T;
}

function pick<T extends Record<string, string>>(keys: (keyof T)[], src: unknown): T {
  const out = blank<T>(keys);
  if (src && typeof src === "object" && !Array.isArray(src)) {
    const input = src as Record<string, unknown>;
    for (const k of keys) {
      if (input[k as string] != null) (out as Record<string, string>)[k as string] = String(input[k as string]).trim();
    }
  }
  return out;
}

const ADDRESS_KEYS: (keyof ProfileAddress)[] = ["line1", "line2", "city", "region", "postalCode", "country"];
const AUTH_KEYS: (keyof ProfileAuthorization)[] = [
  "authorizedToWork", "workCountry", "requiresSponsorship", "futureSponsorship",
  "status", "statusOther", "expiry", "startDate", "noticePeriod",
];
const BG_KEYS: (keyof Omit<ProfileBackground, "education" | "skills">)[] = [
  "currentTitle", "currentCompany", "yearsExperience", "desiredSalary",
  "salaryCurrency", "workMode", "employmentType",
];
const EDU_KEYS: (keyof ProfileEducation)[] = ["school", "degree", "field", "graduation", "gpa"];
const SELF_KEYS: (keyof ProfileSelfId)[] = [
  "gender", "race", "hispanic", "veteran", "disability", "lgbtq", "countryOfOrigin", "citizenship",
];

export function emptyProfile(): UserProfile {
  return coerceProfile({});
}

/** Coerce API/legacy payloads into a full UserProfile (never undefined fields). */
export function coerceProfile(value: unknown): UserProfile {
  const input = (
    value && typeof value === "object" && !Array.isArray(value) ? value : {}
  ) as Record<string, unknown>;
  const flat = Object.fromEntries(
    FLAT_KEYS.map((k) => [k, input[k] != null ? String(input[k]).trim() : ""]),
  ) as Record<(typeof FLAT_KEYS)[number], string>;
  // Legacy nickname / single name
  if (!flat.profileName && input.nickname != null) {
    flat.profileName = String(input.nickname).trim();
  }
  if (!flat.firstName && !flat.middleName && !flat.lastName && input.name != null) {
    const parts = String(input.name).trim().split(/\s+/).filter(Boolean);
    flat.firstName = parts[0] || "";
    if (parts.length === 2) flat.lastName = parts[1];
    else if (parts.length > 2) {
      flat.middleName = parts.slice(1, -1).join(" ");
      flat.lastName = parts[parts.length - 1] || "";
    }
  }
  const bg = (input.background && typeof input.background === "object" ? input.background : {}) as Record<string, unknown>;
  const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    version: 2,
    ...flat,
    address: pick<ProfileAddress>(ADDRESS_KEYS, input.address),
    links: list<ProfileLink>(input.links).map((l) => ({
      label: String(l?.label ?? ""),
      url: String(l?.url ?? ""),
    })),
    authorization: pick<ProfileAuthorization>(AUTH_KEYS, input.authorization),
    background: {
      ...pick<Omit<ProfileBackground, "education" | "skills">>(BG_KEYS, bg),
      education: list<ProfileEducation>(bg.education).map((e) => pick<ProfileEducation>(EDU_KEYS, e)),
      skills: list<unknown>(bg.skills).map((x) => String(x)).filter(Boolean),
    },
    selfId: pick<ProfileSelfId>(SELF_KEYS, input.selfId),
    answers: list<ProfileAnswer>(input.answers).map((a, i) => ({
      id: String(a?.id || `a${i + 1}`),
      question: String(a?.question ?? ""),
      answer: String(a?.answer ?? ""),
    })),
  };
}

export function profileDisplayName(profile: UserProfile): string {
  const safe = coerceProfile(profile);
  if (safe.profileName) return safe.profileName;
  const full = [safe.firstName, safe.lastName].filter(Boolean).join(" ");
  if (full) return full;
  return safe.email || "Account";
}

const DEFAULT_BRIDGE_PORT = 1470;

/** True inside the Tauri webview (packaged app / `tauri dev`). */
function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Origin for the local Node bridge. Empty in browser/Vite dev (proxy handles
 * `/api`). Absolute `http://127.0.0.1:1470` inside Tauri — there is no proxy.
 */
export function bridgeBaseUrl(): string {
  if (!isTauriRuntime()) return "";
  return `http://127.0.0.1:${DEFAULT_BRIDGE_PORT}`;
}

/** Resolve a bridge path for fetch. Absolute http(s) URLs pass through. */
export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = bridgeBaseUrl();
  if (!base) return path.startsWith("/") ? path : `/${path}`;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalized}`;
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Can't reach the local bridge (${detail}). Is Herald's bridge running?`,
    );
  }
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(
        res.ok
          ? "The local bridge returned a non-JSON response. Is Herald's bridge running?"
          : `Request failed (${res.status} ${res.statusText || "error"})`,
      );
    }
  }
  if (!res.ok) {
    const msg =
      data &&
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      (data as { error: unknown }).error
        ? String((data as { error: unknown }).error)
        : res.statusText || "Request failed";
    throw new Error(msg);
  }
  return data as T;
}

function backupHeaders(preferences: Record<string, string>) {
  return {
    "X-Herald-Backup": "1",
    "X-Herald-Backup-Preferences": encodeURIComponent(JSON.stringify(preferences)),
  };
}

export type BackupRestore = { ui: Record<string, string>; recoveryPath: string };

export const api = {
  health: () =>
    json<{
      ok: boolean;
      product?: string;
      version?: string;
      codeRoot: string;
      dataRoot: string;
      portals: string;
      pipeline: string;
      db?: string;
      database?: {
        path: string;
        schemaVersion: number;
        migrated: boolean;
        inboxClearedAt?: string | null;
      };
      environment?: EnvironmentReport;
    }>("/api/health"),
  environment: () => json<EnvironmentReport>("/api/environment"),
  portals: () => json<PortalsResponse>("/api/portals"),
  importPortals: (body: Record<string, unknown> = {}) =>
    json<PortalsResponse>("/api/portals/import", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  upsertPortal: (body: {
    kind?: "tracked_companies" | "job_boards";
    entry: PortalEntry;
    index?: number;
  }) =>
    json<PortalsResponse>("/api/portals", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  setEnabled: (body: {
    kind?: "tracked_companies" | "job_boards";
    index: number;
    enabled: boolean;
  }) =>
    json<PortalsResponse>("/api/portals/enabled", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  bulkSetEnabled: (body: {
    kind?: "tracked_companies" | "job_boards";
    enabled: boolean;
    query?: string;
    indexes?: number[];
  }) =>
    json<PortalsResponse>("/api/portals/bulk-enabled", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deletePortal: (body: {
    kind?: "tracked_companies" | "job_boards";
    index: number;
  }) =>
    json<PortalsResponse>("/api/portals", {
      method: "DELETE",
      body: JSON.stringify(body),
    }),
  updateFilters: (body: {
    title_filter?: TitleFilter | null;
    location_filter?: LocationFilter | null;
    salary_filter?: SalaryFilter | null;
    max_posting_age_days?: number | null;
  }) =>
    json<PortalsResponse>("/api/portals/filters", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  inbox: (includeDone = false) =>
    json<{ jobs: InboxJob[]; counts?: JobCounts }>(
      `/api/inbox${includeDone ? "?includeDone=1" : ""}`,
    ),
  jobs: (status?: JobStatus | "all") =>
    json<{ jobs: InboxJob[]; counts: JobCounts }>(
      status && status !== "all"
        ? `/api/jobs?status=${status}`
        : "/api/jobs",
    ),
  jobDetail: (id: number, refresh = false) =>
    json<{ detail: JobDetail }>(
      `/api/jobs/${id}/detail${refresh ? "?refresh=1" : ""}`,
    ),
  setJobStatus: (
    id: number,
    body: { status: JobStatus; note?: string; force?: boolean },
  ) =>
    json<{ job: InboxJob; counts: JobCounts }>(`/api/jobs/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  updateInbox: (body: { url: string; action: "done" | "remove" | "clear" }) =>
    json<{ ok: boolean }>("/api/inbox", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  clearInbox: () =>
    json<{ ok: boolean }>("/api/inbox", {
      method: "DELETE",
    }),
  verifyInbox: (urls?: string[]) =>
    json<VerifyInboxResult>("/api/inbox/verify", {
      method: "POST",
      body: JSON.stringify(urls?.length ? { urls } : {}),
    }),
  activity: (opts: {
    kind?: string;
    q?: string;
    before?: number;
    limit?: number;
  } = {}) => {
    const params = new URLSearchParams();
    if (opts.kind) params.set("kind", opts.kind);
    if (opts.q) params.set("q", opts.q);
    if (opts.before) params.set("before", String(opts.before));
    if (opts.limit) params.set("limit", String(opts.limit));
    const qs = params.toString();
    return json<{ entries: ActivityEntry[]; nextBefore: number | null }>(
      `/api/activity${qs ? `?${qs}` : ""}`,
    );
  },
  activityRunning: () =>
    json<{ running: RunningActivity[] }>("/api/activity/running"),
  startRunningBulk: (body: {
    id: string;
    kind: ActivityKind;
    title: string;
    total: number;
    stats?: { label: string; value: number }[];
    current?: string;
  }) =>
    json<{ run: RunningActivity }>("/api/activity/running-bulk", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateRunningBulk: (
    id: string,
    body: {
      done?: number;
      total?: number;
      current?: string | null;
      stats?: { label: string; value: number }[];
      title?: string;
    },
  ) =>
    json<{ run: RunningActivity }>(
      `/api/activity/running-bulk/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  finishRunningBulk: (id: string) =>
    json<{ run: RunningActivity | null; existed: boolean }>(
      `/api/activity/running-bulk/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  scanHistory: (limit = 50) =>
    json<{ runs: ScanRun[]; path: string }>(
      `/api/scan/history?limit=${limit}`,
    ),
  scanRun: (id: string | number) =>
    json<{ run: ScanRun; path: string }>(
      `/api/scan/history/${encodeURIComponent(String(id))}`,
    ),
  scanActive: () =>
    json<{
      active: {
        running: boolean;
        pid?: number;
        startedAt?: string;
        scanType?: string;
      } | null;
      session: ScanSession | null;
    }>("/api/scan/active"),
  cancelScan: () =>
    json<{ ok: boolean; message?: string }>("/api/scan/cancel", {
      method: "POST",
      body: "{}",
    }),
  schedules: () => json<{ schedules: ScanSchedule[]; paused: boolean }>("/api/schedules"),
  setScheduledScansPaused: (paused: boolean) =>
    json<{ paused: boolean }>("/api/schedules/pause", {
      method: "PATCH",
      body: JSON.stringify({ paused }),
    }),
  upsertSchedule: (
    body: Partial<ScanSchedule> & {
      cadenceHours?: number;
      intervalUnit?: ScheduleIntervalUnit;
      intervalEvery?: number;
    },
  ) =>
    json<{ schedule: ScanSchedule }>("/api/schedules", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteSchedule: (id: number) =>
    json<{ ok: boolean }>(`/api/schedules/${id}`, { method: "DELETE" }),
  runSchedule: (id: number) =>
    json<{
      id: number;
      ok: boolean;
      skipped?: boolean;
      reason?: string;
      exitCode?: number;
      error?: string;
    }>(`/api/schedules/${id}/run`, {
      method: "POST",
      body: "{}",
    }),
  runDueSchedules: () =>
    json<{ ran: number; results?: unknown[] }>("/api/schedules/run-due", {
      method: "POST",
      body: "{}",
    }),
  companies: (q = "") =>
    json<{ companies: CompanySummary[] }>(
      `/api/companies${q ? `?q=${encodeURIComponent(q)}` : ""}`,
    ),
  company: (slug: string) =>
    json<{ company: CompanyDetail }>(
      `/api/companies/${encodeURIComponent(slug)}`,
    ),
  upsertCompany: (body: Record<string, unknown>) =>
    json<{ company: CompanyDetail }>("/api/companies", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  trackingDefaults: () =>
    json<{ tracking: TrackingDefaults }>("/api/settings/tracking"),
  updateTrackingDefaults: (body: Partial<TrackingDefaults>) =>
    json<{ tracking: TrackingDefaults }>("/api/settings/tracking", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  importCompass: () =>
    json<{ ok: boolean; imported: number }>("/api/companies/import-compass", {
      method: "POST",
      body: "{}",
    }),
  blacklistCompany: (slug: string, blacklisted = true) =>
    json<{ company: CompanyDetail }>(
      `/api/companies/${encodeURIComponent(slug)}/blacklist`,
      {
        method: "POST",
        body: JSON.stringify({ blacklisted }),
      },
    ),
  captureJob: (body: {
    url: string;
    company?: string;
    role?: string;
    note?: string;
  }) =>
    json<{ ok: boolean; job?: InboxJob }>("/api/capture", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  linkedInImport: (text: string) =>
    json<{ ok: boolean; imported?: number }>("/api/linkedin-import", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  liveness: () =>
    json<{ ok: boolean; stdout?: string }>("/api/liveness", {
      method: "POST",
      body: "{}",
    }),
  reposts: () =>
    json<{ ok: boolean; tagged?: number; clusters?: number }>("/api/reposts", {
      method: "POST",
      body: "{}",
    }),
  validatePortals: () =>
    json<{ ok: boolean; stdout?: string; stderr?: string }>(
      "/api/portals/validate",
      { method: "POST", body: "{}" },
    ),
  verifyPortals: () =>
    json<{ ok: boolean; stdout?: string; stderr?: string }>(
      "/api/portals/verify",
      { method: "POST", body: "{}" },
    ),
  portalHealth: () =>
    json<{ latest: { company: string; status: string; timestamp: string }[] }>(
      "/api/portals/health",
    ),
  scanYield: () =>
    json<{
      runs: Record<string, unknown>[];
      historyCount: number;
      inboxCount: number;
    }>("/api/scan/yield"),
  aiSettings: () =>
    json<{
      provider: string;
      model: string;
      baseUrl: string;
      hasKey: boolean;
      codexModel?: string;
      evalPrompt?: string;
      autofillPrompt?: string;
      evalContext?: Record<string, boolean>;
      autofillContext?: Record<string, boolean>;
      evalModel?: string;
      evalCodexModel?: string;
      autofillModel?: string;
      autofillCodexModel?: string;
    }>("/api/ai/settings"),
  updateAiSettings: (body: Record<string, unknown>) =>
    json<Record<string, unknown>>("/api/ai/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  developerSettings: () => json<{ enabled: boolean }>("/api/settings/developer"),
  updateDeveloperSettings: (enabled: boolean) =>
    json<{ enabled: boolean }>("/api/settings/developer", {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }),
  codexModels: () =>
    json<{
      installed: boolean;
      models: { id: string; display: string }[];
      configModel: string;
      suggestedModel: string;
      fallbackFrom: string | null;
    }>("/api/ai/codex-models"),
  freehireSettings: () => json<FreehireSettings>("/api/freehire/settings"),
  updateFreehireSettings: (body: Record<string, unknown>) =>
    json<FreehireSettings>("/api/freehire/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  testFreehire: (body: Record<string, unknown> = {}) =>
    json<{ ok: boolean; me?: unknown }>("/api/freehire/test", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  syncFreehire: () =>
    json<{
      summary: FreehireSyncSummary;
      conflictCount: number;
      conflicts: FreehireConflict[];
    }>("/api/freehire/sync", {
      method: "POST",
      body: "{}",
    }),
  freehireConflicts: () =>
    json<{ conflicts: FreehireConflict[] }>("/api/freehire/conflicts"),
  resolveFreehireConflict: (
    id: number | string,
    choice: "local" | "remote" | "skip",
  ) =>
    json<{ conflict: FreehireConflict; applied: boolean }>(
      `/api/freehire/conflicts/${id}/resolve`,
      {
        method: "POST",
        body: JSON.stringify({ choice }),
      },
    ),
  getEvaluation: (id: number) =>
    json<{ evaluation: JobEvaluation }>(`/api/evaluations/${id}`),
  getJobEvaluation: (jobId: number) =>
    json<{ evaluation: JobEvaluation | null }>(`/api/jobs/${jobId}/evaluation`),
  getJobCover: (jobId: number) =>
    json<{ coverMd: string | null; tailoredCvId: string | null }>(
      `/api/jobs/${jobId}/cover`,
    ),
  listWorkers: () => json<{ workers: WorkerSnapshot[] }>("/api/workers"),
  getWorker: (id: string) =>
    json<{ worker: WorkerSnapshot }>(`/api/workers/${id}`),
  assistantThread: () => json<{ messages: ChatMessage[] }>("/api/assistant/thread"),
  clearAssistantThread: () => json<{ ok: boolean }>("/api/assistant/thread", { method: "DELETE" }),
  memories: (q = "", kind = "") => {
    const qs = new URLSearchParams();
    if (q) qs.set("q", q);
    if (kind) qs.set("kind", kind);
    const s = qs.toString();
    return json<{ memories: AiMemory[] }>(`/api/assistant/memory${s ? `?${s}` : ""}`);
  },
  saveMemory: (body: { kind: MemoryKind; key: string; value: string; source?: "chat" | "apply" | "user"; jobId?: number | null }) =>
    json<{ memory: AiMemory }>("/api/assistant/memory", { method: "POST", body: JSON.stringify(body) }),
  updateMemory: (id: number, body: Partial<Pick<AiMemory, "kind" | "key" | "value">>) =>
    json<{ memory: AiMemory }>(`/api/assistant/memory/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteMemory: (id: number) =>
    json<{ ok: boolean }>(`/api/assistant/memory/${id}`, { method: "DELETE" }),
  applyPreferences: (patch: Record<string, unknown>) =>
    json<{ preferences: Record<string, unknown> }>("/api/assistant/preferences", {
      method: "POST",
      body: JSON.stringify({ patch }),
    }),
  clearMemories: () => json<{ removed: number }>("/api/assistant/memory", { method: "DELETE" }),
  profile: async () => {
    const state = await json<ProfileState>("/api/profile");
    return {
      ...state,
      profile: coerceProfile(state.profile),
    };
  },
  updateProfile: async (profile: Partial<UserProfile>) => {
    const state = await json<ProfileState>("/api/profile", {
      method: "PUT",
      body: JSON.stringify({ profile }),
    });
    return {
      ...state,
      profile: coerceProfile(state.profile),
    };
  },
  completeOnboarding: async () => {
    const state = await json<ProfileState>("/api/onboarding/complete", {
      method: "POST",
      body: JSON.stringify({}),
    });
    return {
      ...state,
      profile: coerceProfile(state.profile),
    };
  },
  resetOnboarding: async () => {
    const state = await json<ProfileState>("/api/onboarding/reset", {
      method: "POST",
      body: JSON.stringify({}),
    });
    return {
      ...state,
      profile: coerceProfile(state.profile),
    };
  },
  storage: () => json<StorageUsage>("/api/storage"),
  clearStorage: async (target: string) => {
    const usage = await json<StorageUsage>("/api/storage/clear", {
      method: "POST",
      body: JSON.stringify({ target }),
    });
    // Bridge only deletes the Chrome apply profile; also wipe the embedded
    // WKWebView profile when running inside Tauri.
    if (target === "applyBrowser" && isTauriRuntime()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("apply_clear_profile");
      } catch {
        /* best effort — bridge clear already succeeded */
      }
    }
    return usage;
  },
  resetData: async (scope: ResetScope) => {
    const result = await json<{ scope: ResetScope }>("/api/reset", {
      method: "POST",
      body: JSON.stringify({ scope }),
    });
    if (scope === "everything" && isTauriRuntime()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("apply_clear_profile");
      } catch {
        /* best effort */
      }
    }
    return result;
  },
  exportData: (preferences: Record<string, string>) =>
    json<{ path: string; bytes: number }>("/api/export", {
      method: "POST",
      headers: backupHeaders(preferences),
    }),
  importData: (file: File, preferences: Record<string, string>) =>
    json<BackupRestore>("/api/import", {
      method: "POST",
      headers: { ...backupHeaders(preferences), "Content-Type": "application/octet-stream" },
      body: file,
    }),
  setOnboardingStep: (step: number) =>
    json<ProfileState>("/api/onboarding/step", {
      method: "PUT",
      body: JSON.stringify({ step }),
    }),
  cvs: () => json<{ cvs: CvInfo[] }>("/api/profile/cvs"),
  addCv: (body: { name: string; base64: string; label?: string; tags?: string[]; makeDefault?: boolean }) =>
    json<{ cv: CvInfo; cvs: CvInfo[] }>("/api/profile/cvs", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateCv: (
    id: string,
    body: { label?: string; tags?: string[]; isDefault?: boolean; favourite?: boolean; name?: string; base64?: string },
  ) =>
    json<{ cv: CvInfo; cvs: CvInfo[] }>(`/api/profile/cvs/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  rebuildCv: (id: string) =>
    json<{ cv: CvInfo; cvs: CvInfo[]; report: FitReport }>(`/api/profile/cvs/${encodeURIComponent(id)}/rebuild`, {
      method: "POST",
      body: "{}",
    }),
  cvSkills: () => json<SkillInventoryState>("/api/cv/skills"),
  saveCvSkills: (inventory: SkillInventory) =>
    json<SkillInventoryState>("/api/cv/skills", {
      method: "PUT",
      body: JSON.stringify({ inventory }),
    }),
  cvMaster: () => json<MasterState>("/api/cv/master"),
  saveCvMaster: (master: MasterCv) =>
    json<{ master: MasterCv; exists: boolean; rev: string; contactRev: string; staleIds: string[]; cvs: CvInfo[] }>("/api/cv/master", {
      method: "PUT",
      body: JSON.stringify({ master }),
    }),
  importCvMaster: (cvId?: string) =>
    json<MasterImport>("/api/cv/master/import", { method: "POST", body: JSON.stringify({ cvId }) }),
  previewCv: (recipe: CvRecipe, master?: MasterCv, signal?: AbortSignal) =>
    json<{ pdfBase64: string; report: FitReport; recipe: CvRecipe; sourceRev: string }>("/api/cv/preview", {
      method: "POST",
      body: JSON.stringify({ recipe, master }),
      signal,
    }),
  saveStudioCv: (body: { recipe: CvRecipe; label: string; favourite?: boolean; makeDefault?: boolean; replaceId?: string; expectedSourceRev?: string }) =>
    json<{ cv: CvInfo; cvs: CvInfo[]; report: FitReport }>("/api/cv/save", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteCv: (id: string) =>
    json<{ cvs: CvInfo[] }>(`/api/profile/cvs/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** CV bytes (base64); the default CV when no id is given. */
  cvFile: async (id?: string): Promise<ResumeFile | null> => {
    const res = await fetch(
      apiUrl(
        id
          ? `/api/profile/cvs/${encodeURIComponent(id)}?content=1`
          : "/api/profile/resume?content=1",
      ),
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Couldn't read the CV");
    }
    return (await res.json()) as ResumeFile;
  },
  resumeInfo: () => json<{ resume: CvInfo | null }>("/api/profile/resume"),
  /** Resume bytes (base64) for attaching to application forms. */
  resumeFile: async (): Promise<ResumeFile | null> => {
    const res = await fetch(apiUrl("/api/profile/resume?content=1"));
    if (res.status === 404) return null;
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Couldn't read the saved resume");
    }
    return (await res.json()) as ResumeFile;
  },
  uploadResume: (name: string, base64: string) =>
    json<{ resume: ResumeInfo | null }>("/api/profile/resume", {
      method: "PUT",
      body: JSON.stringify({ name, base64 }),
    }),
  deleteResume: () =>
    json<{ resume: ResumeInfo | null }>("/api/profile/resume", { method: "DELETE" }),
  startApply: (
    jobId: number,
    opts: { visible?: boolean; placement?: ApplyWindowRect | null } = {},
  ) =>
    json<{ session: ApplySession }>(`/api/jobs/${jobId}/apply/session`, {
      method: "POST",
      body: JSON.stringify(opts),
    }),
  closeApply: (sid: string) =>
    json<{ ok: boolean }>(`/api/apply/${sid}`, { method: "DELETE" }),
  setApplyField: (sid: string, index: number, value: string | boolean) =>
    json<{ session: ApplySession }>(`/api/apply/${sid}/field`, {
      method: "POST",
      body: JSON.stringify({ index, value }),
    }),
  focusApplyField: (sid: string, index: number) =>
    json<{ session: ApplySession }>(`/api/apply/${sid}/focus`, {
      method: "POST",
      body: JSON.stringify({ index }),
    }),
  applyInput: (sid: string, event: ApplyInputEvent) =>
    json<{ session: ApplySession }>(`/api/apply/${sid}/input`, {
      method: "POST",
      body: JSON.stringify(event),
    }),
  fillApplyFromProfile: (sid: string) =>
    json<{ session: ApplySession; filled: number }>(
      `/api/apply/${sid}/fill-profile`,
      { method: "POST", body: "{}" },
    ),
  uploadApplyResume: (sid: string, index: number, cvId?: string) =>
    json<{ session: ApplySession }>(`/api/apply/${sid}/upload`, {
      method: "POST",
      body: JSON.stringify({ index, cvId }),
    }),
  listApplyFieldOptions: (sid: string, index: number) =>
    json<{ session: ApplySession }>(`/api/apply/${sid}/options`, {
      method: "POST",
      body: JSON.stringify({ index }),
    }),
  planApplyAnswers: (body: {
    jobId: number;
    fields: Array<{
      index: number;
      kind: string;
      label: string;
      required?: boolean;
      options?: { value: string; label: string }[];
      value?: string | boolean;
      filled?: boolean;
      combobox?: boolean;
    }>;
    cvId?: string;
  }) =>
    json<{
      answers: Record<string, { value: string; needs_confirmation?: boolean }>;
      skipped: Array<{ index: number; reason: string }>;
    }>("/api/apply/plan-answers", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  submitApply: (sid: string, body: { confirm: boolean; force?: boolean }) =>
    json<{ session: ApplySession }>(`/api/apply/${sid}/submit`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listApplySessions: () =>
    json<{ sessions: Array<Record<string, unknown>> }>("/api/apply"),
  getUiContext: () =>
    json<{ context: Record<string, unknown>; commands: string[] }>("/api/ui/context"),
  putUiContext: (body: Record<string, unknown>) =>
    json<{ context: Record<string, unknown> }>("/api/ui/context", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  postUiCommand: (body: {
    name: string;
    arguments?: Record<string, unknown>;
    waitMs?: number;
  }) =>
    json<Record<string, unknown>>("/api/ui/command", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  completeUiCommand: (
    id: string,
    body: { ok?: boolean; result?: unknown; error?: string },
  ) =>
    json<{ command: Record<string, unknown> }>(`/api/ui/command/${id}/result`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
};

export type StorageItem = {
  id: string;
  label: string;
  bytes: number;
  clearable: boolean;
  description: string;
};

export type StorageUsage = {
  dataRoot: string;
  totalBytes: number;
  items: StorageItem[];
  counts: {
    jobs: number;
    companies: number;
    portals: number;
    scans: number;
    activity: number;
    evaluations: number;
  };
};

export type ResetScope = "preferences" | "jobs" | "profile" | "everything";

export type ResumeInfo = {
  name: string;
  mime: string;
  size: number;
  updatedAt: string;
};

export type CvInfo = {
  id: string;
  label: string;
  fileName: string;
  mime: string;
  size: number;
  createdAt: string;
  updatedAt: string;
  isDefault: boolean;
  /** Offered first when applying. The default CV is always a favourite. */
  favourite: boolean;
  tags: string[];
  kind: "uploaded" | "generated" | string;
  /** For studio CVs: `{ type: "studio", recipe, masterRev, report }`. */
  origin: Record<string, unknown> | null;
  /** Absolute path on disk for Reveal in Finder (desktop). */
  path?: string;
};

export type MasterBullet = { id: string; text: string };
export type MasterExperience = {
  id: string;
  company: string;
  role: string;
  location: string;
  start: string;
  end: string;
  current: boolean;
  bullets: MasterBullet[];
};
export type MasterProject = { id: string; name: string; url: string; tech: string; bullets: MasterBullet[] };
export type MasterEducation = {
  id: string;
  school: string;
  degree: string;
  field: string;
  location: string;
  graduation: string;
  gpa: string;
  details: string;
};
export type MasterSkillGroup = { id: string; category: string; items: string[] };
export type MasterCredit = { id: string; title: string; org: string; year: string; detail?: string };

export const SKILL_PROFICIENCY = ["exploring", "familiar", "comfortable", "strong", "expert"] as const;
export type SkillProficiency = (typeof SKILL_PROFICIENCY)[number];
export const SKILL_CAN = ["side_projects", "production", "independent", "debug", "architecture"] as const;
export type SkillCan = (typeof SKILL_CAN)[number];
export const SKILL_LIMITS = ["docs", "pairing", "rusty", "read_more"] as const;
export type SkillLimit = (typeof SKILL_LIMITS)[number];

export type InventorySkill = {
  id: string;
  name: string;
  catalogId: string;
  professionalYears: number;
  totalYears: number;
  /** Legacy alias of totalYears, kept so older readers still see a years value. */
  years: number;
  proficiency: SkillProficiency | "";
  can: SkillCan[];
  limits: SkillLimit[];
  note: string;
};

export type SkillInventory = {
  version: number;
  updatedAt: string;
  skills: InventorySkill[];
};

export type SkillInventoryState = {
  inventory: SkillInventory;
  exists: boolean;
};

/** The one structured record of your career that every generated CV is built from. */
export type MasterCv = {
  version: number;
  updatedAt: string;
  headline: string;
  summary: string;
  experience: MasterExperience[];
  projects: MasterProject[];
  education: MasterEducation[];
  skills: MasterSkillGroup[];
  certifications: MasterCredit[];
  awards: MasterCredit[];
};

export type CvRecipe = {
  paper: "letter" | "a4";
  font: "sans" | "serif";
  accent: "ink" | "blue" | "teal" | "burgundy";
  /** 0 means no page limit. */
  maxPages: 0 | 1 | 2;
  educationFirst: boolean;
  headline: string | null;
  summaryMode: "master" | "custom" | "none";
  summaryText: string;
  hidden: string[];
};

export type MasterState = {
  master: MasterCv;
  /** False until the first save; the master is then a draft seeded from the profile. */
  exists: boolean;
  rev: string;
  contactRev: string;
  recipe: CvRecipe;
};

export type MasterImport = {
  master: MasterCv;
  source: { id: string | null; label: string };
  /** Bullets whose numbers do not appear in the source CV. */
  warnings: { id: string; where: string; text: string; numbers: string[] }[];
};

export type FitReport = {
  engine: string;
  paper: "letter" | "a4";
  maxPages: number;
  pages: number;
  fits: boolean;
  level: number;
  levels: number;
  fontPt: number;
  /** How full the page budget is, in percent. */
  fill: number;
  dropped: { id: string; kind: string; label: string }[];
  attempts: number;
};

export type ResumeFile = {
  name: string;
  fileName?: string;
  id?: string;
  label?: string;
  mime: string;
  size: number;
  updatedAt: string;
  base64: string;
};

export type ApplyFieldKind =
  | "text"
  | "email"
  | "tel"
  | "url"
  | "number"
  | "date"
  | "month"
  | "time"
  | "password"
  | "textarea"
  | "select"
  | "radio"
  | "checkbox"
  | "file";

export type ApplyField = {
  index: number;
  kind: ApplyFieldKind;
  label: string;
  name: string;
  required: boolean;
  value: string | boolean;
  options?: { value: string; label: string }[];
  unsupported?: boolean;
  /** react-select / role=combobox — fill via open+type+click, not native select. */
  combobox?: boolean;
  rect?: { x: number; y: number; w: number; h: number };
};

export type ApplyFillIssue = {
  code: "fill-mismatch" | "required-empty" | "fill-unverified" | "file-missing";
  message: string;
  field?: string;
};

export type ApplySubmitResult = {
  outcome: "submitted" | "unconfirmed" | "blocked";
  message: string;
  missing?: string[];
};

export type ApplySession = {
  id: string;
  jobId: number | null;
  url: string;
  pageUrl: string;
  title: string;
  status: "loading" | "ready" | "no_form" | "error" | "submitted";
  message: string | null;
  fields: ApplyField[];
  submitLabel: string | null;
  viewport: { w: number; h: number };
  capabilities: { screenshot: boolean; upload?: boolean };
  /** True when the page is open in a real, visible browser window. */
  visible: boolean;
  /** True when the page is shown in the embedded in-app webview (Tauri). */
  embedded?: boolean;
  /** Set when a visible window was requested but couldn't be opened. */
  notice: string | null;
  submitResult: ApplySubmitResult | null;
  /** Gaps found after the last autofill / draft fill / upload. */
  fillIssues?: ApplyFillIssue[];
};

/** Screen rectangle (CSS px, global screen coordinates) for the browser window. */
export type ApplyWindowRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ApplyInputEvent =
  | { type: "click"; x: number; y: number }
  | { type: "type"; text: string }
  | { type: "key"; key: string }
  | { type: "scroll"; dy: number };

export type ApplyStreamEvent =
  | { type: "state"; session: ApplySession }
  | { type: "frame"; frame: string; width: number; height: number }
  | { type: "error"; message: string };

/** Stream page state + live frames for an apply session until aborted. */
export async function streamApply(
  sid: string,
  onEvent: (ev: ApplyStreamEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch(apiUrl(`/api/apply/${sid}/stream`), { signal });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Apply stream failed to start");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const ev = parseApplySseChunk(part);
      if (ev) onEvent(ev);
    }
  }
}

/** Parse one SSE block from the apply stream. */
export function parseApplySseChunk(part: string): ApplyStreamEvent | null {
  let event = "message";
  let data = "";
  for (const line of part.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) data += line.slice(5).trim();
  }
  if (!data) return null;
  try {
    const parsed = JSON.parse(data);
    if (event === "state") return { type: "state", session: parsed.session };
    if (event === "frame") {
      return {
        type: "frame",
        frame: parsed.frame,
        width: parsed.width,
        height: parsed.height,
      };
    }
    if (event === "error") return { type: "error", message: parsed.message };
  } catch {
    /* ignore malformed chunk */
  }
  return null;
}

export type ScanFoundOffer = {
  company: string;
  title: string;
  url: string;
  location?: string | null;
  postedAt?: string | null;
  source?: string;
  inInbox: boolean;
};

export type ScanSession = {
  running: boolean;
  startedAt?: string;
  scanType?: string;
  logs: { stream: string; line: string }[];
  offers?: ScanFoundOffer[];
  found?: number;
  added?: number;
  receipt: Record<string, unknown> | null;
  error: string | null;
  exitCode: number | null;
};

export type ScanLogEvent =
  | { type: "status"; phase: string; id?: string; workerId?: string }
  | { type: "log"; stream: "stdout" | "stderr"; line: string }
  | {
      type: "offer";
      offer: ScanFoundOffer | null;
      counts?: JobCounts | null;
      sync?: boolean;
      offers?: ScanFoundOffer[];
    }
  | {
      type: "done";
      exitCode: number;
      receipt: Record<string, unknown> | null;
      offers?: ScanFoundOffer[];
      counts?: JobCounts | null;
    }
  | { type: "error"; message: string };

export type ScanRequest = {
  scanType?: string;
  dryRun?: boolean;
  company?: string;
  since?: number | string;
  limit?: number;
  shuffle?: boolean;
  seeds?: string[];
  liveness?: boolean;
  verify?: boolean;
  postedAfter?: string;
  postedBefore?: string;
  headedFallback?: boolean;
  throttle?: boolean | number | string;
  includeBlacklisted?: boolean;
  rediscover404?: boolean;
  quiet?: boolean;
  q?: string;
  q_fields?: string;
  category?: string;
  skills?: string;
  countries?: string;
  regions?: string;
  cities?: string;
  work_mode?: string;
  seniority?: string;
  employment_type?: string;
  sort?: string;
  order?: string;
  offset?: number;
  hide_seen?: boolean;
  salary_min?: number;
  salary_max?: number;
  salary_currency?: string;
  posted_within_days?: number;
};

async function runSsePost(
  url: string,
  body: Record<string, unknown>,
  onEvent: (ev: ScanLogEvent | { type: "done"; payload: unknown }) => void,
  signal?: AbortSignal,
  failMessage = "Request failed to start",
) {
  const res = await fetch(apiUrl(url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || failMessage);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const lines = part.split("\n");
      let event = "message";
      let data = "";
      for (const line of lines) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (!data) continue;
      try {
        const parsed = JSON.parse(data);
        if (event === "status") {
          const statusEv: ScanLogEvent = {
            type: "status",
            phase: parsed.phase,
          };
          const workerId = parsed.id ?? parsed.workerId;
          if (parsed.id) statusEv.id = parsed.id;
          if (workerId) statusEv.workerId = workerId;
          onEvent(statusEv);
        } else if (event === "log")
          onEvent({ type: "log", stream: parsed.stream, line: parsed.line });
        else if (event === "done")
          onEvent({ type: "done", payload: parsed });
        else if (event === "error")
          onEvent({ type: "error", message: parsed.message });
      } catch {
        /* ignore */
      }
    }
  }
}

export async function runEvaluateStream(
  body: { jobId?: number; jdText?: string; provider?: string },
  onEvent: (
    ev:
      | ScanLogEvent
      | { type: "done"; evaluation: unknown; workerId?: string }
  ) => void,
  signal?: AbortSignal,
) {
  await runSsePost(
    "/api/evaluate",
    body,
    (ev) => {
      if (ev.type === "done" && "payload" in ev) {
        const payload = ev.payload as {
          evaluation?: unknown;
          workerId?: string;
        };
        onEvent({
          type: "done",
          evaluation: payload?.evaluation,
          workerId: payload?.workerId,
        });
      } else if (ev.type === "status") {
        // Workers include id on status; keep phase for ScanLogEvent consumers.
        onEvent(ev);
      } else if (ev.type !== "done") {
        onEvent(ev);
      }
    },
    signal,
    "Evaluate failed to start",
  );
}

export async function runWorkerStream(
  body: {
    kind: string;
    jobId?: number;
    jdText?: string;
    provider?: string;
    evaluationId?: number;
    force?: boolean;
    urls?: string[];
  },
  onEvent: (
    ev:
      | ScanLogEvent
      | {
          type: "done";
          status?: string;
          result?: unknown;
          error?: string | null;
          workerId?: string;
        }
  ) => void,
  signal?: AbortSignal,
) {
  await runSsePost(
    "/api/workers",
    body,
    (ev) => {
      if (ev.type === "done" && "payload" in ev) {
        const payload = ev.payload as {
          id?: string;
          status?: string;
          result?: unknown;
          error?: string | null;
        };
        onEvent({
          type: "done",
          status: payload?.status,
          result: payload?.result,
          error: payload?.error ?? null,
          workerId: payload?.id,
        });
      } else if (ev.type !== "done") {
        onEvent(ev);
      }
    },
    signal,
    "Worker failed to start",
  );
}

export async function runTailoredCvStream(
  body: { jobId: number; evaluationId?: number; provider?: string; force?: boolean },
  onEvent: (ev: ScanLogEvent | { type: "done"; result: unknown }) => void,
  signal?: AbortSignal,
) {
  await runSsePost(
    "/api/jobs/tailored-cv",
    body,
    (ev) => {
      if (ev.type === "done" && "payload" in ev) {
        onEvent({
          type: "done",
          result: (ev.payload as { result?: unknown })?.result,
        });
      } else if (ev.type !== "done") {
        onEvent(ev);
      }
    },
    signal,
    "Tailored CV failed to start",
  );
}

export async function runCoverStream(
  body: { jobId: number; evaluationId?: number; provider?: string },
  onEvent: (ev: ScanLogEvent | { type: "done"; result: unknown }) => void,
  signal?: AbortSignal,
) {
  await runSsePost(
    "/api/jobs/cover",
    body,
    (ev) => {
      if (ev.type === "done" && "payload" in ev) {
        onEvent({
          type: "done",
          result: (ev.payload as { result?: unknown })?.result,
        });
      } else if (ev.type !== "done") {
        onEvent(ev);
      }
    },
    signal,
    "Cover draft failed to start",
  );
}

export async function runAutoFilterStream(
  body: { urls?: string[]; limit?: number; apply?: boolean } = {},
  onEvent: (ev: ScanLogEvent | { type: "done"; result: unknown }) => void,
  signal?: AbortSignal,
) {
  await runSsePost(
    "/api/jobs/auto-filter",
    body,
    (ev) => {
      if (ev.type === "done" && "payload" in ev) {
        onEvent({
          type: "done",
          result: (ev.payload as { result?: unknown })?.result,
        });
      } else if (ev.type !== "done") {
        onEvent(ev);
      }
    },
    signal,
    "Auto-filter failed to start",
  );
}

/** @deprecated Use runAutoFilterStream. */
export const runTriageStream = runAutoFilterStream;

export async function runBulkStatusStream(
  body: {
    ids: number[];
    status: JobStatus;
    force?: boolean;
    note?: string;
  },
  onEvent: (ev: ScanLogEvent | { type: "done"; result: unknown }) => void,
  signal?: AbortSignal,
) {
  await runSsePost(
    "/api/jobs/bulk-status",
    body,
    (ev) => {
      if (ev.type === "done" && "payload" in ev) {
        onEvent({
          type: "done",
          result: (ev.payload as { result?: unknown })?.result,
        });
      } else if (ev.type !== "done") {
        onEvent(ev);
      }
    },
    signal,
    "Bulk status failed to start",
  );
}

/** Parse one SSE event block (`event:` / `data:` lines) into a scan log event. */
export function parseScanSseChunk(part: string): ScanLogEvent | null {
  const lines = part.split("\n");
  let event = "message";
  let data = "";
  for (const line of lines) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) data += line.slice(5).trim();
  }
  if (!data) return null;
  try {
    const parsed = JSON.parse(data);
    if (event === "status") {
      const statusEv: ScanLogEvent = { type: "status", phase: parsed.phase };
      const workerId = parsed.id ?? parsed.workerId;
      if (parsed.id) statusEv.id = parsed.id;
      if (workerId) statusEv.workerId = workerId;
      return statusEv;
    }
    if (event === "log")
      return { type: "log", stream: parsed.stream, line: parsed.line };
    if (event === "offer")
      return {
        type: "offer",
        offer: parsed.offer ?? null,
        counts: parsed.counts ?? null,
        sync: Boolean(parsed.sync),
        offers: Array.isArray(parsed.offers) ? parsed.offers : undefined,
      };
    if (event === "done")
      return {
        type: "done",
        exitCode: parsed.exitCode,
        receipt: parsed.receipt,
        offers: Array.isArray(parsed.offers) ? parsed.offers : undefined,
        counts: parsed.counts ?? null,
      };
    if (event === "error") return { type: "error", message: parsed.message };
  } catch {
    /* ignore malformed SSE chunk */
  }
  return null;
}

export async function runScanStream(
  body: ScanRequest,
  onEvent: (ev: ScanLogEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch(apiUrl("/api/scan"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Scan failed to start");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const ev = parseScanSseChunk(part);
      if (ev) onEvent(ev);
    }
  }
}

// ---------------------------------------------------------------------------
// Assistant
// ---------------------------------------------------------------------------

export type MemoryKind = "fact" | "link" | "preference" | "answer" | "note";

export type AiMemory = {
  id: number;
  profileId: string;
  kind: MemoryKind;
  key: string;
  value: string;
  source: "chat" | "apply" | "user";
  jobId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type ChatToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

/** OpenAI-format message; this is also what the bridge stores as the thread. */
export type ChatMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ChatToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type AssistantContext = {
  route: unknown;
  apply: { active: boolean; jobId?: number | null; fieldCount?: number };
};

export type PendingToolCall = {
  id: string;
  name: string;
  kind: "client" | "proposal";
  arguments: Record<string, unknown>;
};

export type AssistantStreamEvent =
  | { type: "text"; delta: string }
  | { type: "status"; id: string; name: string; kind: "server" | "client" | "proposal" }
  | { type: "append"; messages: ChatMessage[] }
  | { type: "pending"; calls: PendingToolCall[] }
  | { type: "done"; awaiting: boolean }
  | { type: "error"; message: string; code?: string };

/** Parse one SSE block from the assistant stream. */
export function parseAssistantSseChunk(part: string): AssistantStreamEvent | null {
  let event = "message";
  let data = "";
  for (const line of part.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) data += line.slice(5).trim();
  }
  if (!data) return null;
  try {
    const p = JSON.parse(data);
    switch (event) {
      case "text":
        return { type: "text", delta: String(p.delta ?? "") };
      case "status":
        return { type: "status", id: p.id, name: p.name, kind: p.kind };
      case "append":
        return { type: "append", messages: p.messages ?? [] };
      case "pending":
        return { type: "pending", calls: p.calls ?? [] };
      case "done":
        return { type: "done", awaiting: Boolean(p.awaiting) };
      case "error":
        return { type: "error", message: p.message || "Assistant failed", code: p.code };
    }
  } catch {
    /* ignore malformed chunk */
  }
  return null;
}

/** Run one assistant turn; events arrive as the model streams. */
export async function streamAssistantChat(
  body: { messages: ChatMessage[]; context: AssistantContext },
  onEvent: (ev: AssistantStreamEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch(apiUrl("/api/assistant/chat"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "The assistant failed to start");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const ev = parseAssistantSseChunk(part);
      if (ev) onEvent(ev);
    }
  }
}
