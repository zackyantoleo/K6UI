// Every response forbids framing by another site (clickjacking: a framed K6UI page is
// same-origin, so its requests pass the API guard) and carries the page's content
// security policy (server/security-headers.js). HOST=<network address> prints what
// sharing gives up (server/index.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createServer, sharedNetworkWarning } from '../server/index.js';
import { CONTENT_SECURITY_POLICY } from '../server/security-headers.js';

function get(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers: { host: `localhost:${port}`, ...headers } }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
  });
}

test('the content security policy: no framing, own scripts only, data: images for the icons', () => {
  const directives = new Map(CONTENT_SECURITY_POLICY.split('; ').map((part) => {
    const [name, ...values] = part.split(' ');
    return [name, values.join(' ')];
  }));
  assert.equal(directives.get('frame-ancestors'), "'none'");
  assert.equal(directives.get('default-src'), "'self'");
  assert.equal(directives.has('script-src'), false, "scripts fall back to default-src 'self': no inline script, no eval");
  assert.equal(directives.has('style-src'), false, "styles fall back to default-src 'self': no inline style");
  assert.equal(directives.get('img-src'), "'self' data:");
  assert.equal(directives.get('object-src'), "'none'");
  assert.equal(directives.get('base-uri'), "'none'");
});

test('the page, its files, the API and a refusal all forbid framing', async () => {
  const server = createServer({ port: 0, host: '127.0.0.1' });
  try {
    await once(server, 'listening');
    const { port } = server.address();
    const responses = {
      page: await get(port, '/'),
      script: await get(port, '/js/app.js'),
      api: await get(port, '/api/k6-status', { 'sec-fetch-site': 'same-origin' }),
      'cross-site API call': await get(port, '/api/k6-status', { 'sec-fetch-site': 'cross-site' }),
      'rebinding Host': await get(port, '/', { host: 'evil.example' }),
    };
    assert.equal(responses.page.status, 200);
    assert.equal(responses['cross-site API call'].status, 403);
    assert.equal(responses['rebinding Host'].status, 403);
    for (const [name, response] of Object.entries(responses)) {
      assert.equal(response.headers['content-security-policy'], CONTENT_SECURITY_POLICY, name);
      assert.equal(response.headers['x-frame-options'], 'DENY', name);
      assert.equal(response.headers['x-content-type-options'], 'nosniff', name);
    }
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('HOST=<network address>: the start warning names what a shared K6UI gives up', () => {
  const warning = sharedNetworkWarning('0.0.0.0', {});
  assert.match(warning, /listens on 0\.0\.0\.0/);
  assert.match(warning, /no sign-in/);
  assert.match(warning, /no limit on VUs or duration/);
  assert.match(warning, /loopback address \(K6UI itself included\)/);
  assert.match(warning, /metadata address/);
  assert.match(warning, /DNS rebinding is off/);
});
