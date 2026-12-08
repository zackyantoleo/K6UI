// The environment a project's scripts see, with the real k6 binary (skipped when `k6`
// is not on PATH): in a run and in Send once, __ENV holds only the variables
// K6UI_SCRIPT_ENV names, values as they are, while the k6 process keeps its own
// environment (HTTP_PROXY still sends the request through the proxy).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';

import { createServer } from '../server/index.js';
import { consoleMessageOf } from '../server/k6-console.js';

function hasK6() {
  try {
    execFileSync('k6', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const options = { skip: !hasK6() && 'the k6 binary is not on PATH', timeout: 60_000 };

const ALLOWED_VALUE = 'a,b=c "q" \'x\' ü';
const TARGET = 'http://k6ui-env-check.invalid/hello';
const PREFIX = 'K6UI_ENV ';

const project = {
  scenario: {
    requests: [{
      id: 'req_env', name: 'Env', method: 'GET', url: TARGET,
      preScript: `console.log(${JSON.stringify(PREFIX)} + JSON.stringify(__ENV));`,
    }],
  },
  load: { mode: 'iterations', vus: '1', iterations: '1' },
};

// Sets `values` on process.env (the k6 child inherits it) and gives back a restore().
function setEnv(values) {
  const before = Object.fromEntries(Object.keys(values).map(name => [name, process.env[name]]));
  Object.assign(process.env, values);
  return () => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}

const envOf = text => (text?.startsWith(PREFIX) ? JSON.parse(text.slice(PREFIX.length)) : undefined);

test('real k6: scripts read only the variables K6UI_SCRIPT_ENV names; k6 still uses HTTP_PROXY', options, async () => {
  // A forward proxy on 127.0.0.1: answers every request itself and keeps the URL asked for.
  const proxied = [];
  const proxy = http.createServer((req, res) => {
    proxied.push(req.url);
    res.end('via proxy');
  });
  await new Promise(done => proxy.listen(0, '127.0.0.1', done));
  const restore = setEnv({
    K6UI_SCRIPT_ENV: 'K6UI_TEST_ALLOWED, K6UI_TEST_UNSET',
    K6UI_TEST_ALLOWED: ALLOWED_VALUE,
    K6UI_TEST_SECRET: 'must-not-reach-a-script',
    HTTP_PROXY: `http://127.0.0.1:${proxy.address().port}`,
    NO_PROXY: '127.0.0.1,localhost',
  });
  const app = createServer({ port: 0, host: '127.0.0.1' });
  await once(app, 'listening');
  const api = `http://127.0.0.1:${app.address().port}/api`;
  try {
    // A run: the console line of the pre-processor arrives as a `log` event.
    const response = await fetch(`${api}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(project),
    });
    assert.equal(response.status, 200);
    const text = await response.text();
    const events = text.split('\n\n').filter(Boolean).map(part => ({
      event: /^event: (.+)$/m.exec(part)?.[1],
      data: JSON.parse(/^data: (.*)$/m.exec(part)?.[1] ?? 'null'),
    }));
    assert.equal(events.find(item => item.event === 'done')?.data.code, 0);
    const runEnv = events
      .filter(item => item.event === 'log')
      .map(item => envOf(consoleMessageOf(item.data.line.trimEnd())))
      .find(Boolean);
    assert.deepEqual(runEnv, { K6UI_TEST_ALLOWED: ALLOWED_VALUE }, 'a run: only the named variable, value as it is');

    // Send once: the same pre-processor, its console line in `log`.
    const sent = await fetch(`${api}/send-once`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: project, requestId: 'req_env' }),
    }).then(res => res.json());
    assert.equal(sent.sent, true, JSON.stringify(sent));
    assert.equal(sent.response.status, 200);
    assert.equal(sent.response.body, 'via proxy');
    const onceEnv = sent.log.map(entry => envOf(entry.text)).find(Boolean);
    assert.deepEqual(onceEnv, { K6UI_TEST_ALLOWED: ALLOWED_VALUE }, 'Send once: only the named variable');

    assert.deepEqual(proxied, [TARGET, TARGET], 'k6 kept HTTP_PROXY from its own environment');
  } finally {
    restore();
    app.closeAllConnections?.();
    await new Promise(done => app.close(done));
    proxy.closeAllConnections?.();
    await new Promise(done => proxy.close(done));
  }
});
