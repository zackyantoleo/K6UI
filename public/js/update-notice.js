// Sidebar foot: the K6UI version this server runs, and a small notice when a newer
// release is out (GET /api/update, see server/update-check.js; nothing shows when the
// check is off or failed). "Dismiss" keeps that release's version in this browser
// (localStorage['k6ui.update-dismissed']), so the notice stays hidden until a newer
// release comes out. Storage that is blocked or full only means the notice comes back.
import { $ } from './dom.js';
import { compareVersions } from './shared/version.js';

export const DISMISSED_KEY = 'k6ui.update-dismissed';
const RELEASE_PAGE_PREFIX = 'https://github.com/zackyantoleo/K6UI/releases/';

// The release the notice names, { version, url }, or null: one the server reports as
// newer than the running version, with a link to K6UI's releases on GitHub, and newer
// than the release dismissed last (pure).
export function releaseToShow(info, dismissed) {
  if (info?.available !== true || typeof info.latest !== 'string') return null;
  if (typeof info.url !== 'string' || !info.url.startsWith(RELEASE_PAGE_PREFIX)) return null;
  // A dismissed value that is not a version (edited by hand) hides nothing.
  const order = compareVersions(info.latest, dismissed);
  if (order !== null && order <= 0) return null;
  return { version: info.latest, url: info.url };
}

// The version dismissed last, or null (also when the browser blocks storage).
export function readDismissed(storage) {
  try {
    return (storage ?? globalThis.localStorage)?.getItem(DISMISSED_KEY) ?? null;
  } catch {
    return null;
  }
}

// false when the browser refused it.
export function writeDismissed(version, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(DISMISSED_KEY, version);
    return true;
  } catch {
    return false;
  }
}

export async function initUpdateNotice() {
  let info;
  try {
    const response = await fetch('/api/update');
    if (!response.ok) return;
    info = await response.json();
  } catch {
    return;
  }

  const versionLine = $('#app-version');
  if (typeof info?.current === 'string' && info.current) {
    versionLine.textContent = `K6UI v${info.current}`;
    versionLine.hidden = false;
  }

  const release = releaseToShow(info, readDismissed());
  if (!release) return;
  const notice = $('#update-notice');
  $('#update-notice-version').textContent = `K6UI v${release.version}`;
  $('#update-notice-link').href = release.url;
  notice.hidden = false;
  $('#update-notice-dismiss').addEventListener('click', () => {
    writeDismissed(release.version);
    notice.hidden = true;
    // The button is gone: keep keyboard focus on the page rather than on <body>.
    $('#page-title')?.focus({ preventScroll: true });
  }, { once: true });
}
