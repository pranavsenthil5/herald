/**
 * Bundled technology catalog used by the Skills tab and the tech-logo lookup.
 */

import catalog from "./tech-catalog.json" with { type: "json" };

/** @typedef {{ id: string, name: string, category: string, slug: string, aliases: string[] }} TechEntry */

/** @type {TechEntry[]} */
export const TECH_CATALOG = catalog.skills;

const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

function fold(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, " ")
    .trim();
}

function compact(value) {
  return fold(value).replace(/[\s+#.]+/g, "");
}

/** @param {string} slug */
export function isTechSlug(slug) {
  return SLUG_RE.test(String(slug || ""));
}

/** @param {string} id */
export function techById(id) {
  const key = String(id || "").trim().toLowerCase();
  return TECH_CATALOG.find((entry) => entry.id === key) || null;
}

/** @param {string} slug */
export function techBySlug(slug) {
  const key = String(slug || "").trim().toLowerCase();
  return TECH_CATALOG.find((entry) => entry.slug === key) || null;
}

/**
 * Rank catalog matches for a query. Empty query returns the catalog order.
 * @param {string} query
 * @param {{ excludeIds?: Iterable<string>, limit?: number }} [opts]
 * @returns {TechEntry[]}
 */
export function searchTechCatalog(query, opts = {}) {
  const exclude = new Set([...(opts.excludeIds || [])].map((id) => String(id).toLowerCase()));
  const limit = Number.isFinite(opts.limit) ? Math.max(1, opts.limit) : 12;
  const q = fold(query);
  const qCompact = compact(query);
  const pool = TECH_CATALOG.filter((entry) => !exclude.has(entry.id));
  if (!q) return pool.slice(0, limit);

  const scored = [];
  for (const entry of pool) {
    const names = [entry.name, entry.id, ...(entry.aliases || [])];
    let score = 0;
    for (const name of names) {
      const folded = fold(name);
      const packed = compact(name);
      if (folded === q || packed === qCompact) score = Math.max(score, 100);
      else if (folded.startsWith(q) || packed.startsWith(qCompact)) score = Math.max(score, 80);
      else if (folded.includes(q) || packed.includes(qCompact)) score = Math.max(score, 50);
    }
    if (fold(entry.category).includes(q)) score = Math.max(score, 20);
    if (score) scored.push({ entry, score });
  }
  scored.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name));
  return scored.slice(0, limit).map((row) => row.entry);
}

/**
 * Best catalog hit for a free-text skill name from the Master CV.
 * @param {string} name
 * @returns {TechEntry | null}
 */
export function matchTechName(name) {
  const hits = searchTechCatalog(name, { limit: 3 });
  if (!hits.length) return null;
  const packed = compact(name);
  const exact = hits.find((entry) => {
    const names = [entry.name, entry.id, ...(entry.aliases || [])];
    return names.some((n) => compact(n) === packed);
  });
  return exact || null;
}
