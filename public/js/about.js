// About page (#view-about): what K6UI is, who made it, the versions, links, license and
// what leaves the machine. The version at the bottom of the sidebar opens it, in Simple
// and Advanced alike (nav.js `navigate('about')`; no step or category of its own).
// Every link's address comes from LINKS (shared/links.js) through `data-link`.
// Each time the page is shown it asks the local server for the running version and the
// update status (GET /api/update, answered from the server's cache or not at all when
// the check is off) and for the k6 version (GET /api/k6-status): nothing new goes out.
import { $, $$ } from './dom.js';
import { navigate } from './nav.js';
import { LINKS, isReleasePage } from './shared/links.js';
import { versionText } from './shared/version.js';

// GET /api/update → the Updates line: { tone, text, link? } (pure). `tone` is
// "new" (a newer release), "ok" (up to date) or "muted" (off, or not known).
export function updateStatus(info) {
  if (info?.status === 'off') {
    return { tone: 'muted', text: 'The update check is off (K6UI_UPDATE_CHECK=0).' };
  }
  const latest = info?.status === 'checked' ? versionText(info.latest) : null;
  if (!latest) return { tone: 'muted', text: 'Could not check for a newer release.' };
  if (info.available === true) {
    const href = isReleasePage(info.url) ? info.url : LINKS.latestRelease;
    return { tone: 'new', text: `K6UI v${latest} is available.`, link: { text: "What's new", href } };
  }
  return { tone: 'ok', text: `Up to date (the latest release is v${latest}).` };
}

// GET /api/update → "v1.1.0", or null (pure).
export function runningVersion(info) {
  const current = versionText(info?.current);
  return current ? `v${current}` : null;
}

// GET /api/k6-status → the k6 line (pure): `k6 version` prints the version on its first
// line ("k6 v2.4.0 (commit/…, go1.26, linux/amd64)"), extensions after it.
export function k6VersionText(status) {
  if (status?.installed !== true) return 'k6 not found';
  const first = String(status.version ?? '').split('\n')[0].trim();
  return first || 'k6 is installed (version not known)';
}

async function getJson(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

let shown = 0;
async function refresh() {
  const run = ++shown;
  const [info, k6] = await Promise.all([getJson('/api/update'), getJson('/api/k6-status')]);
  if (run !== shown) return;   // a later showing is on its way and wins
  $('#about-version').textContent = runningVersion(info) ?? 'Not known';
  const update = updateStatus(info);
  const line = $('#about-update');
  line.textContent = update.text;
  line.dataset.tone = update.tone;
  const link = $('#about-update-link');
  link.hidden = !update.link;
  if (update.link) {
    link.textContent = update.link.text;
    link.href = update.link.href;
  } else {
    link.removeAttribute('href');
  }
  $('#about-k6').textContent = k6 ? k6VersionText(k6) : 'Could not check k6.';
}

export function initAbout() {
  for (const anchor of $$('#view-about a[data-link]')) {
    const href = LINKS[anchor.dataset.link];
    if (href) anchor.href = href;
  }
  const opener = $('#app-version');
  opener.addEventListener('click', () => navigate('about'));
  window.addEventListener('k6ui:view-shown', event => {
    const onAbout = event.detail?.view === 'about';
    if (onAbout) opener.setAttribute('aria-current', 'page');
    else opener.removeAttribute('aria-current');
    if (onAbout) refresh();
  });
}
