// K6UI version numbers (Semantic Versioning 2.0.0): "1.2.0", "v1.2.0" (a release tag),
// "1.2.0-beta.1". Shared by the server's update check (server/update-check.js) and the
// update notice in the browser (update-notice.js) (pure, no DOM).

const VERSION_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

// "v1.2.0-beta.1+build.5" → { core: [1, 2, 0], pre: ["beta", "1"] }; null for anything else.
export function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = VERSION_PATTERN.exec(value.trim());
  if (!match) return null;
  return { core: match.slice(1, 4).map(Number), pre: match[4] ? match[4].split('.') : [] };
}

// The version as K6UI shows it, without a leading "v" or build metadata: "1.2.0-beta.1".
export function versionText(value) {
  const version = parseVersion(value);
  if (!version) return null;
  return version.core.join('.') + (version.pre.length ? `-${version.pre.join('.')}` : '');
}

// Semver precedence: < 0 when a is older than b, 0 when they are the same release, > 0
// when a is newer; null when either one is not a version. A pre-release comes before its
// release (1.2.0-beta < 1.2.0); build metadata is ignored.
export function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  for (let i = 0; i < 3; i += 1) {
    if (left.core[i] !== right.core[i]) return left.core[i] < right.core[i] ? -1 : 1;
  }
  if (!left.pre.length || !right.pre.length) return Math.sign(right.pre.length - left.pre.length);
  for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i += 1) {
    if (i >= left.pre.length) return -1;
    if (i >= right.pre.length) return 1;
    const result = comparePart(left.pre[i], right.pre[i]);
    if (result) return result;
  }
  return 0;
}

// One pre-release part: numbers by value and before words, words in ASCII order.
function comparePart(a, b) {
  const aNumber = /^\d+$/.test(a);
  const bNumber = /^\d+$/.test(b);
  if (aNumber && bNumber) return Math.sign(Number(a) - Number(b));
  if (aNumber !== bNumber) return aNumber ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

// True only when `latest` is a version newer than `current`.
export function isNewerVersion(latest, current) {
  return (compareVersions(latest, current) ?? 0) > 0;
}
