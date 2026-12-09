// Load & goals → "When to start": wait for a set time before the first request.
// The form is read when Run is pressed and sent as `startAt` (epoch ms) in the body of
// POST /api/run only. It is a choice about this run, not part of the test, so it is never
// in the project, the browser draft or the generated script. Presentation + one reader;
// the rules are in shared/schedule.js. Text goes in with textContent.
import { $ } from '../dom.js';
import {
  defaultStartAt, inputValueOf, startAtFromInput, startProblem, startTimeText, waitText,
} from '../shared/schedule.js';

// The form as typed: { on, startAt }; startAt is NaN while the field is empty or half typed.
export function readStartTime() {
  const on = Boolean($('#start-later')?.checked);
  return { on, startAt: on ? startAtFromInput($('#start-at')?.value) : NaN };
}

// One sentence for the note under the field.
export function startNote(startAt, now = Date.now()) {
  return startProblem(startAt, now)
    || `The first request goes out on ${startTimeText(startAt)}, in ${waitText(startAt - now)}.`;
}

export function renderStartTime() {
  const { on, startAt } = readStartTime();
  $('#start-at-field')?.classList.toggle('hidden', !on);
  const note = $('#start-at-note');
  if (note) note.textContent = on ? startNote(startAt) : '';
}

function timeZoneName() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

// Called once at startup.
export function initStartTime() {
  const toggle = $('#start-later');
  const input = $('#start-at');
  if (!toggle || !input) return;
  const zone = timeZoneName();
  $('#start-at-zone').textContent = zone ? `in your browser's time zone (${zone})` : "in your browser's time zone";

  toggle.addEventListener('change', () => {
    if (toggle.checked) {
      // A time that cannot be chosen yet (the past) is not offered either.
      input.min = inputValueOf(Date.now());
      if (!input.value || startProblem(startAtFromInput(input.value))) input.value = inputValueOf(defaultStartAt());
    }
    renderStartTime();
    if (toggle.checked) input.focus();
  });
  input.addEventListener('input', renderStartTime);
  // The minutes pass while the page is open: say how long is left when the person comes back.
  window.addEventListener('k6ui:view-shown', renderStartTime);
  renderStartTime();
}
