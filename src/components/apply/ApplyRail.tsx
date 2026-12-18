import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  PartyPopper,
  Send,
  SkipForward,
  TriangleAlert,
} from "lucide-react";
import type { CvInfo, InboxJob, UserProfile } from "@/api";
import { ApplyActions } from "@/components/apply/ApplyActions";
import { ApplyAnswerBank } from "@/components/apply/ApplyAnswerBank";
import { ApplyCompanyBrief } from "@/components/apply/ApplyCompanyBrief";
import { ApplyEvaluation } from "@/components/apply/ApplyEvaluation";
import { ApplyJobBrief } from "@/components/apply/ApplyJobBrief";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ApplyState } from "@/components/apply/useApplySession";
import { openExternal } from "@/lib/native";

const TAB_KEY = "px.applyRailTab";
const TAB_VALUES = ["answers", "job", "evaluation", "company"] as const;
type RailTab = (typeof TAB_VALUES)[number];

function readTab(): RailTab {
  try {
    const v = localStorage.getItem(TAB_KEY);
    if (v === "assist") return "answers";
    if (v && (TAB_VALUES as readonly string[]).includes(v)) return v as RailTab;
  } catch {
    /* ignore */
  }
  return "answers";
}

export type ApplyRailProps = {
  job: InboxJob;
  state: ApplyState;
  profile: UserProfile | null;
  onProfileChange: (profile: UserProfile) => void;
  cvs: CvInfo[] | null;
  cvId: string | undefined;
  onCvChange: (id: string) => void;
  onCvsChange: (cvs: CvInfo[]) => void;
  confirming: boolean;
  setConfirming: (v: boolean) => void;
  marked: boolean;
  markBusy: boolean;
  skipBusy?: boolean;
  onMarkApplied: () => void;
  /** Pass on this job (status → skip) and advance / exit. */
  onSkip?: () => void;
  onNext?: () => void;
  onExit: () => void;
  /** When set, Mark as applied advances to the next job in the sequential run. */
  focusedRun?: {
    current: number;
    total: number;
    isLast: boolean;
    title?: string;
  } | null;
};

export function ApplyRail(props: ApplyRailProps) {
  const {
    job,
    state,
    profile,
    onProfileChange,
    cvs,
    cvId,
    onCvChange,
    onCvsChange,
    confirming,
    setConfirming,
    skipBusy = false,
    onSkip,
    onMarkApplied,
    focusedRun,
  } = props;
  const {
    session, starting, error, info, busy, fields, fillIssues, canUpload,
    missingRequired, fillAll, submit,
  } = state;

  const [tab, setTab] = useState<RailTab>(readTab);

  const cv = cvs?.find((c) => c.id === cvId) ?? cvs?.find((c) => c.isDefault) ?? cvs?.[0];
  const result = session?.submitResult ?? null;
  const submitted = session?.status === "submitted";
  const noForm = session?.status === "no_form" || session?.status === "error";
  const showActions = Boolean(session) && !starting && !noForm;
  const statusBusy = props.markBusy || skipBusy || props.marked;
  const skipLabel = focusedRun
    ? focusedRun.isLast
      ? "Skip · finish run"
      : `Skip · next (${focusedRun.current}/${focusedRun.total})`
    : "Skip";
  const appliedLabel = focusedRun
    ? focusedRun.isLast
      ? "Applied · finish run"
      : `Applied · next (${focusedRun.current}/${focusedRun.total})`
    : "Applied";

  if (submitted || (result && result.outcome !== "blocked")) {
    return <SuccessCard {...props} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-tour="apply-rail">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-testid="apply-body">
        <div className="space-y-3 border-b border-border p-4">
          {starting ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Opening…
            </p>
          ) : null}
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          {info ? (
            <p className="text-sm text-muted-foreground" role="status">
              {info}
            </p>
          ) : null}
          {session?.notice ? (
            <p className="text-xs text-muted-foreground" role="status">
              {session.notice}
            </p>
          ) : null}
          {noForm ? (
            <div className="text-sm">
              <p className="font-medium">
                {session?.status === "error"
                  ? "Couldn't open the page."
                  : /sign in/i.test(session?.message || "")
                    ? "Sign in to continue"
                    : "No application form found."}
              </p>
              {session?.message ? <p className="mt-0.5 text-muted-foreground">{session.message}</p> : null}
              {!/sign in/i.test(session?.message || "") ? (
                <p className="mt-1 text-muted-foreground">
                  Sign in or click through in the page, then the form will appear here.
                </p>
              ) : null}
            </div>
          ) : null}

          {showActions ? (
            <>
              <ApplyActions
                canUpload={canUpload}
                busy={busy}
                disabled={busy || fields.length === 0}
                onFill={() => fillAll({ jobId: job.id, cvId: cv?.id })}
                cvs={cvs}
                cvId={cv?.id}
                onCvChange={onCvChange}
                onCvsChange={onCvsChange}
                tailoredCvId={job.tailoredCvId}
              />

              {fillIssues.length > 0 ? (
                <div className="text-sm" role="status">
                  <p className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
                    <TriangleAlert className="size-4" /> Check these
                  </p>
                  <ul className="mt-1 list-inside list-disc text-xs text-muted-foreground">
                    {fillIssues.slice(0, 8).map((issue, i) => (
                      <li key={`${issue.code}-${issue.field}-${i}`}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}

          {result && result.outcome === "blocked" ? (
            <div role="status" className="text-sm">
              <p className="flex items-center gap-1.5 font-medium text-destructive">
                <TriangleAlert className="size-4" /> Not submitted
              </p>
              <p className="mt-0.5 text-muted-foreground">{result.message}</p>
            </div>
          ) : null}
        </div>

        <Tabs
          value={tab}
          onValueChange={(v) => {
            const next = (TAB_VALUES as readonly string[]).includes(v) ? (v as RailTab) : "answers";
            setTab(next);
            try {
              localStorage.setItem(TAB_KEY, next);
            } catch {
              /* ignore */
            }
          }}
          className="flex flex-col gap-0"
        >
          <div className="shrink-0 border-b border-border px-3 pt-3 pb-2">
            <TabsList className="grid w-full grid-cols-4" variant="default">
              <TabsTrigger value="answers">Answers</TabsTrigger>
              <TabsTrigger value="job">Job</TabsTrigger>
              <TabsTrigger value="evaluation">Evaluation</TabsTrigger>
              <TabsTrigger value="company">Company</TabsTrigger>
            </TabsList>
          </div>

          <div className="p-4">
            <TabsContent value="answers" forceMount className="mt-0 outline-none data-[state=inactive]:hidden">
              <ApplyAnswerBank
                profile={profile}
                fields={fields}
                onProfileChange={onProfileChange}
              />
            </TabsContent>

            <TabsContent value="job" forceMount className="mt-0 outline-none data-[state=inactive]:hidden">
              <ApplyJobBrief job={job} />
            </TabsContent>

            <TabsContent value="company" forceMount className="mt-0 outline-none data-[state=inactive]:hidden">
              <ApplyCompanyBrief job={job} />
            </TabsContent>

            <TabsContent value="evaluation" className="mt-0 outline-none">
              {tab === "evaluation" ? <ApplyEvaluation job={job} /> : null}
            </TabsContent>
          </div>
        </Tabs>
      </div>

      <div className="space-y-2 border-t border-border bg-card/60 p-4" data-tour="apply-submit">
        <AnimatePresence initial={false}>
          {confirming ? (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              role="alertdialog"
              aria-label="Confirm submission"
              className="overflow-hidden"
            >
              <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-3 text-sm">
                <p>
                  Submit this application to <strong>{job.company || "the employer"}</strong>? This
                  sends it for real.
                  {missingRequired.length
                    ? ` ${missingRequired.length} required field${missingRequired.length === 1 ? " is" : "s are"} still empty.`
                    : ""}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setConfirming(false);
                      submit({ force: true });
                    }}
                  >
                    Confirm submit
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="lg"
            className="flex-1"
            disabled={busy || confirming || submitted || !session || !session.submitLabel}
            onClick={() => setConfirming(true)}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Send />}
            Submit application
          </Button>
          <Button
            type="button"
            size="lg"
            variant="secondary"
            className="flex-1"
            disabled={busy || confirming || statusBusy}
            onClick={onMarkApplied}
            title="Mark this job as applied"
          >
            {props.markBusy ? <Loader2 className="animate-spin" /> : <Check />}
            {appliedLabel}
          </Button>
          {onSkip ? (
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={busy || confirming || statusBusy}
              onClick={onSkip}
              title="Pass on this job without applying"
            >
              {skipBusy ? <Loader2 className="animate-spin" /> : <SkipForward />}
              {skipLabel}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => job.url && void openExternal(job.url)}
          >
            <ExternalLink />
            Open original
          </Button>
        </div>
      </div>
    </div>
  );
}

function SuccessCard({
  job,
  state,
  marked,
  markBusy,
  onMarkApplied,
  onNext,
  onExit,
  focusedRun,
}: ApplyRailProps) {
  const result = state.session?.submitResult;
  const inRun = Boolean(focusedRun);
  const runTitle = focusedRun?.title ?? "Focused Apply";
  const markLabel = inRun
    ? focusedRun!.isLast
      ? "Mark as applied · finish run"
      : `Mark as applied · next (${focusedRun!.current}/${focusedRun!.total})`
    : "Mark as applied";
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center" role="status">
      <motion.div
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 16 }}
        className="flex size-16 items-center justify-center rounded-full bg-status-accepted/15 text-status-accepted"
      >
        {marked ? <PartyPopper className="size-8" /> : <CheckCircle2 className="size-8" />}
      </motion.div>
      <div>
        <h2 className="text-lg font-semibold">
          {result?.outcome === "submitted" ? "Application submitted" : "Submitted, unconfirmed"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {result?.message || `Your application to ${job.company} was sent.`}
        </p>
        {inRun ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {runTitle} {focusedRun!.current} of {focusedRun!.total}
            {focusedRun!.isLast ? " · last in this run" : ""}
          </p>
        ) : null}
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
        {marked && !inRun ? (
          <p className="text-sm font-medium text-status-accepted">Marked as applied</p>
        ) : (
          <Button size="lg" disabled={markBusy || marked} onClick={onMarkApplied}>
            {markBusy ? <Loader2 className="animate-spin" /> : <Check />}
            {markLabel}
            {inRun && !focusedRun!.isLast ? <ArrowRight /> : null}
          </Button>
        )}
        {onNext ? (
          <Button size="lg" variant={marked ? "default" : "outline"} onClick={onNext}>
            Next job in queue
            <ArrowRight />
          </Button>
        ) : null}
        <Button variant="ghost" onClick={onExit}>
          {inRun ? `End ${runTitle}` : "Back to pipeline"}
        </Button>
      </div>
    </div>
  );
}
