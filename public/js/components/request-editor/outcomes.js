// "Response labels" part of a request's Checks tab (see public/js/shared/outcomes.js):
// rules that give every response one label, top to bottom, first match wins; a
// response no rule matches gets the fallback label. Closed to one line until it is
// used, and no paragraph of help (the "?" holds it), so the Checks tab stays short. When a rule names a status that still counts as
// a failed request, a note offers to add it to the Success statuses above. One DOM
// for Simple and Advanced; values are DOM properties, never markup.
import {
  DEFAULT_OUTCOME_FALLBACK, OUTCOME_OPERATORS, OUTCOME_SOURCES, isBlankOutcomeRule, normalizeOutcomeRule,
} from '../../shared/outcomes.js';
import { missingSuccessStatuses } from '../../shared/expected-statuses.js';

// A rule reads as one sentence: "quota_reached  if status 4xx and JSON path message equals
// Quota reached". The source names fit that sentence (the saved values do not change).
const SOURCE_WORDS = { none: 'nothing else', json: 'JSON path', header: 'header', body: 'body text' };
const RULE_SOURCES = OUTCOME_SOURCES.map(item => ({ ...item, label: SOURCE_WORDS[item.value] || item.label }));
const SELECTOR_HINTS = { json: 'e.g. message', header: 'e.g. X-Error-Code' };
const VALUE_HINTS = { equals: 'e.g. Registered successfully', contains: 'e.g. registered', matches: 'e.g. /registered/i' };

// Presets: each adds its rules below the ones already there.
const OUTCOME_TEMPLATES = [
  {
    label: 'By status class',
    description: '2xx success, 4xx rejected, 5xx server error',
    rules: [
      { label: 'success', status: '2xx', source: 'none' },
      { label: 'rejected', status: '4xx', source: 'none' },
      { label: 'server_error', status: '5xx', source: 'none' },
    ],
  },
  {
    label: 'Message in the body',
    description: 'One label per message a 4xx response carries',
    rules: [
      { label: 'success', status: '2xx', source: 'none' },
      { label: 'quota_reached', status: '4xx', source: 'json', selector: 'message', operator: 'equals', value: '' },
      { label: 'lock_rejected', status: '4xx', source: 'json', selector: 'message', operator: 'equals', value: '' },
    ],
  },
];

function input(className, placeholder, label, value = '') {
  const field = document.createElement('input');
  field.className = className;
  field.placeholder = placeholder;
  field.setAttribute('aria-label', label);
  field.value = value;
  return field;
}

function word(text) {
  const span = document.createElement('span');
  span.className = 'outcome-word';
  span.textContent = text;
  return span;
}

function select(className, label, options, value) {
  const field = document.createElement('select');
  field.className = className;
  field.setAttribute('aria-label', label);
  for (const item of options) {
    const option = document.createElement('option');
    option.value = item.value;
    option.textContent = item.label;
    field.appendChild(option);
  }
  field.value = value;
  return field;
}

export function outcomeRuleRow(rawRule = {}, onChange = () => {}) {
  const rule = normalizeOutcomeRule(rawRule) || normalizeOutcomeRule({});
  const row = document.createElement('div');
  row.className = 'outcome-rule-row';
  const label = input('outcome-label', 'label', 'Label', rule.label);
  const status = input('outcome-status', 'any', 'If status (codes like 200 or classes like 4xx; empty = any)', rule.status);
  const source = select('outcome-source', 'And also look at', RULE_SOURCES, rule.source);
  const selector = input('outcome-selector', '', 'JSON path or header name', rule.selector);
  const operator = select('outcome-operator', 'Comparison', OUTCOME_OPERATORS, rule.operator);
  const value = input('outcome-value', '', 'Compared value', rule.value);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'row-remove';
  remove.title = 'Remove';
  remove.setAttribute('aria-label', 'Remove outcome rule');
  remove.textContent = '×';

  function sync() {
    const looks = source.value !== 'none';
    selector.classList.toggle('hidden', !looks || source.value === 'body');
    selector.placeholder = SELECTOR_HINTS[source.value] || '';
    operator.classList.toggle('hidden', !looks);
    // "exists" reads a JSON path or a header; the body is always there.
    operator.querySelector('option[value="exists"]').disabled = source.value === 'body';
    if (source.value === 'body' && operator.value === 'exists') operator.value = 'contains';
    value.classList.toggle('hidden', !looks || operator.value === 'exists');
    value.placeholder = VALUE_HINTS[operator.value] || '';
  }
  source.addEventListener('change', sync);
  operator.addEventListener('change', sync);
  remove.addEventListener('click', () => {
    row.remove();
    onChange();
  });
  sync();
  // Label on the left, its condition as one sentence on the right (it wraps there, never under the label).
  const when = document.createElement('div');
  when.className = 'outcome-rule-when';
  when.append(word('if status'), status, word('and'), source, selector, operator, value);
  row.append(label, when, remove);
  return row;
}

export function readOutcomeRuleRow(row) {
  return normalizeOutcomeRule({
    label: row.querySelector('.outcome-label').value,
    status: row.querySelector('.outcome-status').value,
    source: row.querySelector('.outcome-source').value,
    selector: row.querySelector('.outcome-selector').value,
    operator: row.querySelector('.outcome-operator').value,
    value: row.querySelector('.outcome-value').value,
  });
}

// → { rules, fallback } of a panel, or undefined when it has no rule rows that count
// (so a request without rules saves no `outcomes` key).
export function readOutcomesPanel(panel) {
  if (!panel) return undefined;
  const rules = [...panel.querySelectorAll('.outcome-rule-row')].map(readOutcomeRuleRow).filter(rule => !isBlankOutcomeRule(rule));
  if (!rules.length) return undefined;
  return { rules, fallback: panel.querySelector('.outcome-fallback').value.trim() || DEFAULT_OUTCOME_FALLBACK };
}

// Open the rules (the one-line start is hidden): when there are rules, or on "+ Label responses".
export function showOutcomeRules(panel) {
  const outcomes = panel?.querySelector('.outcomes-panel') || panel;
  if (!outcomes?.querySelector('.outcomes-body')) return;
  outcomes.querySelector('.outcomes-start').hidden = true;
  outcomes.querySelector('.outcomes-body').hidden = false;
}

// Fill a panel from a saved request's `outcomes` (rules + fallback).
export function fillOutcomesPanel(panel, outcomes, onChange = () => {}) {
  const list = panel.querySelector('.outcome-rules-list');
  for (const rule of outcomes?.rules || []) list.appendChild(outcomeRuleRow(rule, onChange));
  const fallback = typeof outcomes?.fallback === 'string' ? outcomes.fallback.trim() : '';
  panel.querySelector('.outcome-fallback').value = fallback || DEFAULT_OUTCOME_FALLBACK;
  if (list.children.length) showOutcomeRules(panel);
}

const listText = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

// The note under the rules: statuses the rules name that still count as a failed
// request, given the request's expected statuses as typed. Hidden when there are none.
export function refreshOutcomeStatusNote(panel, expectedStatuses) {
  const note = panel?.querySelector('.outcome-status-note');
  if (!note) return;
  const missing = missingSuccessStatuses(readOutcomesPanel(panel.querySelector('.outcomes-panel') || panel), expectedStatuses);
  note.hidden = !missing.length;
  note.statuses = missing;
  if (!missing.length) return;
  const statuses = listText(missing);
  note.querySelector('.outcome-status-text').textContent = `${statuses} still ${missing.length > 1 ? 'count' : 'counts'} as failed.`;
  note.querySelector('.outcome-count-success').textContent = `Count ${statuses} as success`;
}

// onCountAsSuccess(statuses): add these statuses (["400"]) to the request's Success statuses.
export function createOutcomesPanel(onCountChange = () => {}, onCountAsSuccess = () => {}) {
  const panel = document.createElement('div');
  panel.className = 'outcomes-panel';

  const start = document.createElement('div');
  start.className = 'outcomes-start';
  const startHint = document.createElement('p');
  startHint.className = 'ext-hint';
  startHint.textContent = 'Count each kind of answer, such as success or quota_reached.';
  const startButton = document.createElement('button');
  startButton.type = 'button';
  startButton.className = 'add-row-btn outcomes-open';
  startButton.textContent = '+ Label responses';
  start.append(startHint, startButton);

  const body = document.createElement('div');
  body.className = 'outcomes-body';
  body.hidden = true;
  const templates = document.createElement('div');
  templates.className = 'check-template-list';
  templates.setAttribute('aria-label', 'Label templates');
  const list = document.createElement('div');
  list.className = 'outcome-rules-list';
  for (const template of OUTCOME_TEMPLATES) {
    const templateButton = document.createElement('button');
    templateButton.type = 'button';
    templateButton.className = 'check-template-btn outcome-template-btn';
    const name = document.createElement('strong');
    name.textContent = template.label;
    const description = document.createElement('span');
    description.textContent = template.description;
    templateButton.append(name, description);
    templateButton.addEventListener('click', () => {
      for (const rule of template.rules) list.appendChild(outcomeRuleRow(rule, onCountChange));
      onCountChange();
    });
    templates.appendChild(templateButton);
  }
  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.className = 'add-row-btn add-outcome-rule';
  addButton.textContent = '+ Add rule';
  addButton.addEventListener('click', () => {
    const row = outcomeRuleRow({}, onCountChange);
    list.appendChild(row);
    row.querySelector('.outcome-label').focus();
    onCountChange();
  });
  list.addEventListener('input', event => {
    if (event.target.classList.contains('outcome-label')) onCountChange();
  });

  // The fallback looks like one more rule, the last one: it says "first match wins" without a paragraph.
  const fallbackRow = document.createElement('div');
  // Not an .outcome-rule-row: everything that reads the rules finds those.
  fallbackRow.className = 'outcome-fallback-row';
  const fallback = input('outcome-fallback', DEFAULT_OUTCOME_FALLBACK, 'Label for any other response', DEFAULT_OUTCOME_FALLBACK);
  const otherwise = document.createElement('div');
  otherwise.className = 'outcome-rule-when';
  otherwise.appendChild(word('if no rule above matches'));
  fallbackRow.append(fallback, otherwise);

  // Templates while there is no rule yet; the fallback once there is one.
  const syncRules = () => {
    const empty = !list.children.length;
    templates.hidden = !empty;
    fallbackRow.hidden = empty;
  };
  new MutationObserver(syncRules).observe(list, { childList: true });
  syncRules();

  const note = document.createElement('div');
  note.className = 'outcome-status-note';
  note.setAttribute('role', 'status');
  note.hidden = true;
  const noteText = document.createElement('p');
  noteText.className = 'ext-hint outcome-status-text';
  const countAsSuccess = document.createElement('button');
  countAsSuccess.type = 'button';
  countAsSuccess.className = 'btn ghost sm outcome-count-success';
  countAsSuccess.addEventListener('click', () => {
    if (note.statuses?.length) onCountAsSuccess(note.statuses);
  });
  note.append(noteText, countAsSuccess);

  startButton.addEventListener('click', () => {
    showOutcomeRules(panel);
    templates.querySelector('button')?.focus();
  });

  body.append(templates, list, fallbackRow, addButton, note);
  panel.append(start, body);
  return panel;
}
