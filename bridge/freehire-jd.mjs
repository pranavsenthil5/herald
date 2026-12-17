/**
 * Freehire listings are stored with freehire.me go/apply URLs. Career Ops JD
 * fetchers need the employer posting URL, never freehire's own description HTML.
 */

import { FREEHIRE_USER_AGENT } from "./freehire-client.mjs";

const MAX_REDIRECTS = 5;
const RESOLVE_TIMEOUT_MS = 10_000;

/**
 * @param {string} url
 */
export function isFreehireHost(url) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
    return host === "freehire.me" || host.endsWith(".freehire.me");
  } catch {
    return false;
  }
}

/**
 * @param {{ url?: string, labels?: Record<string, string>, externalIds?: Record<string, string> } | null | undefined} job
 */
export function isFreehireJob(job) {
  if (!job) return false;
  if (isFreehireHost(job.url || "")) return true;
  if (job.labels?.source === "freehire") return true;
  if (job.labels?.freehireSlug || job.externalIds?.freehireSlug) return true;
  return false;
}

/**
 * @param {string} url
 */
export function isLinkedInHost(url) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
    return host === "linkedin.com" || host.endsWith(".linkedin.com");
  } catch {
    return false;
  }
}

/**
 * @param {string} url
 */
export function isSafePublicHttpUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host) return false;
    if (host === "localhost" || host.endsWith(".localhost")) return false;
    if (host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") return false;
    if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Follow freehire go/apply redirects to the employer posting URL.
 * Does not read or return freehire job description HTML.
 *
 * @param {string} url
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 * }} [opts]
 * @returns {Promise<string>}
 */
export async function resolveFreehirePostingUrl(url, opts = {}) {
  const start = String(url || "").trim();
  if (!start || !isFreehireHost(start) || !isSafePublicHttpUrl(start)) {
    return start;
  }

  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") return start;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? RESOLVE_TIMEOUT_MS);
  try {
    let current = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!isSafePublicHttpUrl(current)) return start;
      const res = await fetchImpl(current, {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "*/*",
          "User-Agent": FREEHIRE_USER_AGENT,
        },
        signal: controller.signal,
      });
      const status = Number(res.status) || 0;
      if (status >= 300 && status < 400) {
        const location = res.headers?.get?.("location");
        await res.body?.cancel?.().catch?.(() => {});
        if (!location) return start;
        let next;
        try {
          next = new URL(location, current).href;
        } catch {
          return start;
        }
        if (!isSafePublicHttpUrl(next)) return start;
        if (!isFreehireHost(next)) return next;
        current = next;
        continue;
      }
      await res.body?.cancel?.().catch?.(() => {});
      return isFreehireHost(current) ? start : current;
    }
    return start;
  } catch {
    return start;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * URL Career Ops should fetch the JD from.
 *
 * @param {{ url?: string, labels?: Record<string, string>, externalIds?: Record<string, string> }} job
 * @param {{ resolveUrl?: (url: string) => Promise<string> }} [opts]
 */
export async function jdFetchUrlForJob(job, opts = {}) {
  const url = String(job?.url || "").trim();
  if (!url) return "";
  if (!isFreehireHost(url)) return url;
  const resolveUrl = opts.resolveUrl || resolveFreehirePostingUrl;
  const resolved = String((await resolveUrl(url)) || "").trim();
  return resolved || url;
}
