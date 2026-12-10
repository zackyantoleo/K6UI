// The confirmation that opens when Run Test is pressed: what the run will do before anything
// is sent — the total number of requests, the endpoints and base URLs, the load profile with
// its chart, and when it starts. Presentation only: it shows the config object that is about
// to be sent (numbers come from run-plan.js) and changes nothing in the project, the draft or
// the script. Above the buttons it lists the open items of the "Before you run" checklist
// (a {{variable}} sent as plain text, a body or script that is not valid, no goal); with a
// problem among them the button reads "Run anyway". `confirmRun()` resolves true on Run,
// false on Cancel, Escape, a click outside or an item's button (which goes to the place that
// fixes it). Project data (URLs, paths) goes in with textContent.
import { $, el, setText } from '../dom.js';
import { drawLoadChart, loadFigures, loadSentence, raceRequestName } from './load-chart.js';
import { requestTotalText, runPlan } from '../run-plan.js';
import { checklistHeadline, openChecks, runButtonLabel } from '../run-summary.js';
import { checkItem, readRunChecks, runAction } from './run-check.js';
import { startProblem, startTimeText, waitText } from '../shared/schedule.js';

// A project can hold hundreds of requests: the list shows this many and says how many more.
const MAX_ENDPOINTS = 100;

const plural = (count, noun) => `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`;

function startText(start) {
  if (!start?.on || startProblem(start.startAt)) return 'Starts right away';
  return `Starts ${startTimeText(start.startAt)} (in ${waitText(start.startAt - Date.now())})`;
}

function fillEndpoints(endpoints) {
  const list = $('#run-confirm-endpoints');
  list.replaceChildren(...endpoints.slice(0, MAX_ENDPOINTS).map(endpoint => {
    const item = el('li', 'run-confirm-endpoint');
    item.append(el('span', `method-badge m-${endpoint.method === 'gRPC' ? 'POST' : endpoint.method}`, endpoint.method),
      el('span', 'run-confirm-path', endpoint.label));
    return item;
  }));
  if (endpoints.length > MAX_ENDPOINTS) list.append(el('li', 'run-confirm-more', `and ${plural(endpoints.length - MAX_ENDPOINTS, 'more endpoint')}`));
}

// The open checklist items above the buttons; nothing (and no heading) when every check is fine.
function fillChecks(checks) {
  const open = openChecks(checks);
  const section = $('#run-confirm-checks');
  section.hidden = !open.length;
  setText('#run-confirm-checks-title', open.length ? checklistHeadline(checks) : '');
  $('#run-confirm-check-list').replaceChildren(...open.map(item => checkItem(item, () => {
    // It goes somewhere else in the page: the dialog closes first, as a Cancel.
    asking?.finish(false);
    runAction(item.action);
  })));
  setText('#run-confirm-go', runButtonLabel(checks));
}

// `goal` = the chosen load goal (names the profile), `start` = "When to start" as typed,
// `checks` = the items of the "Before you run" checklist (run-summary.js `preRunChecks()`).
export function fillRunConfirm(config, { goal = 'custom', start = null, checks = [] } = {}) {
  fillChecks(checks);
  const plan = runPlan(config);
  const total = requestTotalText(plan.requests);
  setText('#run-confirm-total', total.headline);
  setText('#run-confirm-total-note', total.note);

  setText('#run-confirm-endpoint-count', plan.endpoints.length ? plural(plan.endpoints.length, 'endpoint') : '0');
  setText('#run-confirm-endpoint-hint', plan.requests.perRound ? `${plural(plan.requests.perRound, 'request')} in each iteration` : '');
  fillEndpoints(plan.endpoints);
  const bases = $('#run-confirm-bases');
  bases.replaceChildren(...(plan.bases.length ? plan.bases : ['Known only during the run']).map(base => el('li', 'run-confirm-base', base)));

  const figures = loadFigures(config.load || {}, plan.shape, goal);
  setText('#run-confirm-peak', figures.peak);
  setText('#run-confirm-mode', `Profile: ${figures.mode}`);
  setText('#run-confirm-duration', figures.total);
  setText('#run-confirm-start', startText(start));
  setText('#run-confirm-sentence', plan.shape
    ? loadSentence(config.load, plan.shape, {
      goal, requests: plan.requests.perRound, raceRequest: plan.shape.mode === 'race' ? raceRequestName() : '',
    })
    : plan.problem || 'Finish the load settings to see the profile.');
  drawLoadChart($('#run-confirm-chart'), plan.shape);
  setText('#run-confirm-axis-start', figures.axisStart);
  setText('#run-confirm-axis-end', figures.axisEnd);
}

let asking = null; // { promise, finish }

export function confirmRun(config, options = {}) {
  if (asking) return asking.promise;
  const overlay = $('#run-confirm-modal');
  const checks = options.checks ?? readRunChecks(options.start ?? undefined).items;
  fillRunConfirm(config, { ...options, checks });
  const returnFocus = document.activeElement;
  let settle;
  const promise = new Promise(resolve => { settle = resolve; });

  function finish(confirmed) {
    document.removeEventListener('keydown', onKey, true);
    overlay.classList.add('hidden');
    asking = null;
    // After Run the button is gone (the run view takes over); after Cancel the person is back where they were.
    if (!confirmed) returnFocus?.focus?.();
    settle(confirmed);
  }

  function onKey(event) {
    if (event.key === 'Escape') {
      // The "?" tip closes first (its own handler), the dialog on the next Escape.
      if (!$('#help-tip')?.hidden) return;
      event.preventDefault();
      finish(false);
    } else if (event.key === 'Tab') {
      const stops = Array.from(overlay.querySelectorAll('button:not([disabled])'));
      const first = stops[0];
      const last = stops.at(-1);
      if (!overlay.contains(document.activeElement)) {
        event.preventDefault();
        $('#run-confirm-go').focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  asking = { promise, finish };
  document.addEventListener('keydown', onKey, true);
  overlay.classList.remove('hidden');
  $('#run-confirm-go').focus();
  return promise;
}

// Called once at startup.
export function initRunConfirm() {
  const overlay = $('#run-confirm-modal');
  const go = $('#run-confirm-go');
  if (!overlay || !go) return;
  go.addEventListener('click', () => asking?.finish(true));
  // Enter held down on Run Test repeats onto this button once it has focus: that is not a second decision.
  go.addEventListener('keydown', event => {
    if (event.repeat) event.preventDefault();
  });
  $('#run-confirm-cancel').addEventListener('click', () => asking?.finish(false));
  overlay.addEventListener('click', event => {
    if (event.target === overlay) asking?.finish(false);
  });
}
