import { useCallback, useEffect, useState } from "react";
import { FileText, Hammer, Layers, Pencil, Eye, Sparkles } from "lucide-react";
import { api, type CvInfo, type CvRecipe, type MasterCv, type SkillInventory } from "@/api";
import { CvStudio, type StudioSeed } from "@/components/cvs/CvStudio";
import { ImportFromCv } from "@/components/cvs/ImportFromCv";
import { MasterCvPreview } from "@/components/cvs/MasterCvPreview";
import { MasterEditor } from "@/components/cvs/MasterEditor";
import { SkillInventoryEditor } from "@/components/cvs/SkillInventory";
import { PageHeader } from "@/components/PageHeader";
import { CvLibrary, isCvOutdated, useCvs } from "@/components/profile/CvLibrary";
import { SaveBadge } from "@/components/SaveBadge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useAutosave } from "@/hooks/useAutosave";
import { emptyInventory, withSkillYears } from "@/lib/skill-inventory";
import { navigate, type CvPart } from "@/lib/routing";

const TAB_LABEL: Record<CvPart, string> = {
  favourites: "Favourites",
  master: "Master CV",
  skills: "Skills",
  studio: "Studio",
};

type MasterLoad = { rev: string; contactRev: string; recipe: CvRecipe };

/**
 * Everything about CVs in one place: the ones you apply with (favourites), the
 * master record they are all built from, the skill inventory used for fit,
 * and the studio that builds them.
 */
export function CvsPage({ part = "favourites" }: { part?: CvPart }) {
  const { cvs, setCvs, error, setError } = useCvs();
  const [loaded, setLoaded] = useState<MasterLoad | null>(null);
  const [master, setMaster] = useState<MasterCv | null>(null);
  const [inventory, setInventory] = useState<SkillInventory | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  const [seed, setSeed] = useState<StudioSeed | null>(null);
  const [editingMaster, setEditingMaster] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .cvMaster()
      .then((s) => {
        if (!live) return;
        setLoaded(s);
        setMaster(s.master);
      })
      .catch((e) => live && setLoadError(e instanceof Error ? e.message : String(e)));
    api
      .cvSkills()
      .then((s) => {
        if (live) {
          setInventory({
            ...s.inventory,
            skills: s.inventory.skills.map(withSkillYears),
          });
        }
      })
      .catch((e) => live && setSkillsError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  const autosave = useAutosave<MasterCv>(async (m) => {
    const res = await api.saveCvMaster(m);
    setLoaded((prev) => prev && { ...prev, rev: res.rev, contactRev: res.contactRev });
    setCvs(res.cvs);
  });
  const skillsSave = useAutosave<SkillInventory>(async (next) => {
    const res = await api.saveCvSkills(next);
    setInventory({
      ...res.inventory,
      skills: res.inventory.skills.map(withSkillYears),
    });
  });
  const { schedule, flush } = autosave;

  const refreshSource = useCallback(async () => {
    const [state, library] = await Promise.all([api.cvMaster(), api.cvs()]);
    setLoaded(state);
    setMaster(state.master);
    setCvs(library.cvs);
    return library.cvs;
  }, [setCvs]);

  // External edits can happen while this page stays mounted. Refresh the
  // library and master when the user returns, without replacing an open draft.
  useEffect(() => {
    if (editingMaster || autosave.status === "dirty" || autosave.status === "saving" || autosave.status === "error") return;
    const onFocus = () => void refreshSource().catch((e) => setError(e instanceof Error ? e.message : String(e)));
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [editingMaster, autosave.status, refreshSource, setError]);

  const edit = useCallback(
    (next: MasterCv) => {
      setMaster(next);
      schedule(next);
    },
    [schedule],
  );

  const editSkills = useCallback(
    (next: SkillInventory) => {
      setInventory(next);
      skillsSave.schedule(next);
    },
    [skillsSave],
  );

  const ensureSaved = useCallback(async () => {
    await flush();
  }, [flush]);

  const go = (p: CvPart) => navigate({ section: "cvs", part: p });

  async function openStudio() {
    try {
      await flush();
      await skillsSave.flush();
      await refreshSource();
      setLoadError(null);
      go("studio");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const hasOutdatedCv = loaded && cvs?.some((cv) => isCvOutdated(cv, loaded.rev, loaded.contactRev));
  const favouriteCount = cvs?.filter((c) => c.favourite).length ?? 0;

  async function editInStudio(cv: CvInfo) {
    try {
      await flush();
      const latest = (await refreshSource()).find((item) => item.id === cv.id);
      const recipe = latest?.origin?.recipe as CvRecipe | undefined;
      if (!latest || !recipe) throw new Error("This CV changed or is no longer available. Reopen it from favourites.");
      setSeed({ cvId: latest.id, label: latest.label, recipe });
      setLoadError(null);
      go("studio");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const masterToolbar = master ? (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <p className="max-w-md text-sm text-muted-foreground">
        Saved generated CVs update when you edit your career history here. Your name, contact details and links come from Profile.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <ImportFromCv
          cvs={cvs ?? []}
          hasContent={master.experience.length + master.education.length + master.skills.length + master.projects.length > 0}
          onImport={edit}
        />
        {editingMaster ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditingMaster(false)}>
            <Eye /> Preview
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditingMaster(true)}>
            <Pencil /> Edit
          </Button>
        )}
      </div>
    </div>
  ) : null;

  const headerSave =
    part === "master" ? (
      <SaveBadge status={autosave.status} error={autosave.error} />
    ) : part === "skills" ? (
      <SaveBadge status={skillsSave.status} error={skillsSave.error} />
    ) : undefined;

  return (
    <div>
      <PageHeader title="CVs" actions={headerSave} />

      <div className="mb-6" data-tour="cvs-tabs">
        <Segmented<CvPart>
          ariaLabel="CV sections"
          value={part}
          onChange={(p) => p === "studio" ? void openStudio() : go(p)}
          items={[
            { id: "favourites", label: TAB_LABEL.favourites, icon: <FileText className="size-3.5" />, badge: favouriteCount },
            { id: "master", label: TAB_LABEL.master, icon: <Layers className="size-3.5" /> },
            { id: "skills", label: TAB_LABEL.skills, icon: <Sparkles className="size-3.5" /> },
            { id: "studio", label: TAB_LABEL.studio, icon: <Hammer className="size-3.5" /> },
          ]}
        />
      </div>

      {part === "master" && autosave.status === "saved" && hasOutdatedCv && (
        <p className="mb-4 text-sm text-muted-foreground" role="status">
          Master CV saved. Some PDFs could not be refreshed. Open Favourites to retry.
        </p>
      )}
      <div data-tour="cvs-main">
        {part === "favourites" ? (
          <CvLibrary
            cvs={cvs}
            setCvs={setCvs}
            error={error}
            setError={setError}
            masterRev={loaded?.rev ?? null}
            contactRev={loaded?.contactRev ?? null}
            onEditInStudio={(cv) => void editInStudio(cv)}
            onOpenStudio={() => void openStudio()}
          />
        ) : part === "skills" ? (
          skillsError ? (
            <p className="text-sm text-destructive" role="alert">
              {skillsError}
            </p>
          ) : !inventory ? (
            <p className="text-sm text-muted-foreground">Loading your skills…</p>
          ) : (
            <SkillInventoryEditor
              inventory={inventory ?? emptyInventory()}
              master={master}
              onChange={editSkills}
            />
          )
        ) : loadError ? (
          <p className="text-sm text-destructive" role="alert">
            {loadError}
          </p>
        ) : !master || !loaded ? (
          <p className="text-sm text-muted-foreground">Loading your master CV…</p>
        ) : part === "master" ? (
          editingMaster ? (
            <MasterEditor master={master} onChange={edit} toolbar={masterToolbar} />
          ) : (
            <MasterCvPreview master={master} baseRecipe={loaded.recipe} toolbar={masterToolbar} />
          )
        ) : (
          <CvStudio
            key={seed?.cvId ?? "new"}
            master={master}
            baseRecipe={loaded.recipe}
            seed={seed}
            ensureSaved={ensureSaved}
            onSaved={setCvs}
            onGoMaster={() => go("master")}
            onClearSeed={() => setSeed(null)}
            onRefreshSource={refreshSource}
          />
        )}
      </div>
    </div>
  );
}
