import { checkScripts } from '../../script-check.js';
import { createCodeField } from './code-field.js';
import { createSyntaxStatus } from './syntax-status.js';

export function createScriptsPanel(onCountChange = () => {}) {
  const panel = document.createElement('div');
  const hint = document.createElement('p');
  hint.className = 'ext-hint';
  hint.textContent = 'Custom JavaScript can run before or after this request. Values assigned to vars.name can be reused as {{name}}.';
  const preLabel = document.createElement('label');
  preLabel.className = 'script-label';
  preLabel.textContent = 'Pre-processor — runs before the request';
  const pre = document.createElement('textarea');
  pre.className = 'pre-script';
  pre.setAttribute('aria-label', 'Pre-request processor script');
  pre.placeholder = "vars.timestamp = Date.now();\nvars.trace_id = 'trace-' + __VU + '-' + __ITER;";
  const postLabel = document.createElement('label');
  postLabel.className = 'script-label';
  postLabel.textContent = 'Post-processor — runs after the response (as “res”)';
  const post = document.createElement('textarea');
  post.className = 'post-script';
  post.setAttribute('aria-label', 'Post-request processor script');
  post.placeholder = '// “res” is this request response\nconst data = JSON.parse(res.body);\nvars.first_id = data.items[0].id;';
  const preCode = createCodeField(pre);
  const postCode = createCodeField(post);
  const preStatus = createSyntaxStatus(pre, preCode);
  const postStatus = createSyntaxStatus(post, postCode);

  // The syntax only (as k6 compiles it), never what the code does when it runs.
  let timer = 0;
  let asking = null;
  async function check() {
    clearTimeout(timer);
    timer = 0;
    asking?.abort();
    const controller = new AbortController();
    asking = controller;
    const results = await checkScripts([{ code: pre.value }, { code: post.value, post: true }], { signal: controller.signal });
    if (asking !== controller) return; // a newer check is on its way
    asking = null;
    if (!results) return; // the server could not be asked: keep what is shown
    preStatus.show(results[0], pre.value.trim() ? 'Valid JavaScript (syntax only)' : '');
    postStatus.show(results[1], post.value.trim() ? 'Valid JavaScript (syntax only)' : '');
  }
  for (const input of [pre, post]) {
    input.addEventListener('input', () => {
      onCountChange();
      clearTimeout(timer);
      timer = setTimeout(check, 600);
    });
    input.addEventListener('blur', () => { if (timer) check(); });
    input.addEventListener('k6ui:recheck', check);
  }
  panel.append(hint, preLabel, preCode.element, preStatus.element, postLabel, postCode.element, postStatus.element);
  return panel;
}

// Check the scripts again after their text was set without typing.
export function recheckScripts(scope) {
  scope?.querySelector('textarea.pre-script')?.dispatchEvent(new Event('k6ui:recheck'));
}
