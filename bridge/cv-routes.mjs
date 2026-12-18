/**
 * HTTP routes for the master CV and the CV studio. Kept out of server.mjs so
 * the router there stays a thin switch. Returns true when it handled the
 * request.
 */

import { getCvText } from "./assistant/cv-text.mjs";
import { buildCv, cvContactRev, rebuildCv, refreshSavedCvs, saveGeneratedCv, staleCvIds } from "./cv-build.mjs";
import { importMasterFromCv } from "./cv-import.mjs";
import { isMasterEmpty, masterRev, normalizeMaster, readMaster, seedMasterFromProfile, writeMaster } from "./cv-master.mjs";
import { readInventory, writeInventory } from "./skill-inventory.mjs";
import { defaultRecipe } from "./cv-recipe.mjs";
import { CvError, listCvs } from "./cvs.mjs";
import { getEvaluateSettings } from "./evaluate.mjs";
import { getProfile } from "./profile.mjs";

// Keep a newer save from being overwritten by an earlier render finishing late.
let pendingCvEdit = Promise.resolve();
export function withCvEdits(fn) {
  const result = pendingCvEdit.then(fn);
  pendingCvEdit = result.catch(() => {});
  return result;
}

export function waitForCvEdits() {
  return pendingCvEdit;
}

export async function refreshCurrentSavedCvs() {
  const { master, profile } = await masterState();
  return refreshSavedCvs({ master, profile });
}

async function masterState() {
  const { master, exists } = await readMaster();
  const profile = getProfile();
  const effective = exists ? master : seedMasterFromProfile(profile);
  return { master: effective, profile, exists, rev: masterRev(effective) };
}

/**
 * @param {{ req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, path: string, readJson: (req: any) => Promise<any>, send: (res: any, status: number, body: any) => void }} ctx
 */
export async function handleCvStudio({ req, res, path, readJson, send }) {
  const method = req.method;

  if (path === "/api/cv/skills") {
    if (method === "GET") {
      const state = await readInventory();
      send(res, 200, state);
      return true;
    }
    if (method === "PUT") {
      const body = await readJson(req);
      const inventory = await writeInventory(body?.inventory ?? body);
      send(res, 200, { inventory, exists: true });
      return true;
    }
  }

  if (path === "/api/cv/master") {
    if (method === "GET") {
      await waitForCvEdits();
      const { profile, ...state } = await masterState();
      send(res, 200, { ...state, contactRev: cvContactRev(profile), recipe: defaultRecipe(profile) });
      return true;
    }
    if (method === "PUT") {
      const body = await readJson(req);
      const state = await withCvEdits(async () => {
        const master = await writeMaster(body?.master ?? body);
        const profile = getProfile();
        const cvs = await refreshSavedCvs({ master, profile });
        return {
          master,
          exists: true,
          rev: masterRev(master),
          contactRev: cvContactRev(profile),
          staleIds: staleCvIds(cvs, master, profile),
          cvs,
        };
      });
      send(res, 200, state);
      return true;
    }
  }

  if (method === "POST" && path === "/api/cv/master/import") {
    const body = await readJson(req);
    const result = await importMasterFromCv({
      cvId: typeof body?.cvId === "string" ? body.cvId : undefined,
      getText: getCvText,
      getSettings: getEvaluateSettings,
    });
    send(res, 200, result);
    return true;
  }

  // Build without saving: the studio's live preview and the "download" button.
  if (method === "POST" && path === "/api/cv/preview") {
    const body = await readJson(req);
    const stored = await masterState();
    const master = body?.master ? normalizeMaster(body.master) : stored.master;
    const built = await buildCv({ profile: stored.profile, master, recipe: body?.recipe });
    send(res, 200, { pdfBase64: built.pdf.toString("base64"), report: built.report, recipe: built.recipe, sourceRev: built.sourceRev });
    return true;
  }

  if (method === "POST" && path === "/api/cv/save") {
    const body = await readJson(req);
    const state = await withCvEdits(async () => {
      const { master, profile } = await masterState();
      if (isMasterEmpty(master)) {
        throw new CvError("Add your experience, education or skills to the master CV first.");
      }
      const result = await saveGeneratedCv({
        profile,
        master,
        recipe: body?.recipe,
        label: body?.label,
        favourite: body?.favourite,
        makeDefault: body?.makeDefault === true,
        replaceId: typeof body?.replaceId === "string" ? body.replaceId : undefined,
        expectedSourceRev: typeof body?.expectedSourceRev === "string" ? body.expectedSourceRev : undefined,
      });
      return { ...result, cvs: await listCvs() };
    });
    send(res, 200, state);
    return true;
  }

  const rebuild = path.match(/^\/api\/profile\/cvs\/([^/]+)\/rebuild$/);
  if (method === "POST" && rebuild) {
    const result = await withCvEdits(async () => {
      const { master, profile } = await masterState();
      return rebuildCv(decodeURIComponent(rebuild[1]), { profile, master });
    });
    send(res, 200, result);
    return true;
  }

  return false;
}
