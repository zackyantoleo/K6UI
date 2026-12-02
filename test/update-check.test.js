// The update check (server/update-check.js, GET /api/update) and the version compare it
// shares with the browser (public/js/shared/version.js). Every GitHub answer here is a
// stub: no test reaches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';

import {
  CACHE_MS, CHECK_TIMEOUT_MS, FAILURE_CACHE_MS, K6UI_VERSION, RELEASES_API_URL,
  createUpdateChecker, readRelease, updateCheckEnabled,
} from '../server/update-check.js';
import { compareVersions, isNewerVersion, parseVersion, versionText } from '../public/js/shared/version.js';

const RELEASE_URL = 'https://github.com/zackyantoleo/K6UI/releases/tag/v1.2.0';
// Nothing to show: the check is turned off, or it failed (the About page tells them apart).
const OFF = { current: '1.1.0', latest: null, available: false, url: null, status: 'off' };
const FAILED = { ...OFF, status: 'failed' };

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

// A fetch stub that records each call and answers with `answer(url, init)`.
function stubFetch(answer = () => jsonResponse({ tag_name: 'v1.2.0', html_url: RELEASE_URL })) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return answer(url, init);
  };
  return { fetch, calls };
}

// A clock the test moves by hand.
function clock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: ms => { time += ms; } };
}

function checker(options = {}) {
  return createUpdateChecker({ currentVersion: '1.1.0', env: {}, ...options });
}

// ── Version compare ─────────────────────────────────────────────

test('versions compare by semver precedence', () => {
  // The order of the Semantic Versioning 2.0.0 spec, plus number-by-number cores.
  const ordered = [
    '0.9.9', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2',
    '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.1.0', '1.9.0', '1.10.0', '2.0.0',
  ];
  for (let i = 0; i < ordered.length; i += 1) {
    for (let j = 0; j < ordered.length; j += 1) {
      assert.equal(compareVersions(ordered[i], ordered[j]), Math.sign(i - j), `${ordered[i]} vs ${ordered[j]}`);
    }
  }
});

test('a release tag reads as its version; build metadata is ignored', () => {
  assert.equal(compareVersions('v1.2.0', '1.2.0'), 0);
  assert.equal(compareVersions(' v1.2.0 ', '1.1.0'), 1);
  assert.equal(compareVersions('1.2.0+build.7', '1.2.0'), 0);
  assert.equal(versionText('v1.2.0'), '1.2.0');
  assert.equal(versionText('v1.2.0-rc.1+sha.abc'), '1.2.0-rc.1');
  assert.deepEqual(parseVersion('v2.0.0-beta.3'), { core: [2, 0, 0], pre: ['beta', '3'] });
});

test('anything that is not a version compares as null and is never newer', () => {
  for (const value of ['1.2', '1.2.0.0', 'latest', '01.2.0', '1.02.0', 'v', '', '1.2.0-', '1.2.0-a..b', null, undefined, 120, {}]) {
    assert.equal(parseVersion(value), null, String(value));
    assert.equal(compareVersions(value, '1.0.0'), null, String(value));
    assert.equal(isNewerVersion(value, '1.0.0'), false, String(value));
    assert.equal(isNewerVersion('9.9.9', value), false, String(value));
  }
});

test('isNewerVersion is true only for a strictly newer version', () => {
  assert.equal(isNewerVersion('v1.2.0', '1.1.0'), true);
  assert.equal(isNewerVersion('v1.1.1', '1.1.0'), true);
  assert.equal(isNewerVersion('v1.1.0', '1.1.0'), false);
  assert.equal(isNewerVersion('v1.0.9', '1.1.0'), false);
  assert.equal(isNewerVersion('1.2.0-beta.1', '1.1.0'), true);
  assert.equal(isNewerVersion('1.2.0-beta.1', '1.2.0'), false);
});

// ── The GitHub answer ───────────────────────────────────────────

test('the running version comes from package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(K6UI_VERSION, pkg.version);
  assert.equal(RELEASES_API_URL, 'https://api.github.com/repos/zackyantoleo/K6UI/releases/latest');
  assert.equal(CHECK_TIMEOUT_MS, 3000);
  assert.equal(CACHE_MS, 24 * 60 * 60 * 1000);
});

test('readRelease takes the version from tag_name and keeps only a K6UI release link', () => {
  assert.deepEqual(readRelease({ tag_name: 'v1.2.0', html_url: RELEASE_URL }), { latest: '1.2.0', url: RELEASE_URL });
  const fallback = 'https://github.com/zackyantoleo/K6UI/releases/latest';
  for (const html_url of [undefined, 'javascript:alert(1)', 'https://example.com/K6UI/releases/tag/v1.2.0', 'https://github.com/someone/K6UI/releases/tag/v1.2.0']) {
    assert.deepEqual(readRelease({ tag_name: 'v1.2.0', html_url }), { latest: '1.2.0', url: fallback }, String(html_url));
  }
  for (const body of [null, undefined, 'v1.2.0', {}, { tag_name: 'latest' }, { tag_name: 12 }]) {
    assert.equal(readRelease(body), null, JSON.stringify(body));
  }
});

// ── The check ───────────────────────────────────────────────────

test('a newer release is available, with its version and page', async () => {
  const { fetch, calls } = stubFetch();
  assert.deepEqual(await checker({ fetch }).check(), { current: '1.1.0', latest: '1.2.0', available: true, url: RELEASE_URL, status: 'checked' });
  assert.equal(calls.length, 1);
});

test('the same or an older release is not available', async () => {
  for (const tag of ['v1.1.0', 'v1.0.0', 'v1.1.0-rc.1']) {
    const { fetch } = stubFetch(() => jsonResponse({ tag_name: tag, html_url: RELEASE_URL }));
    const result = await checker({ fetch }).check();
    assert.equal(result.available, false, tag);
    assert.equal(result.latest, versionText(tag), tag);
    assert.equal(result.status, 'checked', tag);
  }
});

test('the request is one GET to the GitHub API naming only K6UI and its version', async () => {
  const { fetch, calls } = stubFetch();
  await checker({ fetch }).check();
  const [{ url, init }] = calls;
  assert.equal(url, RELEASES_API_URL);
  assert.equal(init.method, undefined);   // GET
  assert.equal(init.body, undefined);
  assert.deepEqual(init.headers, { Accept: 'application/vnd.github+json', 'User-Agent': 'K6UI/1.1.0' });
  assert.ok(init.signal instanceof AbortSignal);
});

test('an answer is kept for 24 hours, then asked again', async () => {
  const { fetch, calls } = stubFetch();
  const time = clock();
  const updates = checker({ fetch, now: time.now });
  const first = await updates.check();
  time.advance(CACHE_MS - 1);
  assert.deepEqual(await updates.check(), first);
  assert.deepEqual(await updates.check(), first);
  assert.equal(calls.length, 1);
  time.advance(1);
  await updates.check();
  assert.equal(calls.length, 2);
});

test('pages that ask at once share one request', async () => {
  let release;
  const { fetch, calls } = stubFetch(() => new Promise(resolve => {
    release = () => resolve(jsonResponse({ tag_name: 'v1.2.0', html_url: RELEASE_URL }));
  }));
  const updates = checker({ fetch });
  const answers = [updates.check(), updates.check(), updates.check()];
  await new Promise(setImmediate);
  release();
  const results = await Promise.all(answers);
  assert.equal(calls.length, 1);
  for (const result of results) assert.equal(result.available, true);
});

test('a failed check is quiet, kept for an hour, then tried again', async () => {
  let fail = true;
  const { fetch, calls } = stubFetch(() => {
    if (fail) throw new TypeError('fetch failed');
    return jsonResponse({ tag_name: 'v1.2.0', html_url: RELEASE_URL });
  });
  const time = clock();
  const updates = checker({ fetch, now: time.now });
  assert.deepEqual(await updates.check(), FAILED);
  time.advance(FAILURE_CACHE_MS - 1);
  assert.deepEqual(await updates.check(), FAILED);
  assert.equal(calls.length, 1);
  fail = false;
  time.advance(1);
  assert.equal((await updates.check()).available, true);
  assert.equal(calls.length, 2);
});

test('every failure is { available: false } and never throws', async () => {
  const answers = {
    'offline': () => { throw new TypeError('fetch failed'); },
    'rate limit (403)': () => jsonResponse({ message: 'API rate limit exceeded' }, 403),
    'rate limit (429)': () => jsonResponse({ message: 'Too many requests' }, 429),
    'not found (404)': () => jsonResponse({ message: 'Not Found' }, 404),
    'server error (500)': () => new Response('oops', { status: 500 }),
    'bad JSON': () => new Response('{"tag_name": "v1.2', { status: 200 }),
    'HTML instead of JSON': () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    'JSON null': () => jsonResponse(null),
    'no tag_name': () => jsonResponse({ name: 'K6UI 1.2.0' }),
    'tag that is not a version': () => jsonResponse({ tag_name: 'nightly', html_url: RELEASE_URL }),
    'not a Response': () => undefined,
  };
  for (const [name, answer] of Object.entries(answers)) {
    const { fetch } = stubFetch(answer);
    assert.deepEqual(await checker({ fetch }).check(), FAILED, name);
  }
  // A fetch that throws before it returns a promise (no fetch in this Node).
  const broken = () => { throw new ReferenceError('fetch is not defined'); };
  assert.deepEqual(await checker({ fetch: broken }).check(), FAILED);
});

test('no answer within the timeout is { available: false }, and the request is aborted', async () => {
  let signal;
  const hanging = (_url, init) => { signal = init.signal; return new Promise(() => {}); };
  const started = Date.now();
  assert.deepEqual(await checker({ fetch: hanging, timeoutMs: 30 }).check(), FAILED);
  assert.ok(Date.now() - started < 1000);
  assert.equal(signal.aborted, true);
});

test('a body that stops arriving is cut by the same timeout', async () => {
  const slowBody = () => ({ ok: true, status: 200, json: () => new Promise(() => {}) });
  assert.deepEqual(await checker({ fetch: slowBody, timeoutMs: 30 }).check(), FAILED);
});

test('K6UI_UPDATE_CHECK=0 turns the check off: no request at all', async () => {
  for (const value of ['0', 'false', 'off', 'no', ' OFF ', 'False']) {
    assert.equal(updateCheckEnabled({ K6UI_UPDATE_CHECK: value }), false, value);
    const { fetch, calls } = stubFetch();
    assert.deepEqual(await checker({ fetch, env: { K6UI_UPDATE_CHECK: value } }).check(), OFF, value);
    assert.equal(calls.length, 0, value);
  }
  for (const env of [{}, { K6UI_UPDATE_CHECK: '1' }, { K6UI_UPDATE_CHECK: 'true' }, { K6UI_UPDATE_CHECK: '' }]) {
    assert.equal(updateCheckEnabled(env), true, JSON.stringify(env));
  }
});

test('turning the check off later stops it at once, cached answer or not', async () => {
  const { fetch, calls } = stubFetch();
  const env = {};
  const updates = checker({ fetch, env });
  assert.equal((await updates.check()).available, true);
  env.K6UI_UPDATE_CHECK = '0';
  assert.deepEqual(await updates.check(), OFF);
  assert.equal(calls.length, 1);
});

// ── GET /api/update ─────────────────────────────────────────────

test('GET /api/update answers from the checker; off, it makes no outbound call', async (t) => {
  const realFetch = globalThis.fetch;
  const github = [];
  // The test's own requests go to the local server; a call to anywhere else is GitHub's
  // stub or a failure, never the network.
  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.startsWith('http://127.0.0.1:')) return realFetch(url, init);
    if (href !== RELEASES_API_URL) throw new Error(`Unexpected outbound call: ${href}`);
    github.push(init);
    return jsonResponse({ tag_name: 'v99.0.0', html_url: 'https://github.com/zackyantoleo/K6UI/releases/tag/v99.0.0' });
  };
  const savedEnv = process.env.K6UI_UPDATE_CHECK;
  const { createServer } = await import('../server/index.js');
  const server = createServer({ port: 0, host: '127.0.0.1' });
  await once(server, 'listening');
  t.after(async () => {
    globalThis.fetch = realFetch;
    if (savedEnv === undefined) delete process.env.K6UI_UPDATE_CHECK;
    else process.env.K6UI_UPDATE_CHECK = savedEnv;
    server.close();
    await once(server, 'close');
  });
  const endpoint = `http://127.0.0.1:${server.address().port}/api/update`;

  process.env.K6UI_UPDATE_CHECK = '0';
  const off = await fetch(endpoint);
  assert.equal(off.status, 200);
  assert.equal(off.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await off.json(), { current: K6UI_VERSION, latest: null, available: false, url: null, status: 'off' });
  assert.equal(github.length, 0);

  delete process.env.K6UI_UPDATE_CHECK;
  const on = await fetch(endpoint);
  assert.deepEqual(await on.json(), {
    current: K6UI_VERSION, latest: '99.0.0', available: true,
    url: 'https://github.com/zackyantoleo/K6UI/releases/tag/v99.0.0', status: 'checked',
  });
  await fetch(endpoint);
  assert.equal(github.length, 1);
  assert.equal(github[0].headers['User-Agent'], `K6UI/${K6UI_VERSION}`);
});
