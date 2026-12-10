// "Success statuses" section of a request: expected statuses (see
// public/js/shared/expected-statuses.js) and the automatic status check. One DOM for
// Simple and Advanced; values are DOM properties, never markup. No paragraph of help:
// the part's "?" (glossary: expectedStatuses) explains the list.
// A status that a Response labels rule names is added from that part ("Count 400 as
// success"), not from here.
import { DEFAULT_EXPECTED_STATUSES } from '../../shared/expected-statuses.js';

export function createStatusesPanel() {
  const panel = document.createElement('div');

  const expectedRow = document.createElement('div');
  expectedRow.className = 'options-row expected-statuses-row';
  // The part title "Success statuses" names the field; no second label.
  const expected = document.createElement('input');
  expected.className = 'expected-statuses';
  expected.setAttribute('aria-label', 'Success statuses');
  expected.placeholder = `${DEFAULT_EXPECTED_STATUSES}, e.g. 200,400`;
  expected.autocomplete = 'off';
  expected.spellcheck = false;
  expectedRow.append(expected);

  const statusLabel = document.createElement('label');
  statusLabel.className = 'opt-label';
  const checkStatus = document.createElement('input');
  checkStatus.type = 'checkbox';
  checkStatus.className = 'check-status';
  checkStatus.checked = true;
  statusLabel.append(checkStatus, ' Fail the check on any other status');

  panel.append(expectedRow, statusLabel);
  return panel;
}
