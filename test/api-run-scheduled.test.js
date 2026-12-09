// POST /api/run with `startAt`: the server waits, then starts k6 (a fake one here that
// answers `k6 version` and otherwise records its PID and sleeps; nothing is contacted).
// While it waits it sends `waiting` events, holds one of the MAX_RUNS places, and starts
// no k6; a client that leaves during the wait ends it. Bad times, a missing k6 and a bad
// configuration are refused before the stream, not hours later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createServer } from '../server/index.js';
import { MAX_RUNS } from '../server/routes.js';

const MINUTE = 60 * 1000;

const isAlive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function waitFor(check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(done => setTimeout(done, 25));
  }
  return null;
}

const sleep = ms => new Promise(done => setTimeout(done, ms));

// A server with a fake k6 on PATH. `withK6: false` leaves no k6 at all.
async function withServer(run, { withK6 = true } = {}) {
  const binDir = await mkdtemp(join(tmpdir(), 'k6ui-fake-bin-'));
  const pidFile = join(binDir, 'k6.pids');
  if (withK6) {
    await writeFile(join(binDir, 'k6'),
      `#!/bin/sh\nif [ "$1" = "version" ]; then echo "k6 v0.0.0 (fake)"; exit 0; fi\necho $$ >> '${pidFile}'\nexec sleep 30\n`, 'utf8');
    await chmod(join(binDir, 'k6'), 0o755);
  }
  const previousPath = process.env.PATH;
  // Without a fake k6 the PATH holds only the empty folder, so `k6` is not found.
  process.env.PATH = withK6 ? `${binDir}:${previousPath}` : binDir;
  const server = createServer({ port: 0, host: '127.0.0.1' });
  const controllers = [];
  const pids = async () => (await readFile(pidFile, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(Number);
  try {
    await once(server, 'listening');
    const post = (body) => {
      const controller = new AbortController();
      controllers.push(controller);
      return fetch(`http://127.0.0.1:${server.address().port}/api/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    };
    await run({ post, pids, controllers });
  } finally {
    controllers.forEach(controller => controller.abort());
    for (const pid of await pids()) if (isAlive(pid)) process.kill(pid, 'SIGKILL');
    process.env.PATH = previousPath;
    server.closeAllConnections?.();
    await new Promise(done => server.close(done));
    await rm(binDir, { recursive: true, force: true });
  }
}

const config = (extra = {}) => ({
  scenario: { requests: [{ method: 'GET', url: 'http://127.0.0.1:9/never-contacted' }] },
  load: { mode: 'simple', vus: '1', duration: '1s' },
  ...extra,
});

// Every event of a response so far, as { event, data }, filled in while it streams.
function collectEvents(response) {
  const events = [];
  const decoder = new TextDecoder();
  let buffer = '';
  (async () => {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const chunks = buffer.split(/\n\n/);
      buffer = chunks.pop() || '';
      for (const chunk of chunks) {
        const event = /^event: (.+)$/m.exec(chunk)?.[1];
        const data = /^data: (.*)$/m.exec(chunk)?.[1];
        if (event) events.push({ event, data: data ? JSON.parse(data) : null });
      }
      if (done) break;
    }
  })().catch(() => { /* the test aborted the request */ });
  return events;
}

test('a run with startAt sends waiting events, starts no k6 until then, and then starts it', async () => {
  await withServer(async ({ post, pids }) => {
    const startAt = Date.now() + 1500;
    const response = await post(config({ startAt }));
    assert.equal(response.status, 200);
    const events = collectEvents(response);

    assert.ok(await waitFor(() => events.some(item => item.event === 'waiting'), 1000), 'the first waiting event comes at once');
    await sleep(500);
    assert.deepEqual(await pids(), [], 'no k6 before the start time');
    assert.ok(!events.some(item => item.event === 'status'), 'no "Starting k6" before the start time');

    assert.ok(await waitFor(async () => (await pids()).length === 1, 4000), 'k6 started');
    const seenAt = Date.now();
    assert.ok(seenAt >= startAt, 'never before the start time');
    assert.ok(seenAt - startAt < 2000, `started ${seenAt - startAt} ms after the start time`);

    const waiting = events.filter(item => item.event === 'waiting');
    assert.ok(waiting.length >= 2, `${waiting.length} waiting events`);
    for (const { data } of waiting) {
      assert.equal(data.startAt, startAt);
      assert.ok(data.remainingMs > 0 && data.remainingMs <= 1500);
    }
    const remaining = waiting.map(item => item.data.remainingMs);
    assert.deepEqual([...remaining].sort((a, b) => b - a), remaining);

    const starting = await waitFor(() => events.findIndex(item => item.event === 'status'), 2000);
    assert.ok(starting >= 0, 'k6 reports that it starts');
    const lastWaiting = events.map(item => item.event).lastIndexOf('waiting');
    assert.ok(starting > lastWaiting, 'every waiting event comes before k6 starts');
  });
});

test('a client that leaves during the wait never gets a k6, and its place comes back', async () => {
  await withServer(async ({ post, pids, controllers }) => {
    const hour = Date.now() + 60 * MINUTE;
    // A waiting run holds its place: with MAX_RUNS of them the next one is a 429.
    const waiting = [];
    for (let i = 0; i < MAX_RUNS; i++) {
      const response = await post(config({ startAt: hour }));
      assert.equal(response.status, 200);
      await response.body.getReader().read();
      waiting.push(response);
    }
    const refused = await post(config());
    assert.equal(refused.status, 429);
    assert.match((await refused.json()).error, /tests are already running/);

    // The first client leaves: its wait ends and the place is free again.
    controllers[0].abort();
    const again = await waitFor(async () => {
      const response = await post(config({ startAt: hour }));
      return response.status === 429 ? null : response;
    }, 3000);
    assert.equal(again?.status, 200, 'the place came back');
    assert.deepEqual(await pids(), [], 'no k6 was ever started');
  });
});

test('a start time that cannot be waited for is a 400 before the stream, and holds no place', async () => {
  await withServer(async ({ post, pids }) => {
    const cases = [
      [Date.now() - 5000, /already passed/],
      [Date.now() + 8 * 24 * 60 * MINUTE, /more than 7 days/],
      ['2030-01-01T00:00', /Pick a start time/],
      [{ at: 1 }, /Pick a start time/],
      [true, /Pick a start time/],
    ];
    for (const [startAt, pattern] of cases) {
      const response = await post(config({ startAt }));
      assert.equal(response.status, 400, String(startAt));
      assert.match((await response.json()).error, pattern);
    }
    // More refusals than MAX_RUNS places, and an ordinary run still goes through: a refusal holds no place.
    const fine = await post(config());
    assert.equal(fine.status, 200);
    assert.ok(await waitFor(async () => (await pids()).length === 1, 3000), 'an ordinary run still starts at once');
  });
});

test('a configuration the generator refuses is a 400 at once, not after the wait', async () => {
  await withServer(async ({ post, pids }) => {
    const bad = config({ startAt: Date.now() + 60 * MINUTE });
    bad.scenario.requests[0].expectedStatuses = 'not a status';
    const response = await post(bad);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /status/i);
    assert.deepEqual(await pids(), []);
  });
});

test('without k6 on the server a scheduled run is a 503 now, not an error at the start time', async () => {
  await withServer(async ({ post }) => {
    const response = await post(config({ startAt: Date.now() + 60 * MINUTE }));
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /k6 was not found/);
  }, { withK6: false });
});

test('a run without startAt sends no waiting event and starts k6 at once', async () => {
  await withServer(async ({ post, pids }) => {
    const response = await post(config());
    assert.equal(response.status, 200);
    const events = collectEvents(response);
    assert.ok(await waitFor(async () => (await pids()).length === 1, 3000), 'k6 started at once');
    assert.ok(await waitFor(() => events.some(item => item.event === 'status'), 1000));
    assert.ok(!events.some(item => item.event === 'waiting'));
  });
});
