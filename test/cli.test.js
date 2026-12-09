// The `k6ui` command: options, help, and what start-up problems say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCliArgs, startErrorText, main } from '../server/cli.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(root, 'bin/k6ui.js');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// A clean environment: no PORT / HOST from the machine, no call to GitHub.
function cleanEnv() {
  const env = { ...process.env, K6UI_UPDATE_CHECK: '0' };
  delete env.PORT;
  delete env.HOST;
  return env;
}

function runBin(args) {
  return spawnSync(process.execPath, [bin, ...args], { env: cleanEnv(), encoding: 'utf8' });
}

// Starts `k6ui` and resolves with the child and the URL it printed.
function startBin(args) {
  const child = spawn(process.execPath, [bin, ...args], { env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolveStart, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`k6ui printed no address in 10 s: ${out}`)), 10_000);
    child.stdout.on('data', chunk => {
      out += chunk;
      const match = out.match(/K6UI running at http:\/\/localhost:(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolveStart({ child, port: Number(match[1]) });
      }
    });
    child.on('error', reject);
  });
}

test('package.json has a k6ui command that points at an executable file with a node shebang', () => {
  assert.equal(pkg.bin.k6ui, 'bin/k6ui.js');
  assert.ok(statSync(bin).mode & 0o111, 'bin/k6ui.js must be executable');
  assert.match(readFileSync(bin, 'utf8'), /^#!\/usr\/bin\/env node\n/);
});

test('parseCliArgs reads port and host, and nothing means the defaults', () => {
  assert.deepEqual(parseCliArgs([]), { help: false, version: false, port: undefined, host: undefined });
  assert.equal(parseCliArgs(['--port', '8080']).port, 8080);
  assert.equal(parseCliArgs(['-p', '0']).port, 0);
  assert.equal(parseCliArgs(['--port=65535']).port, 65535);
  assert.equal(parseCliArgs(['--host', ' 0.0.0.0 ']).host, '0.0.0.0');
  assert.equal(parseCliArgs(['-h']).help, true);
  assert.equal(parseCliArgs(['--version']).version, true);
});

test('parseCliArgs refuses what cannot work, in words', () => {
  for (const bad of ['abc', '', '-1', '65536', '3000.5', '1e3', ' 80']) {
    assert.throws(() => parseCliArgs([`--port=${bad}`]), /--port must be a whole number from 0 to 65535/, `port "${bad}"`);
  }
  assert.throws(() => parseCliArgs(['--port', '-1']), /ambiguous/);
  assert.throws(() => parseCliArgs(['--host', '  ']), /--host needs an address/);
  assert.throws(() => parseCliArgs(['--nope']), /Unknown option '--nope'/);
  assert.throws(() => parseCliArgs(['stray']), /Unexpected argument 'stray'/);
  assert.throws(() => parseCliArgs(['--port']), /argument missing/);
});

test('startErrorText names the port and a way out', () => {
  assert.match(startErrorText({ code: 'EADDRINUSE', port: 3000 }), /Port 3000 is already in use.*k6ui --port 3001/);
  assert.match(startErrorText({ code: 'EACCES', port: 80 }), /Not allowed to listen on port 80/);
  assert.match(startErrorText({ code: 'EADDRNOTAVAIL', message: 'listen EADDRNOTAVAIL: 1.2.3.4' }, 3000), /could not start: listen EADDRNOTAVAIL/);
});

test('main prints help and version without starting a server, and exits 2 on a bad option', () => {
  const lines = [];
  const io = { log: line => lines.push(line), error: line => lines.push(line), exit: code => `exit ${code}` };
  assert.equal(main(['--help'], io), undefined);
  assert.match(lines.at(-1), /Usage: k6ui \[options\]/);
  assert.equal(main(['--version'], io), undefined);
  assert.equal(lines.at(-1), pkg.version);
  assert.equal(main(['--port', 'x'], io), 'exit 2');
  assert.match(lines.at(-1), /Run k6ui --help/);
});

test('k6ui --help and --version work as a command', () => {
  const help = runBin(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: k6ui \[options\]/);
  const version = runBin(['--version']);
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), pkg.version);
});

test('k6ui with a bad option exits 2 and says what is wrong', () => {
  const result = runBin(['--port', 'abc']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--port must be a whole number/);
  assert.equal(result.stdout, '');
});

test('k6ui --port 0 starts the page on a free port, on this machine only', async () => {
  const { child, port } = await startBin(['--port', '0']);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /K6UI/);
    const api = await fetch(`http://127.0.0.1:${port}/api/k6-status`);
    assert.equal(api.status, 200);
  } finally {
    child.kill();
  }
});

test('k6ui on a port that is taken says so and exits 1', async () => {
  const blocker = createServer();
  await new Promise(done => blocker.listen(0, '127.0.0.1', done));
  const { port } = blocker.address();
  try {
    const child = spawn(process.execPath, [bin, '--port', String(port)], { env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    const code = await new Promise(done => child.on('close', done));
    assert.equal(code, 1);
    assert.match(stderr, new RegExp(`Port ${port} is already in use.*k6ui --port ${port + 1}`));
  } finally {
    blocker.close();
  }
});
