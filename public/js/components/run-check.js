// Run & Results → "Before you run": what will happen (requests, load sentence, target,
// goals) and a checklist from run-summary.js (every {{variable}} has a value, bodies
// and scripts are valid, a goal is set), each open item with
// a button to the place that fixes it. The recording options live here too, before the
// run. Presentation only: it reads the forms as typed (never a lazy request panel, the
// store, or the mode) and writes text with textContent. One DOM for both modes.
import { $ } from '../dom.js';
import { navigate } from '../nav.js';
import { activateTab, setRequestExpanded } from './req-card.js';
import { readFlowVariables } from './variables-panel.js';
import { chosenGoal, loadSentence, loadShape, raceRequestName, readLoadForm, readVariables } from './load-chart.js';
import { readThresholdFields } from './pass-fail-goals.js';
import { checklistHeadline, goalTexts, preRunChecks, runningScripts } from '../run-summary.js';
import { checkScripts } from '../script-check.js';
import { readStartTime } from './start-time.js';
import { startProblem, startTimeText, waitText } from '../shared/schedule.js';

const ICONS = { ok: '✓', warn: '!', bad: '✕' };
// Load & goals, at one goal card ("Choose Load test" in What to do next).
export function showLoadGoal(goal) {
  navigate('load');
  const card = $(`.load-goal[data-goal="${goal}"]`);
  card?.scrollIntoView({ block: 'center' });
  card?.focus({ preventScroll: true });
}

// Build Flow, at one request: Advanced selects it in the outline, Simple opens its card.
// With `tab` (an editor tab such as 'body'), that tab is shown and its text field `field`
// (a class, such as 'post-script'; default: the first one) focused.
export function showRequest(id, tab = '', field = '') {
  navigate('flow');
  const card = [...document.querySelectorAll('#reqs-main > .req-card')].find(item => item.dataset.requestId === id);
  if (!card) return;
  if (document.documentElement.dataset.uiMode === 'advanced') {
    const entry = [...document.querySelectorAll('#flow-outline .outline-item')].find(item => item.dataset.id === id);
    entry?.click();
  } else {
    setRequestExpanded(card, true);
  }
  card.scrollIntoView({ block: 'start' });
  if (tab) {
    activateTab(card, tab);
    const input = card.querySelector(`.req-section-${tab} textarea${field ? `.${field}` : ''}`);
    input?.scrollIntoView({ block: 'center' });
    input?.focus({ preventScroll: true });
    return;
  }
  (card.querySelector('.req-var-warnings') || card.querySelector('.url'))?.focus?.({ preventScroll: true });
}

// The recording options, opened and in view (from the Requests tab or "What to do next").
export function showRecordingOptions() {
  const prerun = $('#prerun');
  if (!prerun) return;
  prerun.open = true;
  $('#prerun-record')?.scrollIntoView({ block: 'center' });
  $('#log-requests')?.focus({ preventScroll: true });
}

export function runAction(action) {
  if (!action) return;
  if (action.kind === 'view') navigate(action.value);
  else if (action.kind === 'request') showRequest(action.value);
  else if (action.kind === 'request-tab') showRequest(action.value, action.tab, action.field);
  else if (action.kind === 'goal') showLoadGoal(action.value);
  else if (action.kind === 'record') showRecordingOptions();
}

function readState() {
  const flow = readFlowVariables();
  const form = readLoadForm();
  const shape = loadShape(form, form.mode === 'race' ? readVariables() : []);
  const goal = chosenGoal();
  const thresholds = readThresholdFields();
  const outcomeTargets = document.querySelectorAll('#outcome-targets-list .outcome-target-row').length;
  return { flow, form, shape, goal, goals: { ...thresholds, outcomeTargets } };
}

// What the server said of the scripts (POST /api/check-scripts), for the scripts as they
// were then: `key` is those scripts, so a script changed since is not known any more.
let scriptCheck = { key: '', problems: null };
const scriptsKey = scripts => JSON.stringify(scripts);

// Map of request id → { pre, post } for the scripts of `flow`, or null when not known.
function knownScriptProblems(flow) {
  return scriptCheck.key === scriptsKey(runningScripts(flow)) ? scriptCheck.problems : null;
}

// Ask the server about the scripts of the flow as typed, unless that is known already.
// Resolves true when the answer is new (the checklist should be drawn again).
let asking = null;
export async function updateScriptChecks() {
  const scripts = runningScripts(readFlowVariables());
  const key = scriptsKey(scripts);
  if (scriptCheck.key === key && scriptCheck.problems) return false;
  if (asking?.key === key) return asking.promise;
  const promise = checkScripts(scripts.map(item => ({ code: item.code, post: item.part === 'post' }))).then(results => {
    if (asking?.key === key) asking = null;
    if (!results) return false;
    const problems = new Map();
    scripts.forEach((item, index) => {
      problems.set(item.id, { ...problems.get(item.id), [item.part]: results[index] });
    });
    scriptCheck = { key, problems };
    return true;
  });
  asking = { key, promise };
  return promise;
}

// The checklist of run-summary.js for the forms as typed (also read by the Run Test confirmation).
export function readRunChecks(start = readStartTime()) {
  const state = readState();
  return {
    state,
    ...preRunChecks({ flow: state.flow, goals: state.goals, start, scriptProblems: knownScriptProblems(state.flow) }),
  };
}

// One checklist row; `onAction` runs when its button (the place that fixes it) is pressed.
export function checkItem(item, onAction) {
  const row = document.createElement('li');
  row.className = `prerun-item ${item.tone}`;
  row.dataset.check = item.key;
  const icon = document.createElement('span');
  icon.className = 'prerun-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = ICONS[item.tone];
  const body = document.createElement('div');
  body.className = 'prerun-text';
  const sentence = document.createElement('p');
  const status = document.createElement('span');
  status.className = 'sr-only';
  status.textContent = item.tone === 'ok' ? 'OK: ' : item.tone === 'bad' ? 'Problem: ' : 'Check: ';
  sentence.append(status, item.text);
  body.append(sentence);
  if (item.action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn ghost sm';
    button.textContent = item.action.label;
    button.addEventListener('click', onAction);
    body.append(button);
  }
  row.append(icon, body);
  return row;
}

export function renderRunCheck() {
  const list = $('#prerun-checklist');
  if (!list) return;
  const start = readStartTime();
  const { state, facts, items } = readRunChecks(start);

  $('#prerun-requests').textContent = facts.requests
    ? `${facts.requests} will run${facts.off ? ` · ${facts.off} off` : ''}`
    : 'None will run';
  const model = state.shape && !state.shape.problem ? state.shape : null;
  $('#prerun-load').textContent = model
    ? loadSentence(state.form, model, { goal: state.goal, requests: facts.requests,
      raceRequest: state.form.mode === 'race' ? raceRequestName() : '' })
    : state.shape?.problem || 'Finish the load settings first.';
  $('#prerun-target').textContent = facts.hosts.length
    ? facts.hosts.slice(0, 3).join(', ') + (facts.hosts.length > 3 ? ` and ${facts.hosts.length - 3} more` : '')
    : 'Known only during the run';
  $('#prerun-goals').textContent = goalTexts(state.goals).join(', ') || 'None';
  $('#prerun-start').textContent = !start.on ? 'Right away'
    : startProblem(start.startAt) ? 'Pick a start time'
      : `${startTimeText(start.startAt)} (in ${waitText(start.startAt - Date.now())})`;
  $('#prerun-headline').textContent = checklistHeadline(items);

  list.replaceChildren(...items.map(item => checkItem(item, () => runAction(item.action))));

  // The scripts are checked by the server: draw the list again once it has answered.
  updateScriptChecks().then(changed => {
    if (changed && !$('#view-results')?.classList.contains('hidden')) renderRunCheck();
  });
}

// Called once at startup.
export function initRunCheck() {
  window.addEventListener('k6ui:view-shown', event => {
    if (event.detail?.page === 'results') renderRunCheck();
  });
  window.addEventListener('k6ui:project-applied', () => {
    if (!$('#view-results')?.classList.contains('hidden')) renderRunCheck();
  });
  $('#req-log-options')?.addEventListener('click', showRecordingOptions);
  renderRunCheck();
}
