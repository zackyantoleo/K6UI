// Update check for GET /api/update: is a K6UI release newer than the running version out?
//
// This is the only call to the internet that the K6UI server makes itself (k6 makes the
// test's own requests). It is one GET to the GitHub API with `User-Agent: K6UI/<version>`
// and no body: nothing about projects, tests or the machine. It runs only when the page
// asks, and the answer is kept in memory for a day (a failed check for an hour), so
// GitHub's limit of 60 unauthenticated calls an hour per address is never near.
// K6UI_UPDATE_CHECK=0 turns it off: no call at all. Any failure (offline, no answer in
// 3 s, a rate limit, an answer that is not a release) is quietly { available: false }.
// `status` says which it was, for the About page: "checked", "off" or "failed".
import { readFileSync } from "node:fs";

import { LINKS, isReleasePage } from "../public/js/shared/links.js";
import { isNewerVersion, versionText } from "../public/js/shared/version.js";

export const RELEASES_API_URL = "https://api.github.com/repos/zackyantoleo/K6UI/releases/latest";
export const CHECK_TIMEOUT_MS = 3_000;
export const CACHE_MS = 24 * 60 * 60 * 1000;
export const FAILURE_CACHE_MS = 60 * 60 * 1000;

// The running version, from package.json.
export const K6UI_VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const OFF_VALUES = new Set(["0", "false", "off", "no"]);

// On unless K6UI_UPDATE_CHECK is 0 (or false, off, no).
export function updateCheckEnabled(env = process.env) {
  const value = env.K6UI_UPDATE_CHECK;
  return value == null || !OFF_VALUES.has(String(value).trim().toLowerCase());
}

// GitHub's "latest release" answer → { latest: "1.2.0", url }, or null when it names no
// version. The link is the release's own page, or the latest release page when the
// answer points anywhere else (the browser opens it).
export function readRelease(body) {
  const latest = versionText(body?.tag_name);
  if (!latest) return null;
  const url = isReleasePage(body.html_url) ? body.html_url : LINKS.latestRelease;
  return { latest, url };
}

// check() → Promise of { current, latest, available, url, status }; it never rejects. One lookup
// at a time: pages that ask while one is on its way share it.
export function createUpdateChecker({
  currentVersion = K6UI_VERSION,
  env = process.env,
  fetch: fetchRelease = (...args) => globalThis.fetch(...args),
  now = Date.now,
  timeoutMs = CHECK_TIMEOUT_MS,
} = {}) {
  const current = versionText(currentVersion) ?? String(currentVersion);
  const none = status => Object.freeze({ current, latest: null, available: false, url: null, status });
  const off = none("off");
  const failed = none("failed");
  let cached = null;    // { result, until }
  let pending = null;

  async function request(signal) {
    const response = await fetchRelease(RELEASES_API_URL, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": `K6UI/${current}` },
      signal,
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const release = readRelease(await response.json());
    if (!release) throw new Error("The answer names no release version");
    return Object.freeze({ current, ...release, available: isNewerVersion(release.latest, current), status: "checked" });
  }

  // The whole lookup (answer and body) within timeoutMs; the request is aborted after it.
  async function lookUp() {
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error(`No answer in ${timeoutMs} ms`));
      }, timeoutMs);
    });
    try {
      return await Promise.race([request(controller.signal), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  function check() {
    if (!updateCheckEnabled(env)) return Promise.resolve(off);
    if (cached && now() < cached.until) return Promise.resolve(cached.result);
    pending ??= lookUp()
      .then(
        result => { cached = { result, until: now() + CACHE_MS }; return result; },
        () => { cached = { result: failed, until: now() + FAILURE_CACHE_MS }; return failed; },
      )
      .finally(() => { pending = null; });
    return pending;
  }

  return { check };
}
