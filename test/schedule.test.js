// "When to start": a test that waits for a set time before its first request.
// The pure rules (public/js/shared/schedule.js), the wait itself (server/start-wait.js),
// the checklist item before a run, and the markup. The server side with a fake k6 is in
// api-run-scheduled.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  MAX_START_DELAY_MS, defaultStartAt, inputValueOf, startAtFromInput, startProblem, startTimeText, waitText,
} from '../public/js/shared/schedule.js';
import { preRunChecks } from '../public/js/run-summary.js';
import { flowFromConfig } from '../public/js/variables.js';
import { GLOSSARY } from '../public/js/glossary.js';
import { waitForStart } from '../server/start-wait.js';
import { generateScript } from '../server/generator/index.js';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const MINUTE = 60 * 1000;

test('a start time is valid when it is a moment between now and 7 days from now', () => {
  const now = Date.UTC(2026, 11, 9, 3, 0, 0);
  assert.equal(startProblem(now + MINUTE, now), '');
  assert.equal(startProblem(now, now), '', 'now itself can still be waited for');
  assert.equal(startProblem(now + MAX_START_DELAY_MS, now), '', 'exactly 7 days');
  assert.match(startProblem(now - 1, now), /already passed/);
  assert.match(startProblem(now + MAX_START_DELAY_MS + 1, now), /more than 7 days/);
  for (const bad of [NaN, Infinity, '', '1765249200000', null, undefined, {}]) {
    assert.match(startProblem(bad, now), /Pick a start time/, `${String(bad)} is not a moment`);
  }
});

test('the time field is read in the browser time zone and written back unchanged', () => {
  assert.ok(Number.isNaN(startAtFromInput('')));
  assert.ok(Number.isNaN(startAtFromInput('2026-12-10')), 'a date alone');
  assert.ok(Number.isNaN(startAtFromInput('10:30')), 'a time alone');
  assert.ok(Number.isNaN(startAtFromInput('2026-12-10T25:61x')));
  for (const typed of ['2026-12-10T02:30', '2026-12-10T14:05:00']) {
    const moment = startAtFromInput(typed);
    assert.equal(moment, new Date(typed).getTime(), 'local time, whatever the server zone is');
    assert.equal(inputValueOf(moment), typed.slice(0, 16));
  }
});

test('the first offer is the next full hour, at least 5 minutes away', () => {
  const at = (hour, minute) => new Date(2026, 11, 9, hour, minute).getTime();
  assert.equal(defaultStartAt(at(10, 20)), at(11, 0));
  assert.equal(defaultStartAt(at(10, 0)), at(11, 0), 'on the hour: the next one');
  assert.equal(defaultStartAt(at(10, 56)), at(12, 0), 'too close: the hour after');
  assert.equal(defaultStartAt(at(10, 55)), at(11, 0), 'exactly 5 minutes is enough');
});

test('a wait is written in whole units, rounded up, never 0 while it is still ahead', () => {
  assert.equal(waitText(0), 'now');
  assert.equal(waitText(-5000), 'now');
  assert.equal(waitText(1), '1m');
  assert.equal(waitText(45 * 1000), '1m');
  assert.equal(waitText(90 * MINUTE), '1h 30m');
  assert.equal(waitText(3 * 3600 * 1000 + 15 * MINUTE), '3h 15m');
  assert.equal(waitText(26 * 3600 * 1000), '1d 2h 0m');
  assert.equal(waitText(1, { seconds: true }), '1s');
  assert.equal(waitText(61 * 1000, { seconds: true }), '1m 1s');
  assert.equal(waitText(3605 * 1000, { seconds: true }), '1h 0m 5s');
  assert.equal(waitText(2 * 3600 * 1000 + 14 * MINUTE + 10 * 1000, { seconds: true }), '2h 14m 10s');
  assert.match(startTimeText(Date.UTC(2026, 11, 10, 2, 30)), /\d/);
});

test('waitForStart ticks while it waits, then resolves true at the start time', async () => {
  const startAt = Date.now() + 160;
  const ticks = [];
  const reached = await waitForStart(startAt, { tickMs: 30, onTick: remaining => ticks.push(remaining) });
  assert.equal(reached, true);
  assert.ok(Date.now() >= startAt, 'never early');
  assert.ok(ticks.length >= 3, `ticked ${ticks.length} times`);
  assert.ok(ticks.every(remaining => remaining > 0 && remaining <= 160));
  assert.deepEqual([...ticks].sort((a, b) => b - a), ticks, 'what is left only goes down');
});

test('waitForStart on a time that has passed resolves at once, without a tick', async () => {
  let ticked = false;
  assert.equal(await waitForStart(Date.now() - 1, { onTick: () => { ticked = true; } }), true);
  assert.equal(ticked, false);
});

test('waitForStart ends with false when the signal aborts, and stops ticking', async () => {
  const controller = new AbortController();
  let ticks = 0;
  const waiting = waitForStart(Date.now() + 60_000, { signal: controller.signal, tickMs: 20, onTick: () => { ticks += 1; } });
  await new Promise(done => setTimeout(done, 70));
  controller.abort();
  assert.equal(await waiting, false);
  const seen = ticks;
  await new Promise(done => setTimeout(done, 80));
  assert.equal(ticks, seen, 'no tick after the abort');
  assert.ok(seen >= 2);
  assert.equal(await waitForStart(Date.now() + 60_000, { signal: controller.signal }), false, 'already aborted');
});

test('waitForStart follows the wall clock: a clock that jumped past the start time starts it at once', async () => {
  let offset = 0;
  const now = () => Date.now() + offset;
  const waiting = waitForStart(Date.now() + 3_600_000, { tickMs: 20, now });
  await new Promise(done => setTimeout(done, 50));
  offset = 3_600_000;
  assert.equal(await waiting, true);
});

const flow = flowFromConfig({
  scenario: { requests: [{ id: 'req_a', name: 'Home', method: 'GET', url: 'https://staging.example.com/' }] },
});
const goals = { p95: '500', errorRate: '1', outcomeTargets: 0 };

test('the checklist says when the first request goes out, or what is wrong with the time', () => {
  const now = Date.UTC(2026, 11, 9, 3, 0, 0);
  const keys = start => preRunChecks({ flow, goals, start, now }).items.map(item => item.key);
  assert.deepEqual(keys(null), ['variables', 'target', 'goals'], 'no start time: the checklist is as before');
  assert.deepEqual(keys({ on: false, startAt: now - 1 }), ['variables', 'target', 'goals'], 'off: whatever is typed is ignored');

  const ok = preRunChecks({ flow, goals, start: { on: true, startAt: now + 90 * MINUTE }, now }).items.at(-1);
  assert.equal(ok.key, 'start');
  assert.equal(ok.tone, 'ok');
  assert.match(ok.text, /in 1h 30m/);
  assert.match(ok.text, /Keep K6UI open in this tab/);

  for (const startAt of [now - 1, NaN, now + MAX_START_DELAY_MS + 1]) {
    const bad = preRunChecks({ flow, goals, start: { on: true, startAt }, now }).items.at(-1);
    assert.equal(bad.key, 'start');
    assert.equal(bad.tone, 'bad', String(startAt));
    assert.deepEqual(bad.action, { label: 'Set the start time', kind: 'view', value: 'load' });
  }
});

test('the choice sits in Load & goals, with a help entry, and never in the project or the script', () => {
  const html = read('../public/index.html');
  const load = html.slice(html.indexOf('id="load-block-load"'), html.indexOf('id="load-block-goals"'));
  assert.match(load, /id="load-start"/, 'part of the load category, so Advanced shows it with the load settings');
  assert.match(load, /<input type="checkbox" id="start-later" \/>/);
  assert.match(load, /<input type="datetime-local" id="start-at" \/>/);
  assert.match(load, /<div class="field hidden" id="start-at-field">/, 'the time shows once the switch is on');
  assert.match(load, /<span class="field-note" id="start-at-note" role="status" aria-live="polite">/);
  assert.match(load, /data-help="startAt"/);
  assert.ok(GLOSSARY.startAt?.text.length > 40, 'the help entry exists');
  assert.match(html, /<dt>Starts<\/dt><dd id="prerun-start">Right away<\/dd>/);

  // A choice about this run: not in what a project file, the draft or a script is made of.
  for (const file of ['config.js', 'project-store.js', 'project-io.js', 'draft.js']) {
    assert.doesNotMatch(read(`../public/js/${file}`), /startAt|start-at|start-later/, `${file} does not know it`);
  }
  const config = { scenario: { requests: [{ method: 'GET', url: 'https://staging.example.com/' }] }, load: { mode: 'simple', vus: '1', duration: '5s' } };
  assert.equal(generateScript({ ...config, startAt: Date.now() + MINUTE }), generateScript(config), 'the script is the same');

  const runner = read('../public/js/runner.js');
  assert.match(runner, /JSON\.stringify\(start\.on \? \{ \.\.\.config, startAt: start\.startAt \} : config\)/, 'only sent when it is on');
});
