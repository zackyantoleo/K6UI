// The syntax check of request bodies (public/js/shared/json-check.js) and of pre/post-
// processor scripts (server/generator/processors.js through POST /api/check-scripts),
// and the "Before you run" items they make (run-summary.js syntaxChecks).
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { contentTypeOf, isJsonBody, jsonProblem, requestBodyProblem } from '../public/js/shared/json-check.js';
import { processorProblem } from '../server/generator/processors.js';
import { createServer } from '../server/index.js';
import { flowFromConfig } from '../public/js/variables.js';
import { runningScripts, syntaxChecks } from '../public/js/run-summary.js';
import { generateScript } from '../server/generator/index.js';

test('valid JSON passes, {{variables}} included where a value goes', () => {
  for (const body of [
    '{"a": 1}', ' [ ] ', '"text"', '{"a":-1.5e3,"b":[true,false,null],"c":{"d":"\\u00e9\\n"}}',
    '{"id": {{user_id}}, "name": "{{name}}", "tags": [{{tag}}]}', '{{payload}}', '{"o": {{$outcome}}}', '',
  ]) {
    assert.equal(jsonProblem(body), null, body);
  }
});

test('it agrees with JSON.parse once the variables are filled in', () => {
  const bodies = ['{"a":1,}', '[1,2,]', '{a:1}', "{'a':1}", '{"a":1 "b":2}', '{"a": True}', '{"a": 07}', '{"a": 1.}',
    '{"a": "x\ny"}', '{"a":1} // c', '{"a": [1, 2}', '{"a": 1', '{"a"}', '{"a" = 1}', '{"a": "\\q"}', '[1 2]', '{"a":1}{"b":2}',
    '{"a": undefined}', '{"a": NaN}', '{"a": .5}', '{"a": "\\u12"}', '{"a": {{x}}}', '{"a": "{{x}}"}'];
  for (const body of bodies) {
    let parses = true;
    try { JSON.parse(body.replace(/\{\{\$?\w+\}\}/g, '0')); } catch { parses = false; }
    assert.equal(jsonProblem(body) === null, parses, body);
  }
});

test('a problem says what to change, with its line and column', () => {
  const cases = [
    ['{"a": 1,\n}', 'Remove the comma before }: JSON has no trailing comma.', 1, 8],
    ['[1, 2,]', 'Remove the comma before ]: JSON has no trailing comma.', 1, 6],
    ['{name: 1}', 'Put the name in double quotes: "name".', 1, 2],
    ["{'a': 1}", 'Use double quotes (") around names, not single quotes.', 1, 2],
    ['{"a": 1\n "b": 2}', 'A comma is missing before this name.', 2, 2],
    ['{"ok": True}', 'True is not a JSON value: write true in lower case.', 1, 8],
    ['{"a": 1}\n// note', 'JSON has no comments: remove the // or /* */ text.', 2, 1],
    ['{"a": [1}', 'This } closes a list: use ] instead.', 1, 9],
    ['{"a": {"b": 1}', 'The body ends too early: a } is missing.', 1, 15],
    ['{"a": "open', 'This text value is never closed: a " is missing.', 1, 7],
    ['{"a": 1}{"b": 2}', 'There is more text after the JSON value: a body holds one value (wrap several in [ ]).', 1, 9],
  ];
  for (const [body, message, line, column] of cases) {
    const problem = jsonProblem(body);
    assert.deepEqual({ message: problem.message, line: problem.line, column: problem.column }, { message, line, column }, body);
  }
});

test('a body is read as JSON by its Content-Type, a gRPC message always, else by its shape', () => {
  assert.equal(isJsonBody('{"a":1}'), true);
  assert.equal(isJsonBody('[1]'), true);
  assert.equal(isJsonBody('a=1&b=2'), false);
  assert.equal(isJsonBody('<x/>'), false);
  assert.equal(isJsonBody('  '), false);
  assert.equal(isJsonBody('hello', { contentType: 'application/json; charset=utf-8' }), true);
  assert.equal(isJsonBody('hello', { contentType: 'application/vnd.api+json' }), true);
  assert.equal(isJsonBody('{not json}', { contentType: 'text/plain' }), false, 'another type says no');
  assert.equal(isJsonBody('{"a":1}', { contentType: '{{type}}' }), true, 'a type known only during the run');
  assert.equal(isJsonBody('name: x', { grpc: true }), true);

  assert.equal(contentTypeOf([{ key: 'content-TYPE', value: ' text/xml ' }], [{ key: 'Content-Type', value: 'application/json' }]), 'text/xml');
  assert.equal(contentTypeOf([], undefined, [{ key: 'Content-Type', value: 'application/json' }]), 'application/json');
  assert.equal(contentTypeOf(), '');
  assert.equal(requestBodyProblem({ body: '{a}', headers: [{ key: 'Content-Type', value: 'text/plain' }] }), null);
  assert.equal(requestBodyProblem({ body: '{a}' }).line, 1);
});

test('a script problem points into the code as typed', () => {
  assert.deepEqual(processorProblem('vars.a = 1;\nvars.b = ;', false), { message: 'Unexpected ";"', line: 2, column: 10 });
  assert.deepEqual(processorProblem('const a = {\n  b: 1,\n', false),
    { message: 'The script ends too early: a closing ), } or ] is missing', line: 3, column: 1 });
  assert.equal(processorProblem('let x = 010;', false).line, 1, 'strict mode, as k6 reads a module');
  assert.equal(processorProblem('vars.id = JSON.parse(res.body).id;', true), null);
  assert.equal(processorProblem('vars.ok = 1; return;', false), null);
  const redeclared = processorProblem('let res = 1;', true);
  assert.match(redeclared.message, /res/);
  assert.equal(redeclared.line, null, 'only the compiler sees this one: no position');
  assert.throws(
    () => generateScript({ scenario: { requests: [{ method: 'GET', url: 'https://api.test/', preScript: 'vars.a = ;' }] }, load: { mode: 'simple', vus: '1', duration: '1s' } }),
    /^Error: Pre-processor of request 1 is not valid JavaScript: Unexpected ";" \(line 1, column 10\)$/,
  );
});

test('POST /api/check-scripts answers one result per script, in order', async () => {
  const server = createServer({ port: 0, host: '127.0.0.1' });
  try {
    await once(server, 'listening');
    const { port } = server.address();
    const post = body => fetch(`http://127.0.0.1:${port}/api/check-scripts`, {
      method: 'POST', headers: { 'content-type': 'application/json', host: `localhost:${port}` }, body: JSON.stringify(body),
    });
    const res = await post({ scripts: [
      { code: 'vars.a = 1;' }, { code: 'vars.b = ;' }, { code: '' }, { code: 'vars.c = res.status;', post: true }, { code: 'let res;', post: true },
    ] });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const { results } = await res.json();
    assert.equal(results.length, 5);
    assert.deepEqual([results[0], results[2], results[3]], [null, null, null]);
    assert.equal(results[1].line, 1);
    assert.match(results[4].message, /res/);
    assert.equal((await post({})).status, 400);
    assert.equal((await post({ scripts: Array(501).fill({ code: '' }) })).status, 400);
  } finally {
    server.close();
  }
});

test('"Before you run": a body that is not JSON warns, a broken script is a problem, both show where', () => {
  const config = {
    scenario: {
      groups: [{ id: 'grp_xml', name: 'XML', headers: [{ key: 'Content-Type', value: 'application/xml' }] }],
      requests: [
        { id: 'r1', name: 'Log in', method: 'POST', url: 'https://staging.test/login', body: '{"user": "a",}', preScript: 'vars.t = 1;' },
        { id: 'r2', method: 'POST', url: 'https://staging.test/x', body: '{"a": 1', postScript: 'vars.x = ;' },
        { id: 'r3', method: 'POST', url: 'https://staging.test/xml', body: '{xml-ish}', groupId: 'grp_xml' },
        { id: 'r4', method: 'POST', url: 'https://staging.test/off', body: '{bad', enabled: false },
      ],
    },
  };
  const flow = flowFromConfig(config);
  assert.deepEqual(runningScripts(flow), [{ id: 'r1', part: 'pre', code: 'vars.t = 1;' }, { id: 'r2', part: 'post', code: 'vars.x = ;' }]);

  const unknown = syntaxChecks(flow);
  assert.deepEqual(unknown.map(item => [item.key, item.tone]), [['body-json', 'warn']], 'scripts are not judged before the server answers');
  assert.equal(unknown[0].text,
    'The body of "Log in" is not valid JSON (line 1: Remove the comma before }: JSON has no trailing comma). 1 other body has a problem too.');
  assert.deepEqual(unknown[0].action, { label: 'Show the body', kind: 'request-tab', value: 'r1', tab: 'body', field: 'body' });

  const problems = new Map([['r1', { pre: null }], ['r2', { post: { message: 'Unexpected ";"', line: 1, column: 10 } }]]);
  const known = syntaxChecks(flow, problems);
  const scripts = known.find(item => item.key === 'scripts');
  assert.equal(scripts.tone, 'bad');
  assert.equal(scripts.text, 'The post-processor of "Request 2" is not valid JavaScript (line 1: Unexpected ";"): the test cannot start until it is fixed.');
  assert.deepEqual(scripts.action, { label: 'Show the script', kind: 'request-tab', value: 'r2', tab: 'scripts', field: 'post-script' });

  config.scenario.requests = [{ id: 'ok', method: 'POST', url: 'https://staging.test/', body: '{"id": {{id}}}', preScript: 'vars.a = 1;' }];
  assert.deepEqual(syntaxChecks(flowFromConfig(config), new Map([['ok', { pre: null }]])),
    [{ key: 'syntax', tone: 'ok', text: 'The JSON body is valid, and the script is valid JavaScript (syntax only).' }]);
  assert.deepEqual(syntaxChecks(flowFromConfig({ scenario: { requests: [{ id: 'g', method: 'GET', url: 'https://staging.test/' }] } })), [],
    'nothing to check, no item');
});
