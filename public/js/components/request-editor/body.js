import { isJsonBody, jsonProblem } from '../../shared/json-check.js';
import { createCodeField } from './code-field.js';
import { createSyntaxStatus } from './syntax-status.js';

// readContext() → { contentType, grpc }: what decides whether the body is JSON
// (see shared/json-check.js isJsonBody).
export function createBodyPanel(readContext = () => ({})) {
  const panel = document.createElement('div');
  const textarea = document.createElement('textarea');
  textarea.className = 'body';
  textarea.setAttribute('aria-label', 'Request body');
  textarea.placeholder = '{"key":"value"}\n\nFor POST/PUT/PATCH/DELETE. Use {{variable_name}} to insert values.';
  const code = createCodeField(textarea);
  const status = createSyntaxStatus(textarea, code);

  let timer = 0;
  const check = () => {
    clearTimeout(timer);
    const body = textarea.value;
    if (!isJsonBody(body, readContext())) status.hide();
    else status.show(jsonProblem(body), 'Valid JSON');
  };
  textarea.addEventListener('k6ui:recheck', check);
  textarea.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(check, 300);
  });
  textarea.addEventListener('blur', check);

  panel.append(code.element, status.element);
  return panel;
}

// Check a filled body again: its text was set without typing, or the headers changed.
export function recheckBody(scope) {
  scope?.querySelector('textarea.body')?.dispatchEvent(new Event('k6ui:recheck'));
}
