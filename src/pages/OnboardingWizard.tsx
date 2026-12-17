import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  Compass,
  FileText,
  Loader2,
  Map as MapIcon,
  MonitorCheck,
  Palette,
  PartyPopper,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { api, emptyProfile, type BackupRestore, type EnvCheck, type UserProfile } from "@/api";
import { BrandMark } from "@/components/BrandMark";
import { RestoreBackupButton } from "@/components/RestoreBackupButton";
import { CvDropzone, useCvs } from "@/components/profile/CvLibrary";
import { ChoiceField, Field, FormGrid, SelectField, TextField } from "@/components/form-kit";
import { TagInput } from "@/components/TagInput";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useAppearance } from "@/lib/appearance";
import { ONBOARDING_BRAND_SIZE } from "@/lib/brand";
import { YES_NO, WORK_STATUS } from "@/lib/profile-options";
import { type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Shared type scale for onboarding step titles / body copy. */
const ONBOARDING_TITLE = "text-3xl font-semibold tracking-tight sm:text-4xl";
const ONBOARDING_DESCRIPTION = "mt-2 max-w-lg text-base text-muted-foreground sm:text-lg";


type StepId =
  | "welcome"
  | "system"
  | "cv"
  | "about"
  | "authorization"
  | "wants"
  | "sources"
  | "theme"
  | "ai"
  | "done";

const STEPS: { id: StepId; label: string }[] = [
  { id: "welcome", label: "Welcome" },
  { id: "system", label: "System check" },
  { id: "cv", label: "Your CV" },
  { id: "about", label: "About you" },
  { id: "authorization", label: "Work authorization" },
  { id: "wants", label: "What you want" },
  { id: "sources", label: "Sources" },
  { id: "theme", label: "Make it yours" },
  { id: "ai", label: "AI" },
  { id: "done", label: "Ready" },
];

export type OnboardingResult = { startTour?: boolean; startScan?: boolean };

type Props = {
  initialProfile?: UserProfile;
  onComplete: (profile: UserProfile, opts?: OnboardingResult) => void;
  onRestored: (result: BackupRestore) => void;
};

type Wants = { positive: string[]; allow: string[]; salaryMin: string };

function StepShell({
  icon,
  title,
  description,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
        {icon}
      </span>
      <h1 className={ONBOARDING_TITLE}>{title}</h1>
      <p className={ONBOARDING_DESCRIPTION}>{description}</p>
      {children ? <div className="mt-7">{children}</div> : null}
    </div>
  );
}

export function OnboardingWizard({ initialProfile, onComplete, onRestored }: Props) {
  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [profile, setProfile] = useState<UserProfile>(initialProfile || emptyProfile());
  const [wants, setWants] = useState<Wants>({ positive: [], allow: [], salaryMin: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const [startTour, setStartTour] = useState(true);
  const [startScan, setStartScan] = useState(true);
  const [envChecks, setEnvChecks] = useState<EnvCheck[] | null>(null);
  const [envChecking, setEnvChecking] = useState(false);
  const [aiProvider, setAiProvider] = useState<"chatgpt" | "codex">("chatgpt");
  const [aiModel, setAiModel] = useState("gpt-4.1-mini");
  const [aiCodexModel, setAiCodexModel] = useState("");
  const [aiKey, setAiKey] = useState("");
  const [aiBaseUrl, setAiBaseUrl] = useState("https://api.openai.com/v1");
  const [aiAdvanced, setAiAdvanced] = useState(false);
  const [aiHasKey, setAiHasKey] = useState(false);
  const { cvs, setCvs } = useCvs();
  const appearance = useAppearance();
  const restored = useRef(false);

  // Resume where the user left off, and pick up any partially saved data.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [state, portals, env, ai] = await Promise.all([
          api.profile(),
          api.portals().catch(() => null),
          api.environment().catch(() => null),
          api.aiSettings().catch(() => null),
        ]);
        if (cancelled) return;
        setProfile(state.profile);
        if (portals) {
          setWants({
            positive: [...(portals.title_filter?.positive || [])],
            allow: [...(portals.location_filter?.allow || [])],
            salaryMin: portals.salary_filter?.min ? String(portals.salary_filter.min) : "",
          });
          const companies = portals.tracked_companies?.length ?? 0;
          const boards = portals.job_boards?.length ?? 0;
          if (companies + boards > 0) {
            setImportSummary(`Added ${companies} career pages and ${boards} job boards.`);
          }
        }
        if (env?.checks) setEnvChecks(env.checks);
        if (ai) {
          setAiProvider(ai.provider === "codex" ? "codex" : "chatgpt");
          setAiModel(ai.model || "gpt-4.1-mini");
          setAiCodexModel(ai.codexModel || "");
          setAiBaseUrl(ai.baseUrl || "https://api.openai.com/v1");
          setAiHasKey(Boolean(ai.hasKey));
        }
        const saved = state.onboardingStep ?? 0;
        if (!restored.current && saved > 0) {
          setStepIndex(Math.min(saved, STEPS.length - 1));
        }
      } catch {
        /* start fresh */
      } finally {
        restored.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const step = STEPS[stepIndex];
  const set = <K extends keyof UserProfile>(key: K, value: UserProfile[K]) =>
    setProfile((p) => ({ ...p, [key]: value }));

  function go(to: number) {
    setDirection(to > stepIndex ? 1 : -1);
    setStepIndex(to);
    setError(null);
    void api.setOnboardingStep(to).catch(() => {});
  }

  async function persist(): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      if (step.id === "about" || step.id === "authorization") {
        const state = await api.updateProfile(profile);
        setProfile(state.profile);
      } else if (step.id === "wants") {
        await api.updateFilters({
          title_filter: { positive: wants.positive },
          location_filter: { allow: wants.allow },
          salary_filter: {
            min: wants.salaryMin ? Number(wants.salaryMin) : 0,
            currency: "USD",
          },
        });
      } else if (step.id === "ai") {
        await api.updateAiSettings({
          provider: aiProvider,
          model: aiModel,
          baseUrl: aiBaseUrl,
          codexModel: aiCodexModel,
          ...(aiKey.trim() ? { apiKey: aiKey.trim() } : {}),
        });
        if (aiKey.trim()) {
          setAiHasKey(true);
          setAiKey("");
        }
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function refreshEnvChecks() {
    setEnvChecking(true);
    setError(null);
    try {
      const env = await api.environment();
      setEnvChecks(env.checks);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setEnvChecking(false);
    }
  }

  function validateStep(): string | null {
    switch (step.id) {
      case "system":
        if (!envChecks) return "Still checking your system…";
        if (envChecks.some((c) => c.severity === "required" && !c.ok)) {
          return "Install the required tools above, then continue.";
        }
        return null;
      case "cv":
        if (!cvs || cvs.length === 0) return "Upload at least one CV to continue.";
        return null;
      case "about": {
        if (!profile.firstName.trim()) return "First name is required.";
        if (!profile.lastName.trim()) return "Last name is required.";
        if (!profile.email.trim()) return "Email is required.";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email.trim())) {
          return "Enter a valid email address.";
        }
        if (!profile.phone.trim()) return "Phone is required.";
        if (!profile.location.trim()) return "Location is required.";
        return null;
      }
      case "authorization": {
        const a = profile.authorization;
        if (!a.status.trim()) return "Choose your current work status.";
        if (!a.workCountry.trim()) return "Enter the country you work in.";
        if (!a.authorizedToWork) return "Say whether you are authorized to work there.";
        if (!a.requiresSponsorship) return "Say whether you need sponsorship now.";
        if (!a.futureSponsorship) return "Say whether you will need sponsorship later.";
        return null;
      }
      case "wants":
        if (!wants.positive.length) return "Add at least one job title.";
        if (!wants.allow.length) return "Add at least one location.";
        return null;
      case "sources":
        if (!importSummary) return "Import the starter list to continue.";
        return null;
      case "ai":
        if (aiProvider === "chatgpt" && !aiHasKey && !aiKey.trim()) {
          return "Add your ChatGPT API key to continue.";
        }
        return null;
      default:
        return null;
    }
  }

  async function next() {
    const invalid = validateStep();
    if (invalid) {
      setError(invalid);
      return;
    }
    if (!(await persist())) return;
    go(Math.min(STEPS.length - 1, stepIndex + 1));
  }

  async function importStock() {
    setBusy(true);
    setError(null);
    try {
      const data = await api.importPortals();
      const companies = data.counts?.tracked_companies?.total ?? 0;
      const boards = data.counts?.job_boards?.total ?? 0;
      setImportSummary(`Added ${companies} career pages and ${boards} job boards.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      const state = await api.completeOnboarding();
      onComplete(state.profile, { startTour, startScan });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const displayName = profile.preferredName || profile.firstName;

  const body = useMemo(() => {
    switch (step.id) {
      case "welcome":
        return (
          <div>
            <span className="mb-5 inline-flex overflow-hidden rounded-2xl border border-border shadow-sm">
              <BrandMark size={ONBOARDING_BRAND_SIZE} className="rounded-none" />
            </span>
            <h1 className="text-balance text-5xl font-semibold tracking-tight sm:text-6xl">
              Apply to the right jobs, <span className="text-primary">faster</span>.
            </h1>
            <p className="mt-4 max-w-xl text-xl text-muted-foreground">
              Find jobs, keep them organized, and fill applications from one profile. It takes about
              two minutes to set up, and everything stays on this Mac.
            </p>
            <ul className="mt-8 grid gap-3 sm:grid-cols-3">
              {[
                { icon: Compass, t: "Discover", d: "Scans pull jobs that match you." },
                { icon: Briefcase, t: "Pipeline", d: "Auto-filter with the keyboard." },
                { icon: FileText, t: "Apply", d: "Focused mode fills forms for you." },
              ].map(({ icon: Icon, t, d }) => (
                <li key={t} className="surface p-4">
                  <Icon className="mb-2 size-5 text-primary" />
                  <p className="text-sm font-semibold">{t}</p>
                  <p className="text-sm text-muted-foreground">{d}</p>
                </li>
              ))}
            </ul>
          </div>
        );
      case "system":
        return (
          <StepShell
            icon={<MonitorCheck className="size-6" />}
            title="System check"
            description="Herald checks what's already on this Mac. Required tools must be ready before you continue; recommended and optional ones can wait."
          >
            <div className="mb-3 flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refreshEnvChecks()}
                disabled={envChecking || busy}
              >
                <RefreshCw className={cn(envChecking && "animate-spin")} />
                Refresh
              </Button>
            </div>
            <ul className="space-y-2">
              {(envChecks || []).map((c) => (
                <li
                  key={c.id}
                  className="flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm"
                >
                  {c.ok ? (
                    <Check className="mt-0.5 size-4 shrink-0 text-status-accepted" />
                  ) : (
                    <X
                      className={cn(
                        "mt-0.5 size-4 shrink-0",
                        c.severity === "required" ? "text-destructive" : "text-muted-foreground",
                      )}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-medium">{c.label}</span>
                      {c.severity === "optional" || c.severity === "recommended" ? (
                        <span className="text-xs capitalize text-muted-foreground">{c.severity}</span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block text-muted-foreground">{c.detail}</span>
                    {!c.ok && c.installUrl ? (
                      <a
                        className="mt-1 inline-block text-primary underline-offset-2 hover:underline"
                        href={c.installUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Install
                      </a>
                    ) : null}
                  </span>
                </li>
              ))}
              {!envChecks ? (
                <li className="text-sm text-muted-foreground">Checking environment…</li>
              ) : null}
            </ul>
          </StepShell>
        );
      case "cv":
        return (
          <StepShell
            icon={<FileText className="size-6" />}
            title="Add your CV"
            description="Upload the version you use most. You can keep several and choose per application later."
          >
            <CvDropzone
              compact={Boolean(cvs && cvs.length)}
              onUploaded={(_cv, all) => setCvs(all)}
            />
            {cvs && cvs.length > 0 ? (
              <ul className="mt-4 space-y-2" aria-label="Uploaded CVs">
                {cvs.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-2.5 text-sm"
                  >
                    <Check className="size-4 text-status-accepted" />
                    <span className="min-w-0 flex-1 truncate font-medium">{c.label}</span>
                    {c.isDefault ? (
                      <span className="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">
                        Default
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </StepShell>
        );
      case "about":
        return (
          <StepShell
            icon={<User className="size-6" />}
            title="Tell us about you"
            description="The basics that every application asks for. You can add the rest later in Profile."
          >
            <FormGrid>
              <TextField label="First name" value={profile.firstName} onChange={(v) => set("firstName", v)} autoComplete="given-name" autoFocus />
              <TextField label="Last name" value={profile.lastName} onChange={(v) => set("lastName", v)} autoComplete="family-name" />
              <TextField label="Email" type="email" value={profile.email} onChange={(v) => set("email", v)} autoComplete="email" />
              <TextField label="Phone" type="tel" value={profile.phone} onChange={(v) => set("phone", v)} autoComplete="tel" />
              <TextField
                label="Where are you based?"
                value={profile.location}
                onChange={(v) => set("location", v)}
                placeholder="San Francisco, CA"
              />
              <TextField label="LinkedIn" value={profile.linkedin} onChange={(v) => set("linkedin", v)} placeholder="linkedin.com/in/you" />
            </FormGrid>
          </StepShell>
        );
      case "authorization": {
        const a = profile.authorization;
        const setA = (k: keyof UserProfile["authorization"], v: string) =>
          setProfile((p) => ({ ...p, authorization: { ...p.authorization, [k]: v } }));
        return (
          <StepShell
            icon={<ShieldCheck className="size-6" />}
            title="Work authorization"
            description="Nearly every application asks about visas and sponsorship. Answer once and it's filled for you. On F-1? Choose your status below."
          >
            <FormGrid>
              <SelectField label="Current status" value={a.status} onChange={(v) => setA("status", v)} options={WORK_STATUS} />
              <TextField label="Country you work in" value={a.workCountry} onChange={(v) => setA("workCountry", v)} placeholder="United States" />
              <ChoiceField label="Authorized to work there?" value={a.authorizedToWork} onChange={(v) => setA("authorizedToWork", v)} options={YES_NO} />
              <ChoiceField label="Need sponsorship now?" value={a.requiresSponsorship} onChange={(v) => setA("requiresSponsorship", v)} options={YES_NO} />
              <ChoiceField label="Need sponsorship in the future?" value={a.futureSponsorship} onChange={(v) => setA("futureSponsorship", v)} options={YES_NO} hint="For example, OPT now and H-1B later." />
            </FormGrid>
          </StepShell>
        );
      }
      case "wants":
        return (
          <StepShell
            icon={<Compass className="size-6" />}
            title="What are you looking for?"
            description="Scans keep only jobs that fit. Change these any time in Preferences."
          >
            <div className="space-y-5">
              <Field label="Job titles" htmlFor="ob-titles" hint="Press Enter after each.">
                <TagInput
                  id="ob-titles"
                  values={wants.positive}
                  onChange={(positive) => setWants((w) => ({ ...w, positive }))}
                  placeholder="e.g. Software Engineer"
                />
              </Field>
              <Field label="Locations" htmlFor="ob-locs">
                <TagInput
                  id="ob-locs"
                  values={wants.allow}
                  onChange={(allow) => setWants((w) => ({ ...w, allow }))}
                  placeholder="e.g. Remote, New York"
                />
              </Field>
              <TextField
                label="Minimum salary (USD / year)"
                type="number"
                min={0}
                value={wants.salaryMin}
                onChange={(salaryMin) => setWants((w) => ({ ...w, salaryMin }))}
                className="max-w-xs"
              />
            </div>
          </StepShell>
        );
      case "sources":
        return (
          <StepShell
            icon={<MapIcon className="size-6" />}
            title="Where should we look?"
            description="Start with a curated list of about 200 company career pages and 30 job boards. You can add or remove sources any time."
          >
            {importSummary ? (
              <p className="flex items-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm text-accent-foreground" role="status">
                <Check className="size-4" /> {importSummary}
              </p>
            ) : (
              <Button size="lg" onClick={() => void importStock()} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
                Import the starter list
              </Button>
            )}
          </StepShell>
        );
      case "theme":
        return (
          <StepShell
            icon={<Palette className="size-6" />}
            title="Make it yours"
            description="Defaults to your system setting. You can fine-tune density and fonts later in Settings."
          >
            <Segmented<Theme>
              ariaLabel="Mode"
              value={appearance.mode}
              onChange={appearance.setMode}
              items={[
                { id: "light", label: "Light" },
                { id: "dark", label: "Dark" },
                { id: "system", label: "System" },
              ]}
            />
          </StepShell>
        );
      case "ai":
        return (
          <StepShell
            icon={<Sparkles className="size-6" />}
            title="Choose AI"
            description="Codex CLI or the ChatGPT API can evaluate jobs and draft Apply answers. The assistant still needs an API key."
          >
            <div className="space-y-4">
              <Segmented<"chatgpt" | "codex">
                ariaLabel="AI provider"
                value={aiProvider}
                onChange={setAiProvider}
                items={[
                  { id: "chatgpt", label: "ChatGPT API" },
                  { id: "codex", label: "Codex CLI" },
                ]}
              />
              {aiProvider === "chatgpt" ? (
                <Field label="Model" htmlFor="ob-ai-model">
                  <Input id="ob-ai-model" value={aiModel} onChange={(e) => setAiModel(e.target.value)} />
                </Field>
              ) : (
                <Field
                  label="Codex model"
                  htmlFor="ob-ai-codex-model"
                  hint="Leave blank to use Codex config, or the first model this account can run."
                >
                  <Input
                    id="ob-ai-codex-model"
                    value={aiCodexModel}
                    onChange={(e) => setAiCodexModel(e.target.value)}
                    placeholder="Codex default"
                  />
                </Field>
              )}
              <Field
                label={`API key${aiHasKey ? " (saved)" : ""}`}
                htmlFor="ob-ai-key"
                hint={
                  aiProvider === "codex"
                    ? "Optional for evaluation. Required later for the assistant."
                    : undefined
                }
              >
                <Input
                  id="ob-ai-key"
                  type="password"
                  value={aiKey}
                  onChange={(e) => setAiKey(e.target.value)}
                  placeholder={aiHasKey ? "••••••••" : "sk-…"}
                  autoComplete="off"
                />
              </Field>
              {aiProvider === "chatgpt" ? (
                <>
                  <button
                    type="button"
                    className="text-sm text-muted-foreground underline-offset-2 hover:underline"
                    onClick={() => setAiAdvanced((v) => !v)}
                  >
                    {aiAdvanced ? "Hide advanced" : "Advanced (base URL)"}
                  </button>
                  {aiAdvanced ? (
                    <Field label="Base URL" htmlFor="ob-ai-url">
                      <Input
                        id="ob-ai-url"
                        value={aiBaseUrl}
                        onChange={(e) => setAiBaseUrl(e.target.value)}
                      />
                    </Field>
                  ) : null}
                </>
              ) : null}
            </div>
          </StepShell>
        );
      case "done":
        return (
          <StepShell
            icon={<PartyPopper className="size-6" />}
            title={displayName ? `You're all set, ${displayName}` : "You're all set"}
            description="Your profile, preferences and sources are saved. Here's how to start."
          >
            <ul className="space-y-3">
              <li>
                <label className="surface flex cursor-pointer items-center gap-3 p-4">
                  <Checkbox checked={startScan} onCheckedChange={(v) => setStartScan(v === true)} />
                  <span>
                    <span className="block text-sm font-semibold">Run my first scan</span>
                    <span className="block text-sm text-muted-foreground">
                      Pull in jobs that match your preferences right away.
                    </span>
                  </span>
                </label>
              </li>
              <li>
                <label className="surface flex cursor-pointer items-center gap-3 p-4">
                  <Checkbox checked={startTour} onCheckedChange={(v) => setStartTour(v === true)} />
                  <span>
                    <span className="block text-sm font-semibold">Show me around</span>
                    <span className="block text-sm text-muted-foreground">
                      A 30-second tour. Replay it any time from Settings.
                    </span>
                  </span>
                </label>
              </li>
            </ul>
          </StepShell>
        );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    step.id,
    profile,
    wants,
    cvs,
    importSummary,
    busy,
    appearance,
    startScan,
    startTour,
    displayName,
    envChecks,
    envChecking,
    aiModel,
    aiKey,
    aiBaseUrl,
    aiAdvanced,
    aiHasKey,
  ]);

  const last = stepIndex === STEPS.length - 1;

  return (
    <div className="ambient flex min-h-screen flex-col bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-6 pt-8">
        <ol className="flex flex-1 items-center gap-1.5" aria-label="Setup progress">
          {STEPS.map((s, i) => (
            <li
              key={s.id}
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
              aria-current={i === stepIndex ? "step" : undefined}
              title={s.label}
            >
              <motion.div
                className="h-full rounded-full bg-primary"
                initial={false}
                animate={{ width: i <= stepIndex ? "100%" : "0%" }}
                transition={{ duration: 0.3 }}
              />
            </li>
          ))}
        </ol>
        <span className="ml-4 text-xs tabular-nums text-muted-foreground">
          {stepIndex + 1} / {STEPS.length}
        </span>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-6 py-10">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={step.id}
            custom={direction}
            initial={{ opacity: 0, x: 24 * direction }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 * direction }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            {body}
          </motion.div>
        </AnimatePresence>
        {error ? (
          <p className="mt-5 rounded-xl bg-destructive/10 px-4 py-2.5 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </main>

      <footer className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-6 pb-10">
        {step.id === "welcome" ? (
          <RestoreBackupButton disabled={busy} onBusyChange={setBusy} onRestored={onRestored} />
        ) : (
          <Button variant="ghost" onClick={() => go(stepIndex - 1)} disabled={busy}>
            <ArrowLeft /> Back
          </Button>
        )}
        <div className="flex items-center gap-2">
          {last ? (
            <Button size="lg" onClick={() => void finish()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              Enter Herald
              <ArrowRight />
            </Button>
          ) : (
            <Button size="lg" onClick={() => void next()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {step.id === "welcome" ? "Get started" : "Continue"}
              <ArrowRight />
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}
