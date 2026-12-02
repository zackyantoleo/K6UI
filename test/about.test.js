// About page (public/js/about.js, #view-about): the update and k6 lines, the links from
// one constant, and the wording kept in step with NOTICE and the README.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { k6VersionText, runningVersion, updateStatus } from '../public/js/about.js';
import { LINKS, RELEASE_PAGE_PREFIX, isReleasePage } from '../public/js/shared/links.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const oneSpace = text => text.replace(/\s+/g, ' ');
const html = read('public/index.html');
const aboutView = html.slice(html.indexOf('<section id="view-about"'), html.indexOf('</div>\n        </section>', html.indexOf('<section id="view-about"')));

const RELEASE_URL = 'https://github.com/zackyantoleo/K6UI/releases/tag/v1.2.0';

// ── The Updates, K6UI and k6 lines ──────────────────────────────

test('the Updates line tells a newer release, up to date, off and not known apart', () => {
  assert.deepEqual(updateStatus({ current: '1.1.0', latest: '1.2.0', available: true, url: RELEASE_URL, status: 'checked' }), {
    tone: 'new', text: 'K6UI v1.2.0 is available.', link: { text: "What's new", href: RELEASE_URL },
  });
  assert.deepEqual(updateStatus({ current: '1.1.0', latest: '1.1.0', available: false, url: RELEASE_URL, status: 'checked' }), {
    tone: 'ok', text: 'Up to date (the latest release is v1.1.0).',
  });
  assert.deepEqual(updateStatus({ current: '1.1.0', latest: null, available: false, url: null, status: 'off' }), {
    tone: 'muted', text: 'The update check is off (K6UI_UPDATE_CHECK=0).',
  });
  const unknown = { tone: 'muted', text: 'Could not check for a newer release.' };
  assert.deepEqual(updateStatus({ current: '1.1.0', latest: null, available: false, url: null, status: 'failed' }), unknown);
  // No answer, or one from a server without `status`: nothing is claimed.
  for (const info of [null, undefined, {}, { current: '1.1.0', latest: '1.2.0', available: true, url: RELEASE_URL }]) {
    assert.deepEqual(updateStatus(info), unknown, JSON.stringify(info));
  }
});

test('the release link only ever points at a release page of K6UI', () => {
  for (const url of ['https://evil.example/releases/', 'javascript:alert(1)', null, 'https://github.com/zackyantoleo/K6UI']) {
    const status = updateStatus({ current: '1.1.0', latest: '1.2.0', available: true, url, status: 'checked' });
    assert.equal(status.link.href, LINKS.latestRelease, String(url));
  }
  assert.ok(isReleasePage(RELEASE_URL));
  assert.equal(RELEASE_PAGE_PREFIX, 'https://github.com/zackyantoleo/K6UI/releases/');
});

test('the running version and the k6 version read from the local server', () => {
  assert.equal(runningVersion({ current: '1.1.0' }), 'v1.1.0');
  assert.equal(runningVersion({ current: 'v1.1.0' }), 'v1.1.0');
  for (const info of [null, {}, { current: '' }, { current: 'dev' }]) assert.equal(runningVersion(info), null);

  assert.equal(k6VersionText({ installed: true, version: 'k6 v2.4.0 (commit/dd93959, go1.26.11, linux/amd64)' }),
    'k6 v2.4.0 (commit/dd93959, go1.26.11, linux/amd64)');
  assert.equal(k6VersionText({ installed: true, version: 'k6 v1.0.0 (go1.24, linux/amd64)\nExtensions:\n  github.com/x/xk6-y v0.1.0' }),
    'k6 v1.0.0 (go1.24, linux/amd64)');
  assert.equal(k6VersionText({ installed: true }), 'k6 is installed (version not known)');
  assert.equal(k6VersionText({ installed: false }), 'k6 not found');
  assert.equal(k6VersionText(null), 'k6 not found');
});

// ── Links ───────────────────────────────────────────────────────

test('every link has one address in LINKS, on GitHub over HTTPS', () => {
  assert.ok(Object.isFrozen(LINKS));
  for (const [name, href] of Object.entries(LINKS)) {
    assert.match(href, /^https:\/\/github\.com\/zackyantoleo(\/K6UI)?([/#]|$)/, name);
  }
  assert.equal(LINKS.creator, 'https://github.com/zackyantoleo');
  assert.equal(LINKS.newIssue, 'https://github.com/zackyantoleo/K6UI/issues/new');
  // Addresses live only in shared/links.js: none written into these files.
  for (const file of ['public/js/about.js', 'public/js/update-notice.js', 'server/update-check.js']) {
    assert.doesNotMatch(read(file).replace('https://api.github.com/', ''), /https?:\/\//, file);
  }
  assert.doesNotMatch(aboutView, /href=/, 'the About page gets every address from LINKS');
});

test('the About page links name a LINKS entry and open in a new tab without an opener', () => {
  const anchors = aboutView.match(/<a\b[^>]*>/g);
  assert.ok(anchors.length >= 7);
  for (const anchor of anchors) {
    assert.match(anchor, /target="_blank" rel="noopener noreferrer"/, anchor);
    const name = anchor.match(/data-link="([^"]+)"/)?.[1];
    if (anchor.includes('id="about-update-link"')) continue;   // set from the update check
    assert.ok(name in LINKS, anchor);
  }
  const used = new Set([...aboutView.matchAll(/data-link="([^"]+)"/g)].map(match => match[1]));
  assert.deepEqual([...used].sort(), ['changelog', 'creator', 'license', 'newIssue', 'readme', 'releases', 'repository']);
  const source = read('public/js/about.js');
  assert.match(source, /\$\$\('#view-about a\[data-link\]'\)/);
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML/);
});

// ── Wording, from NOTICE and the README ─────────────────────────

test('the About page says what NOTICE and the README say', () => {
  const page = oneSpace(aboutView);
  const notice = oneSpace(read('NOTICE'));
  const tagline = read('README.md').match(/^\*\*(.+)\*\*$/m)[1];
  assert.ok(page.includes(`<p class="about-tagline">${tagline}</p>`), 'the README tagline');
  assert.ok(notice.includes(`<${LINKS.creator}>`), 'NOTICE names the same creator page');
  assert.match(page, /Made by <a data-link="creator"[^>]*>Zackyanto<\/a>/);

  const commercial = 'Commercial licenses, to use K6UI under terms other than the AGPL, are available from the copyright holder';
  assert.ok(notice.includes(commercial) && page.includes(commercial), 'commercial licenses');
  const trademarks = 'k6 and Grafana are trademarks of Grafana Labs. K6UI is an independent project and is not affiliated with or endorsed by Grafana Labs';
  assert.ok(notice.includes(trademarks) && page.includes(trademarks), 'trademark note');
  assert.match(page, /AGPL, version 3 only/);
  assert.match(page, /The only call K6UI itself makes to the internet is the update check; start K6UI with <code>K6UI_UPDATE_CHECK=0<\/code> to turn it off\./);
  // A name and a profile link only: no address or other personal detail.
  assert.doesNotMatch(page, /@|mailto:|linkedin|coffee/i);
});

// ── Opening it ──────────────────────────────────────────────────

test('the sidebar version opens the About page in both modes', () => {
  const foot = html.slice(html.indexOf('<footer class="sidebar-foot">'), html.indexOf('</footer>'));
  assert.match(foot, /<button type="button" class="app-version" id="app-version">\s*<span id="app-version-number">K6UI<\/span>\s*<span class="app-version-about">About<\/span>\s*<\/button>/);
  assert.match(html, /<section id="view-about" class="view hidden">/);
  // Not a step or category: no nav entry, so neither mode's nav marks a link for it.
  assert.doesNotMatch(html, /data-view="about"/);

  const nav = read('public/js/nav.js');
  assert.match(nav, /STEP_TITLES = \{[^}]*about: +'About K6UI'/s);
  assert.match(nav, /CATEGORY_TITLES = \{[^}]*about: +'About K6UI'/s);
  const source = read('public/js/about.js');
  assert.match(source, /opener\.addEventListener\('click', \(\) => navigate\('about'\)\)/);
  assert.match(source, /fetch\(url\)/);
  assert.match(source, /getJson\('\/api\/update'\), getJson\('\/api\/k6-status'\)/);

  const app = read('public/js/app.js');
  assert.match(app, /import \{ initAbout \} from '\.\/about\.js';/);
  assert.match(app, /^initAbout\(\);$/m);
});

test('the About page and the version button are styled from the tokens', () => {
  const views = read('public/css/views.css');
  const rules = views.slice(views.indexOf('/* ── About'), views.indexOf('/* ── Data files'));
  assert.ok(rules.includes('.about {'));
  assert.doesNotMatch(rules, /#[0-9a-f]{3,8}\b|rgba?\(/i, 'colours come from tokens.css');
  const shell = read('public/css/shell.css');
  const button = shell.slice(shell.indexOf('.app-version {'), shell.indexOf('.update-notice {'));
  assert.ok(button.includes('cursor: pointer'));
  assert.doesNotMatch(button, /#[0-9a-f]{3,8}\b|rgba?\(/i);
});
