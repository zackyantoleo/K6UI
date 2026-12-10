// The line under a body or script editor that says whether what is typed is valid
// (JSON for a body, JavaScript for a script): "Valid JSON", or the problem with its line
// and column and a button that puts the cursor there. Text only (textContent).
import { el } from '../../dom.js';

// The offset of a 1-based line and column in `text`.
function offsetOf(text, line, column) {
  const lines = text.split('\n');
  let offset = 0;
  for (let index = 0; index < Math.min(line - 1, lines.length); index += 1) offset += lines[index].length + 1;
  return Math.min(offset + Math.max(column - 1, 0), text.length);
}

// `codeField` (code-field.js, optional): the problem's line is marked in it too.
export function createSyntaxStatus(field, codeField = null) {
  const status = el('div', 'syntax-status');
  status.setAttribute('role', 'status');
  status.hidden = true;
  const sentence = el('span', 'syntax-status-text');
  const go = el('button', 'btn ghost sm syntax-status-go', 'Go to it');
  go.type = 'button';
  go.hidden = true;
  status.append(sentence, go);

  let target = null; // { line, column } of the problem shown
  go.addEventListener('click', () => {
    if (!target) return;
    const offset = offsetOf(field.value, target.line, target.column);
    field.focus();
    field.setSelectionRange(offset, Math.min(offset + 1, field.value.length));
  });

  // problem: null (valid) or { message, line?, column? }; `okText` '' hides the line when valid.
  function show(problem, okText = '') {
    target = problem?.line ? { line: problem.line, column: problem.column || 1 } : null;
    field.toggleAttribute('aria-invalid', !!problem);
    codeField?.mark(problem);
    if (!problem && !okText) {
      status.hidden = true;
      return;
    }
    status.hidden = false;
    status.classList.toggle('bad', !!problem);
    status.classList.toggle('ok', !problem);
    sentence.textContent = problem
      ? `✕ ${problem.line ? `Line ${problem.line}, column ${problem.column}: ` : ''}${problem.message}`
      : `✓ ${okText}`;
    go.hidden = !target;
  }

  return { element: status, show, hide: () => show(null) };
}
