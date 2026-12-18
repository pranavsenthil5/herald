/**
 * Cached Simple Icons lookup for technology logos on the Skills tab.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dataRoot } from "./paths.mjs";
import { isTechSlug, techBySlug } from "../shared/tech-catalog.mjs";

const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MIN_SVG_BYTES = 40;

function cacheDir() {
  return join(dataRoot(), ".logo-cache");
}

function cacheFile(slug) {
  return join(cacheDir(), `tech_${slug}.svg`);
}

async function fetchSimpleIcon(slug) {
  try {
    const res = await fetch(`https://cdn.simpleicons.org/${encodeURIComponent(slug)}`, {
      headers: { Accept: "image/svg+xml,image/*" },
      signal: AbortSignal.timeout(4000),
      redirect: "follow",
    });
    if (res.status === 404) return { kind: "miss" };
    if (!res.ok) return { kind: "unknown" };
    const bytes = Buffer.from(await res.arrayBuffer());
    const text = bytes.toString("utf8");
    if (bytes.byteLength < MIN_SVG_BYTES || !text.includes("<svg")) return { kind: "miss" };
    return { kind: "hit", bytes };
  } catch {
    return { kind: "unknown" };
  }
}

/**
 * Resolve a technology logo for ?slug=.
 * @returns {Promise<{ status: number, body?: Buffer, contentType?: string, message?: string }>}
 */
export async function handleTechLogoRequest({ slug = "" } = {}) {
  const key = String(slug || "").trim().toLowerCase();
  if (!key || !SLUG_RE.test(key) || !isTechSlug(key)) {
    return { status: 400, message: "bad slug" };
  }
  if (!techBySlug(key)) {
    return { status: 404, message: "no logo" };
  }

  const dir = cacheDir();
  await mkdir(dir, { recursive: true });
  const file = cacheFile(key);

  try {
    const buf = await readFile(file);
    if (buf.byteLength > 0) {
      return { status: 200, body: buf, contentType: "image/svg+xml" };
    }
    return { status: 404, message: "no logo" };
  } catch {
    /* miss — fetch below */
  }

  const result = await fetchSimpleIcon(key);
  if (result.kind === "unknown") return { status: 404, message: "no logo" };
  try {
    await writeFile(file, result.kind === "hit" ? result.bytes : new Uint8Array(0));
  } catch {
    /* cache is best-effort */
  }
  if (result.kind !== "hit") return { status: 404, message: "no logo" };
  return { status: 200, body: result.bytes, contentType: "image/svg+xml" };
}
