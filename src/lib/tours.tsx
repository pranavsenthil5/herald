import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { driver, type DriveStep, type Driver } from "driver.js";
import "driver.js/dist/driver.css";
import type { AppRoute } from "@/lib/routing";

export type TourId = "welcome" | "pipeline" | "discover" | "cvs" | "profile" | "apply";

type TourDef = {
  id: TourId;
  title: string;
  description: string;
  steps: DriveStep[];
};

const SEEN_KEY = "px.tours";

/** Welcome-tour steps that should open a section before highlighting the dock. */
const WELCOME_ROUTES: Record<string, AppRoute> = {
  'dock-pipeline': { section: "pipeline", status: "inbox" },
  'dock-discover': { section: "discover", sub: "scans" },
  'dock-sources': { section: "sources", kind: "companies" },
  'dock-cvs': { section: "cvs" },
  'dock-profile': { section: "profile" },
  'dock-settings': { section: "settings", part: "general" },
};

export const TOURS: TourDef[] = [
  {
    id: "welcome",
    title: "Welcome tour",
    description: "A 1-minute look at the dock and where everything lives.",
    steps: [
      {
        popover: {
          title: "Welcome to Herald",
          description:
            "Everything here lives on your machine. This quick tour shows you around. You can leave any time with Esc.",
        },
      },
      {
        element: '[data-tour="dock-pipeline"]',
        data: { route: WELCOME_ROUTES["dock-pipeline"] },
        popover: {
          title: "Pipeline",
          description:
            "Jobs you've found, waiting for a decision. Skim, skip, or hit Apply to start an application.",
          side: "top",
        },
      },
      {
        element: '[data-tour="dock-discover"]',
        data: { route: WELCOME_ROUTES["dock-discover"] },
        popover: {
          title: "Discover",
          description: "Run scans, schedule them, and see what happened.",
          side: "top",
        },
      },
      {
        element: '[data-tour="dock-sources"]',
        data: { route: WELCOME_ROUTES["dock-sources"] },
        popover: {
          title: "Sources",
          description: "The companies, career pages and job boards that get scanned.",
          side: "top",
        },
      },
      {
        element: '[data-tour="dock-cvs"]',
        data: { route: WELCOME_ROUTES["dock-cvs"] },
        popover: {
          title: "CVs",
          description:
            "Your master CV, skill inventory, favourite documents and Studio.",
          side: "top",
        },
      },
      {
        element: '[data-tour="dock-palette"]',
        popover: {
          title: "Search and commands",
          description: "Press Cmd K any time to jump anywhere or run an action.",
          side: "top",
        },
      },
      {
        element: '[data-tour="dock-profile"]',
        data: { route: WELCOME_ROUTES["dock-profile"] },
        popover: {
          title: "Your profile",
          description: "Edit contact details, work authorization and reusable answers for applications.",
          side: "top",
        },
      },
      {
        element: '[data-tour="dock-settings"]',
        data: { route: WELCOME_ROUTES["dock-settings"] },
        popover: {
          title: "Settings",
          description: "Themes, storage, AI, and reset options.",
          side: "top",
        },
      },
    ],
  },
  {
    id: "pipeline",
    title: "Pipeline tour",
    description: "Auto-filter jobs and start applications.",
    steps: [
      {
        element: '[data-tour="pipeline-tabs"]',
        popover: {
          title: "Stages",
          description: "Jobs move from Inbox to Evaluate, then Applied, Interview and beyond.",
          side: "bottom",
        },
      },
      {
        element: '[data-tour="pipeline-list"]',
        popover: {
          title: "Job list",
          description: "Use J and K to move, Enter for details, and X to skip.",
          side: "right",
        },
      },
      {
        element: '[data-tour="pipeline-detail"]',
        popover: {
          title: "Details",
          description: "The full description and facts for the selected job.",
          side: "left",
        },
      },
      {
        element: '[data-tour="pipeline-apply"]',
        popover: {
          title: "Apply mode",
          description:
            "Press Apply (or A) to open the application with nothing else on screen.",
          side: "left",
        },
      },
    ],
  },
  {
    id: "discover",
    title: "Discover tour",
    description: "Run and schedule scans.",
    steps: [
      {
        element: '[data-tour="discover-tabs"]',
        popover: {
          title: "Scans, schedules and activity",
          description: "Switch between running scans, recurring schedules and the activity log.",
          side: "bottom",
        },
      },
      {
        element: '[data-tour="scan-start"]',
        popover: {
          title: "Start a scan",
          description: "Pick a scan type and go. New jobs land in your Pipeline inbox.",
          side: "bottom",
        },
      },
    ],
  },
  {
    id: "cvs",
    title: "CVs tour",
    description: "Master CV, skills, favourites and Studio.",
    steps: [
      {
        element: '[data-tour="cvs-tabs"]',
        popover: {
          title: "Four places",
          description:
            "Favourites are the CVs you pick from when applying. The master holds career facts. Skills records proficiency for job fit, including side work. The studio turns the master into a CV.",
          side: "bottom",
        },
      },
      {
        element: '[data-tour="cvs-main"]',
        popover: {
          title: "Start with the master",
          description:
            "Add your roles, projects, education and CV skill lines once, or import them from a CV you already have. Record years and proficiency in CVs → Skills.",
          side: "top",
        },
      },
    ],
  },
  {
    id: "profile",
    title: "Profile tour",
    description: "Fill it once, apply everywhere.",
    steps: [
      {
        element: '[data-tour="profile-sections"]',
        popover: {
          title: "Sections",
          description: "Find personal details, contacts, application answers and assistant memory in these tabs. Edits save automatically.",
          side: "bottom",
        },
      },
    ],
  },
  {
    id: "apply",
    title: "Apply mode tour",
    description: "How the focused application view works.",
    steps: [
      {
        element: '[data-tour="apply-topbar"]',
        popover: {
          title: "Focused apply mode",
          description:
            "The real application page sits on the left. Click, sign in and scroll like normal. Esc takes you back.",
          side: "bottom",
        },
      },
      {
        element: '[data-tour="apply-rail"]',
        popover: {
          title: "Assist rail",
          description: "Lists every field so you can fill or edit beside the page.",
          side: "left",
        },
      },
      {
        element: '[data-tour="apply-autofill"]',
        popover: {
          title: "Fill",
          description: "Fills from your profile, then drafts remaining answers. You review everything.",
          side: "left",
        },
      },
      {
        element: '[data-tour="apply-cv"]',
        popover: {
          title: "Choose CV",
          description: "Pick a library CV or upload a new one to attach.",
          side: "left",
        },
      },
      {
        element: '[data-tour="apply-submit"]',
        popover: {
          title: "Submit yourself",
          description: "Nothing is sent until you confirm. Press Esc to leave at any time.",
          side: "left",
        },
      },
    ],
  },
];

function readSeen(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function writeSeen(seen: Record<string, boolean>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    /* ignore */
  }
}

type TourNavigate = (route: AppRoute) => void;

/** App registers `go` here so welcome-tour steps can switch sections. */
const tourNavigateRef: { current?: TourNavigate } = {};

export function useTourNavigation(navigate: TourNavigate) {
  useEffect(() => {
    tourNavigateRef.current = navigate;
    return () => {
      if (tourNavigateRef.current === navigate) tourNavigateRef.current = undefined;
    };
  }, [navigate]);
}

type TourApi = {
  start: (id: TourId) => void;
  /** Start once per install, e.g. the first time Apply mode opens. */
  startOnce: (id: TourId) => void;
  hasSeen: (id: TourId) => boolean;
  resetAll: () => void;
  seen: Record<string, boolean>;
};

const TourContext = createContext<TourApi | null>(null);

function stepRoute(step: DriveStep): AppRoute | undefined {
  const route = step.data?.route;
  return route as AppRoute | undefined;
}

export function TourProvider({ children }: { children: ReactNode }) {
  const [seen, setSeen] = useState<Record<string, boolean>>(readSeen);
  const seenRef = useRef(seen);
  seenRef.current = seen;
  const active = useRef<Driver | null>(null);

  const markSeen = useCallback((id: TourId) => {
    const next = { ...seenRef.current, [id]: true };
    seenRef.current = next;
    setSeen(next);
    writeSeen(next);
  }, []);

  const start = useCallback(
    (id: TourId) => {
      const def = TOURS.find((t) => t.id === id);
      if (!def) return;
      active.current?.destroy();
      // Skip steps whose anchor isn't on screen so tours never dead-end.
      const steps = def.steps.filter(
        (s) => !s.element || document.querySelector(s.element as string),
      );
      if (!steps.length) return;
      const d = driver({
        showProgress: true,
        animate: true,
        smoothScroll: true,
        allowClose: true,
        overlayOpacity: 0.55,
        stagePadding: 6,
        stageRadius: 14,
        popoverClass: "px-tour",
        nextBtnText: "Next",
        prevBtnText: "Back",
        doneBtnText: "Done",
        // Keep the whole dock clear of the haze while individual buttons are spotlighted.
        allowedElements: '[data-tour="dock"]',
        steps,
        onHighlightStarted: (_el, step) => {
          const route = stepRoute(step);
          if (route) tourNavigateRef.current?.(route);
        },
        onDestroyed: () => {
          markSeen(id);
          active.current = null;
        },
      });
      active.current = d;
      d.drive();
    },
    [markSeen],
  );

  const startOnce = useCallback(
    (id: TourId) => {
      if (seenRef.current[id]) return;
      start(id);
    },
    [start],
  );

  const resetAll = useCallback(() => {
    seenRef.current = {};
    setSeen({});
    writeSeen({});
  }, []);

  useEffect(() => () => active.current?.destroy(), []);

  const value = useMemo<TourApi>(
    () => ({
      start,
      startOnce,
      hasSeen: (id) => Boolean(seen[id]),
      resetAll,
      seen,
    }),
    [start, startOnce, resetAll, seen],
  );

  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
}

export function useTours(): TourApi {
  const ctx = useContext(TourContext);
  if (!ctx) {
    return {
      start: () => {},
      startOnce: () => {},
      hasSeen: () => false,
      resetAll: () => {},
      seen: {},
    };
  }
  return ctx;
}

/** Tour that matches the current section, for the palette's "Tour this page". */
export function tourForSection(section: string): TourId | null {
  switch (section) {
    case "pipeline":
      return "pipeline";
    case "discover":
      return "discover";
    case "cvs":
      return "cvs";
    case "profile":
      return "profile";
    case "apply":
      return "apply";
    default:
      return null;
  }
}
