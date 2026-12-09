// A test that starts at a set time (Load & goals → "When to start"). Pure, no DOM: the
// browser (form, checklist, Run) and POST /api/run share these rules, so the page and
// the server cannot disagree about what a valid start time is.
//
// A start time is a moment, in epoch milliseconds. The form reads the time the person
// typed in the browser's own time zone and sends the moment, so the server's time zone
// never matters.

// The longest wait a run takes: the run holds one of the server's places the whole time.
export const MAX_START_DELAY_MS = 7 * 24 * 60 * 60 * 1000;

const MINUTE_MS = 60 * 1000;

// '' when `startAt` can be waited for now, else the sentence that says why not.
export function startProblem(startAt, now = Date.now()) {
  if (typeof startAt !== 'number' || !Number.isFinite(startAt)) return 'Pick a start time: the date or the time is missing.';
  if (startAt < now) return 'The start time has already passed. Pick a later time.';
  if (startAt - now > MAX_START_DELAY_MS) return 'The start time is more than 7 days away. Pick a time within the next 7 days.';
  return '';
}

// A <input type="datetime-local"> value ("2026-12-10T02:30", local time) → epoch ms, NaN while it is empty or half typed.
export function startAtFromInput(value) {
  const typed = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(typed)) return NaN;
  return new Date(typed).getTime();
}

const two = number => String(number).padStart(2, '0');

// Epoch ms → the value of a <input type="datetime-local"> (local time, to the minute).
export function inputValueOf(moment) {
  const date = new Date(moment);
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

// A start time to offer when the person first asks to wait: the next full hour (local),
// at least 5 minutes away.
export function defaultStartAt(now = Date.now()) {
  const date = new Date(now);
  date.setMinutes(0, 0, 0);
  date.setHours(date.getHours() + 1);
  if (date.getTime() - now < 5 * MINUTE_MS) date.setHours(date.getHours() + 1);
  return date.getTime();
}

// A wait in words: "3h 15m", or with `seconds` "2h 14m 10s" (a countdown). Rounded up, so a
// wait that has not ended never reads 0.
export function waitText(ms, { seconds = false } = {}) {
  if (!(ms > 0)) return 'now';
  const total = seconds ? Math.ceil(ms / 1000) : Math.ceil(ms / MINUTE_MS) * 60;
  const parts = [Math.floor(total / 86400), Math.floor((total % 86400) / 3600), Math.floor((total % 3600) / 60), total % 60];
  const names = ['d', 'h', 'm', 's'];
  const first = parts.findIndex(part => part > 0);
  return parts.slice(first, seconds ? 4 : 3).map((part, index) => `${part}${names[first + index]}`).join(' ');
}

// "Wed 10 Dec, 02:30" in the viewer's locale and time zone.
export function startTimeText(startAt) {
  return new Date(startAt).toLocaleString([], {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}
