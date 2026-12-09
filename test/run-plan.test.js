// The confirmation that opens when Run Test is pressed: the numbers (public/js/run-plan.js,
// pure), the figures shared with the load chart, and the markup / wiring around them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { requestTotalText, runPlan } from '../public/js/run-plan.js';
import { loadFigures, loadShape } from '../public/js/components/load-chart.js';
import { readStyles } from './helpers/styles.js';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../public/index.html');

const project = (load, requests, extra = {}) => ({
  scenario: { groups: extra.groups || [], requests },
  variables: [{ key: 'base_url', value: 'https://staging.example.com' }],
  load,
});
const request = (id, url, more = {}) => ({ id, method: 'GET', url: `{{base_url}}${url}`, sleepAfter: '1', ...more });
const flow = [request('a', '/login?next=1', { method: 'POST' }), request('b', '/me'), request('c', '/orders')];

test('base URLs and endpoints: global variables resolved, each address once, a query string is not part of it', () => {
  const plan = runPlan(project({ mode: 'simple', vus: '5', duration: '30s' }, [...flow, request('d', '/me?page=2')]));
  assert.deepEqual(plan.bases, ['https://staging.example.com']);
  assert.deepEqual(plan.endpoints.map(endpoint => [endpoint.method, endpoint.label]), [['POST', '/login'], ['GET', '/me'], ['GET', '/orders']]);
  assert.equal(plan.requests.perRound, 4, 'the same endpoint twice is still two requests per iteration');
});

test('several base URLs: the endpoint shows its whole address; an unknown host is shown as typed', () => {
  const plan = runPlan(project({ mode: 'simple', vus: '1', duration: '10s' }, [
    request('a', '/x'), { id: 'b', method: 'GET', url: 'https://other.example.com:8443/y', sleepAfter: '1' },
    { id: 'c', method: 'GET', url: '{{host}}/z', sleepAfter: '1' },
  ]));
  assert.deepEqual(plan.bases, ['https://staging.example.com', 'https://other.example.com:8443', '{{host}}']);
  assert.deepEqual(plan.endpoints.map(endpoint => endpoint.label), ['https://staging.example.com/x', 'https://other.example.com:8443/y', '{{host}}/z']);
});

test('a request that is off, in a group that is off, or without a URL is not counted', () => {
  const plan = runPlan(project({ mode: 'simple', vus: '1', duration: '10s' }, [
    request('a', '/a'), request('b', '/b', { enabled: false }), request('c', '/c', { groupId: 'g' }),
    { id: 'd', method: 'GET', url: '', sleepAfter: '1' },
  ], { groups: [{ id: 'g', name: 'Off', enabled: false }] }));
  assert.equal(plan.requests.perRound, 1);
  assert.deepEqual(plan.endpoints.map(endpoint => endpoint.label), ['/a']);
});

test('gRPC: the method is the endpoint', () => {
  const plan = runPlan(project({ mode: 'iterations', vus: '2', iterations: '3' }, [
    { id: 'g', type: 'grpc', url: 'grpc.example.com:443', grpcMethod: 'pkg.Svc/Get', sleepAfter: '0' },
  ]));
  assert.deepEqual(plan.bases, ['grpc.example.com:443']);
  assert.deepEqual(plan.endpoints.map(endpoint => [endpoint.method, endpoint.label]), [['gRPC', '/pkg.Svc/Get']]);
  assert.equal(plan.requests.total, 6);
});

test('iterations: users × iterations × requests, exactly', () => {
  const { requests } = runPlan(project({ mode: 'iterations', vus: '5', iterations: '3' }, flow));
  assert.deepEqual([requests.kind, requests.total, requests.iterations], ['exact', 45, 15]);
  assert.equal(requestTotalText(requests).headline, '45');
  assert.equal(requestTotalText(requests).note, '15 iterations × 3 requests.');
});

test('a conditional group makes a fixed total an upper bound', () => {
  const { requests } = runPlan(project({ mode: 'iterations', vus: '2', iterations: '2' },
    [request('a', '/a'), request('b', '/b', { groupId: 'g' })],
    { groups: [{ id: 'g', name: 'Maybe', enabled: true, runIf: { variable: 'MODE', operator: 'equals', values: ['A'] } }] }));
  assert.deepEqual([requests.kind, requests.total], ['up-to', 8]);
  assert.match(requestTotalText(requests).headline, /^Up to 8$/);
});

test('race burst: every user runs the flow once, plus a warm-up request each unless it is off', () => {
  const race = (warmup) => ({ mode: 'race', vus: '4', maxDuration: '1h', race: { request: '', timing: 'together', spreadMs: '0', offsets: '', leadMs: '2000', warmup, warmupPath: '/' } });
  const on = runPlan(project(race(true), flow)).requests;
  assert.deepEqual([on.kind, on.total, on.extra], ['exact', 16, 4]);
  assert.equal(requestTotalText(on).note, '4 iterations × 3 requests + 4 warm-up requests.');
  assert.equal(runPlan(project(race(false), flow)).requests.total, 12);
  // A project saved before the option existed warms up (the default).
  assert.equal(runPlan(project({ ...race(true), race: { request: '', timing: 'together', leadMs: '2000' } }, flow)).requests.total, 16);
});

test('a timed run with pauses: the pauses cap the iterations (area under the load shape ÷ pause)', () => {
  const stages = { mode: 'stages', stages: [{ duration: '30s', target: '10' }, { duration: '1m', target: '10' }, { duration: '30s', target: '0' }] };
  const { requests } = runPlan(project(stages, flow.slice(0, 2)));
  // 915 user-seconds ÷ 2 s of pause per iteration = 458 iterations (rounded up) × 2 requests.
  assert.deepEqual([requests.kind, requests.iterations, requests.total, requests.pause], ['at-most', 458, 916, 2]);
  assert.match(requestTotalText(requests).headline, /^Up to about 916$/);
  const fixed = runPlan(project({ mode: 'simple', vus: '10', duration: '30s' }, [request('a', '/a', { sleepAfter: '3' })])).requests;
  assert.deepEqual([fixed.kind, fixed.iterations, fixed.total], ['at-most', 100, 100]);
});

test('a timed run without a pause has no total: it depends on how fast the server answers', () => {
  const { requests } = runPlan(project({ mode: 'simple', vus: '10', duration: '30s' }, flow.map(item => ({ ...item, sleepAfter: '0' }))));
  assert.deepEqual([requests.kind, requests.total, requests.perRound], ['open', null, 3]);
  const text = requestTotalText(requests);
  assert.equal(text.headline, 'Not fixed');
  assert.match(text.note, /depends on how fast it is/);
  // The pause counts like the generator reads it: above 0 only; a pause that may be skipped does not cap anything.
  assert.equal(runPlan(project({ mode: 'simple', vus: '1', duration: '5s' }, [{ id: 'a', method: 'GET', url: 'http://x', sleepAfter: '-2' }])).requests.kind, 'open');
  const skippable = runPlan(project({ mode: 'simple', vus: '1', duration: '5s' }, [request('a', '/a', { groupId: 'g' })],
    { groups: [{ id: 'g', name: 'Maybe', enabled: true, runIf: { variable: 'MODE', operator: 'equals', values: ['A'] } }] }));
  assert.equal(skippable.requests.kind, 'open');
});

test('nothing to count: no request runs, or the load settings are not usable yet', () => {
  const none = runPlan(project({ mode: 'simple', vus: '1', duration: '5s' }, [request('a', '/a', { enabled: false })]));
  assert.deepEqual([none.requests.kind, none.bases, none.endpoints], ['none', [], []]);
  assert.equal(requestTotalText(none.requests).note, 'No request will run.');
  const unusable = runPlan(project({ mode: 'simple', vus: '1', duration: 'soon' }, flow));
  assert.equal(unusable.requests.kind, 'none');
  assert.equal(unusable.shape, null);
  assert.equal(requestTotalText(unusable.requests).note, 'Finish the load settings to see the total.');
  assert.equal(runPlan({}).requests.kind, 'none', 'an empty config does not throw');
});

test('a race plan that cannot be planned reports why and counts nothing', () => {
  const plan = runPlan(project({ mode: 'race', vus: '4', race: { timing: 'spread', spreadMs: 'later', leadMs: '2000' } }, flow));
  assert.equal(plan.shape, null);
  assert.match(plan.problem, /^Race burst:/);
  assert.equal(plan.requests.kind, 'none');
});

test('the figures under the chart are the ones the Load view shows', () => {
  const form = { mode: 'stages', stages: [{ duration: '10s', target: '2' }, { duration: '20s', target: '5' }] };
  const shape = loadShape(form);
  assert.deepEqual(loadFigures(form, shape, 'custom'), { mode: 'Staged', peak: '5 users', total: '30s', axisStart: '0s', axisEnd: '30s' });
  assert.equal(loadFigures(form, shape, 'stress').mode, 'Stress');
  assert.deepEqual(loadFigures({ mode: 'iterations', vus: '2', iterations: '1' }, loadShape({ mode: 'iterations', vus: '2', iterations: '1' }), 'custom'),
    { mode: 'Iterations', peak: '2 users', total: 'Up to 1h', axisStart: '0s', axisEnd: 'until every iteration is done' });
  assert.deepEqual(loadFigures({ mode: 'simple' }, null), { mode: 'Fixed VUs', peak: '—', total: '—', axisStart: '0s', axisEnd: '' });
});

test('markup: the dialog names every figure and is a modal dialog with two buttons', () => {
  const start = html.indexOf('id="run-confirm-modal"');
  const modal = html.slice(start, html.indexOf('<script type="module"', start));
  assert.match(modal, /role="dialog" aria-modal="true" aria-labelledby="run-confirm-title"/);
  for (const id of ['run-confirm-total', 'run-confirm-total-note', 'run-confirm-endpoint-count', 'run-confirm-endpoint-hint',
    'run-confirm-peak', 'run-confirm-mode', 'run-confirm-duration', 'run-confirm-start', 'run-confirm-sentence', 'run-confirm-chart',
    'run-confirm-axis-start', 'run-confirm-axis-end', 'run-confirm-bases', 'run-confirm-endpoints', 'run-confirm-cancel', 'run-confirm-go',
    'run-confirm-checks', 'run-confirm-checks-title', 'run-confirm-check-list']) {
    assert.equal(html.split(`id="${id}"`).length, 2, id);
  }
  assert.ok(html.indexOf('id="run-confirm-modal"') > html.indexOf('id="k6-import-modal"'));
  assert.match(modal, /id="run-confirm-chart" class="load-chart"/, 'the chart shares the Load view styles');
  assert.match(html.slice(html.indexOf('id="run-confirm-modal"')), /^id="run-confirm-modal" class="modal-overlay hidden"/, 'closed until Run Test is pressed');
  // The open checklist items sit outside the scrolling body, right above the buttons, hidden until there is one.
  const checks = modal.indexOf('id="run-confirm-checks"');
  assert.ok(checks > modal.lastIndexOf('id="run-confirm-endpoints"') && checks < modal.indexOf('class="modal-actions"'));
  assert.match(modal, /<\/section>\n    <\/div>\n    <section id="run-confirm-checks" class="run-confirm-checks" aria-labelledby="run-confirm-checks-title" hidden>/,
    'after the body closes');
  assert.match(modal, /aria-describedby="run-confirm-lede run-confirm-checks-title"/, 'read out when the dialog opens');
});

test('wiring: Run Test goes through the confirmation, which runTest awaits after validating; "Before you run" skips it', () => {
  const runner = read('../public/js/runner.js');
  const body = runner.slice(runner.indexOf('export async function runTest'), runner.indexOf('export function stopTest'));
  assert.match(body, /^export async function runTest\(\{ confirm = true \} = \{\}\)/);
  assert.match(body, /if \(confirm && !\(await confirmRun\(config, \{ goal, start \}\)\)\) return;/);
  const order = ['validate(config)', 'startIssue()', 'await confirmRun(', 'resetRunWorkspace(config)', 'fetch(\'/api/run\''].map(part => body.indexOf(part));
  assert.ok(order.every(position => position > 0), 'each step is there');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'validate, check the start time, confirm, then reset and send');
  const app = read('../public/js/app.js');
  // Wrapped: the click event must not reach runTest as its options.
  for (const id of ['run-btn', 'results-run-btn']) assert.match(app, new RegExp(`\\$\\('#${id}'\\)\\.addEventListener\\('click', \\(\\) => runTest\\(\\)\\)`), id);
  assert.match(app, /\$\('#prerun-run-btn'\)\.addEventListener\('click', \(\) => runTest\(\{ confirm: false \}\)\)/,
    'the button under the checklist runs straight away');
  assert.doesNotMatch(app, /addEventListener\('click', runTest\)/);
  assert.match(app, /initRunConfirm\(\);/);
});

test('styles: the dialog uses tokens only and stacks on a phone', () => {
  const css = readStyles();
  const rules = css.split('\n').filter(line => /^\.run-confirm|^  \.run-confirm/.test(line)).join('\n');
  assert.ok(rules.length > 0);
  assert.doesNotMatch(rules, /#[0-9a-f]{3,8}\b|rgba?\(/i, 'no raw colours');
  assert.match(css, /@media \(max-width: 700px\) \{[^@]*\.run-confirm-stats \{ grid-template-columns: minmax\(0, 1fr\); \}/);
});
