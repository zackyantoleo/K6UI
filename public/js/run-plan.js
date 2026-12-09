// What a run will do, in numbers (pure, no DOM), for the confirmation that opens when Run
// Test is pressed: the base URLs, the endpoints, the load profile and how many requests
// will be sent. It reads the config object that is about to be sent, with the generator's
// rules for which requests run (turned off, turned-off group, no URL) and for pauses
// (`sleepAfter` counts when it is above 0). Nothing here changes a project or a script.
import { flowFromConfig, skipReason } from './variables.js';
import { resolveGlobals } from './run-summary.js';
import { loadShape } from './components/load-chart.js';
import { normalizeRace } from './shared/race.js';
import { text } from './shared/basics.js';

const grouped = value => Math.round(value).toLocaleString('en-US');
const plural = (count, noun) => `${grouped(count)} ${noun}${count === 1 ? '' : 's'}`;
const ORIGIN_TEXT = /^(?:[a-z][a-z0-9+.-]*:\/\/)?[^/?#]*/i;

// "https://api.example.com/users?page=2" → { base: "https://api.example.com", path: "/users" }.
// Plain text, not new URL(): a {{variable}} in the path stays readable.
function splitUrl(url) {
  const base = ORIGIN_TEXT.exec(url)[0];
  return { base, path: url.slice(base.length).split(/[?#]/)[0] || '/' };
}

// The area under a load shape in user-seconds (VUs × time), the trapezoids between its points.
function userSeconds(points) {
  let area = 0;
  for (let i = 1; i < points.length; i += 1) {
    area += ((points[i - 1][1] + points[i][1]) / 2) * (points[i][0] - points[i - 1][0]);
  }
  return area;
}

// The requests that run, as { method, base, path, key, pause, conditional }, numbered like
// the generator. `pause` = seconds slept after the request; `conditional` = it sits in a
// group with a "Run only if" condition, so it may be skipped.
function runningRequests(config, flow) {
  const groups = new Map(flow.groups.map(group => [group.id, group]));
  const withCondition = new Set((config.scenario?.groups || []).filter(group => group?.runIf).map(group => group.id));
  const typed = Array.isArray(config.scenario?.requests) ? config.scenario.requests : [];
  const running = [];
  flow.requests.forEach((request, index) => {
    if (skipReason(request, groups)) return;
    const pause = Number(typed[index]?.sleepAfter);
    const url = resolveGlobals(request.url, flow.variables).trim();
    const { base, path } = splitUrl(url);
    const grpc = request.type === 'grpc';
    const method = grpc ? 'gRPC' : text(request.method || 'GET').toUpperCase();
    const target = grpc ? `/${text(request.grpcMethod).trim()}` : path;
    running.push({
      method, base, path: target, key: `${method} ${base}${target}`,
      pause: pause > 0 ? pause : 0, conditional: withCondition.has(request.groupId),
    });
  });
  return running;
}

// How many requests the run sends. { kind, total, perRound, note }:
//   exact   — a number of iterations is fixed (iterations, race burst), every request always runs
//   up-to   — a fixed number of iterations, but a conditional group may skip requests
//   at-most — a timed run whose users pause between iterations: the pauses cap the iterations
//   open    — a timed run with no pause: users go as fast as the server answers, so no total
//   none    — nothing to count (no request runs, or the load settings are not usable yet)
function countRequests(config, shape, running) {
  const perRound = running.length;
  if (!perRound || !shape || shape.problem) return { kind: 'none', total: null, perRound, iterations: null, extra: 0 };
  const maybe = running.some(request => request.conditional);
  if (shape.mode === 'iterations' || shape.mode === 'race') {
    const iterations = shape.mode === 'race'
      ? shape.peak
      : shape.peak * Math.max(1, Math.floor(Number(config.load?.iterations)) || 1);
    // Race burst: the warm-up is one more GET per user.
    const extra = shape.mode === 'race' && normalizeRace(config.load?.race).warmup ? shape.peak : 0;
    return { kind: maybe ? 'up-to' : 'exact', total: iterations * perRound + extra, perRound, iterations, extra };
  }
  // A pause that may be skipped cannot be counted on to slow an iteration down.
  const pause = running.filter(request => !request.conditional).reduce((sum, request) => sum + request.pause, 0);
  if (!(pause > 0)) return { kind: 'open', total: null, perRound, iterations: null, extra: 0, pause };
  const iterations = Math.ceil(userSeconds(shape.points) / pause);
  return { kind: 'at-most', total: iterations * perRound, perRound, iterations, extra: 0, pause };
}

// config → {
//   bases:     ["https://api.example.com"]   where the requests go, as typed, each once
//   endpoints: [{ method, label, key }]       each method + path once (a query string is not part of it)
//   requests:  { kind, total, perRound, iterations, extra, pause? }   see countRequests()
//   shape:     loadShape() of the load profile (null while it is not usable) }
export function runPlan(config = {}) {
  const flow = flowFromConfig(config);
  const running = runningRequests(config, flow);
  const bases = [...new Set(running.map(request => request.base).filter(Boolean))];
  const endpoints = [];
  const seen = new Set();
  for (const request of running) {
    if (seen.has(request.key)) continue;
    seen.add(request.key);
    // One base URL: the path is enough; with several the full address tells them apart.
    endpoints.push({ method: request.method, label: bases.length > 1 ? `${request.base}${request.path}` : request.path, key: request.key });
  }
  const shaped = loadShape(config.load || {}, flow.variables);
  const shape = shaped?.problem ? null : shaped;
  return { bases, endpoints, requests: countRequests(config, shaped, running), shape, problem: shaped?.problem || '' };
}

// The total as a headline and one sentence that says where the number comes from.
export function requestTotalText({ kind, total, perRound, iterations, extra = 0, pause = 0 }) {
  if (kind === 'none') return { headline: '—', note: perRound ? 'Finish the load settings to see the total.' : 'No request will run.' };
  if (kind === 'open') {
    return {
      headline: 'Not fixed',
      note: `Users start the next iteration as soon as the server answers, so the total depends on how fast it is. Every iteration sends ${plural(perRound, 'request')}.`,
    };
  }
  if (kind === 'at-most') {
    return {
      headline: `Up to about ${grouped(total)}`,
      note: `Users pause ${pause} s in each iteration, which caps the test at about ${plural(iterations, 'iteration')} of ${plural(perRound, 'request')}. The time each request takes makes it lower.`,
    };
  }
  const sum = `${plural(iterations, 'iteration')} × ${plural(perRound, 'request')}`
    + (extra ? ` + ${plural(extra, 'warm-up request')}` : '');
  return {
    headline: kind === 'up-to' ? `Up to ${grouped(total)}` : grouped(total),
    note: kind === 'up-to' ? `${sum}. A group with a "Run only if" condition may skip some.` : `${sum}.`,
  };
}
