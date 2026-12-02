// The update notice and version line in the sidebar (public/js/update-notice.js): when
// a release shows, what "Dismiss" remembers, and the markup and wiring it relies on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { DISMISSED_KEY, readDismissed, releaseToShow, writeDismissed } from '../public/js/update-notice.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const URL_120 = 'https://github.com/zackyantoleo/K6UI/releases/tag/v1.2.0';
const AVAILABLE = { current: '1.1.0', latest: '1.2.0', available: true, url: URL_120 };

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, String(value)); },
    values,
  };
}

const blockedStorage = {
  getItem() { throw new DOMException('The operation is insecure.', 'SecurityError'); },
  setItem() { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); },
};

test('a newer release shows until it is dismissed, and a later one shows again', () => {
  assert.deepEqual(releaseToShow(AVAILABLE, null), { version: '1.2.0', url: URL_120 });
  assert.equal(releaseToShow(AVAILABLE, '1.2.0'), null);
  assert.equal(releaseToShow(AVAILABLE, '1.3.0'), null);
  assert.deepEqual(releaseToShow(AVAILABLE, '1.1.5'), { version: '1.2.0', url: URL_120 });
  // A dismissed value that is not a version hides nothing.
  assert.deepEqual(releaseToShow(AVAILABLE, 'whatever'), { version: '1.2.0', url: URL_120 });
});

test('nothing shows without an available release that links to K6UI on GitHub', () => {
  const cases = [
    null, undefined, {},
    { current: '1.1.0', latest: null, available: false, url: null },   // off, failed or up to date
    { ...AVAILABLE, available: false },
    { ...AVAILABLE, available: 'yes' },
    { ...AVAILABLE, latest: undefined },
    { ...AVAILABLE, url: 'javascript:alert(1)' },
    { ...AVAILABLE, url: 'https://example.com/K6UI/releases/tag/v1.2.0' },
  ];
  for (const info of cases) assert.equal(releaseToShow(info, null), null, JSON.stringify(info));
});

test('the dismissed version is kept in storage, and blocked storage is harmless', () => {
  const storage = memoryStorage();
  assert.equal(readDismissed(storage), null);
  assert.equal(writeDismissed('1.2.0', storage), true);
  assert.equal(storage.values.get(DISMISSED_KEY), '1.2.0');
  assert.equal(readDismissed(storage), '1.2.0');
  assert.equal(DISMISSED_KEY, 'k6ui.update-dismissed');

  assert.equal(readDismissed(blockedStorage), null);
  assert.equal(writeDismissed('1.2.0', blockedStorage), false);
});

test('the sidebar foot holds a hidden notice and the version button, wired at startup', () => {
  const html = read('public/index.html');
  const foot = html.slice(html.indexOf('<footer class="sidebar-foot">'), html.indexOf('</footer>'));
  assert.ok(foot, 'the sidebar foot exists');
  assert.ok(html.indexOf('<footer class="sidebar-foot">') < html.indexOf('</aside>'), 'it sits in the sidebar');
  assert.match(foot, /<div class="update-notice" id="update-notice" role="status" hidden>/);
  assert.match(foot, /<button type="button" class="app-version" id="app-version">/);
  assert.match(foot, /id="update-notice-link" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(foot, /href=/, 'the release link is set only once a release is known');
  assert.match(foot, /<button type="button" class="update-notice-dismiss" id="update-notice-dismiss"[^>]*>Dismiss<\/button>/);

  const app = read('public/js/app.js');
  assert.match(app, /import \{ initUpdateNotice \} from '\.\/update-notice\.js';/);
  assert.match(app, /^initUpdateNotice\(\);$/m);

  // Text from the server is written as text, never parsed as markup.
  const source = read('public/js/update-notice.js');
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML/);
  assert.match(source, /fetch\('\/api\/update'\)/);
  assert.match(source, /\$\('#app-version-number'\)\.textContent = `K6UI v\$\{info\.current\}`/);
});

test('the notice is styled from the tokens and hidden by its attribute', () => {
  const css = read('public/css/shell.css');
  assert.match(css, /\.update-notice\[hidden\] \{ display: none; \}/);
  const rules = css.slice(css.indexOf('.sidebar-foot {'), css.indexOf('.update-notice-dismiss:hover'));
  assert.doesNotMatch(rules, /#[0-9a-f]{3,8}\b|rgba?\(/i, 'colours come from tokens.css');
});
