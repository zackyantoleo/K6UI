// A code editor field: a textarea with line numbers beside it, and the line of a problem
// marked (its number in the margin, the line itself, and a mark under the column).
// The textarea stays a plain textarea (typing, undo, paste and screen readers work as
// before); the numbers and marks are drawn beside and over it and follow its scrolling.
// Lines do not wrap, so line N of the text is row N of the field.
import { el } from '../../dom.js';

const TAB_SIZE = 2; // as .code-field textarea { tab-size } in flow.css

// The column on screen of a 1-based character column, with tabs expanded.
function visualColumn(lineText, column) {
  let visual = 0;
  for (const char of lineText.slice(0, Math.max(column - 1, 0))) {
    visual += char === '\t' ? TAB_SIZE - (visual % TAB_SIZE) : 1;
  }
  return visual;
}

export function createCodeField(textarea) {
  textarea.wrap = 'off';
  textarea.spellcheck = false;
  textarea.setAttribute('autocapitalize', 'off');
  textarea.setAttribute('autocomplete', 'off');

  const field = el('div', 'code-field');
  const gutter = el('div', 'code-gutter');
  gutter.setAttribute('aria-hidden', 'true');
  const numbers = el('div', 'code-gutter-lines');
  const gutterMark = el('div', 'code-gutter-mark');
  gutterMark.hidden = true;
  numbers.append(gutterMark);
  const numberText = document.createTextNode('1');
  numbers.append(numberText);
  gutter.append(numbers);

  const main = el('div', 'code-main');
  const overlay = el('div', 'code-overlay');
  overlay.setAttribute('aria-hidden', 'true');
  const lineMark = el('div', 'code-line-mark');
  const columnMark = el('div', 'code-column-mark');
  lineMark.hidden = true;
  columnMark.hidden = true;
  overlay.append(lineMark, columnMark);
  main.append(textarea, overlay);
  field.append(gutter, main);

  let lineCount = 0;
  let marked = null; // { line, column } shown

  const metrics = () => {
    const style = getComputedStyle(textarea);
    return {
      lineHeight: parseFloat(style.lineHeight) || 20,
      top: parseFloat(style.paddingTop) || 0,
      left: parseFloat(style.paddingLeft) || 0,
    };
  };

  function syncScroll() {
    const y = -textarea.scrollTop;
    numbers.style.transform = `translateY(${y}px)`;
    overlay.style.transform = `translate(${-textarea.scrollLeft}px, ${y}px)`;
  }

  function place() {
    if (!marked) {
      gutterMark.hidden = lineMark.hidden = columnMark.hidden = true;
      return;
    }
    const { lineHeight, top, left } = metrics();
    const lines = textarea.value.split('\n');
    const line = Math.min(Math.max(marked.line, 1), lines.length);
    // The margin's numbers start below its padding; the overlay starts at the textarea's edge.
    gutterMark.style.top = `${(line - 1) * lineHeight}px`;
    lineMark.style.top = `${top + (line - 1) * lineHeight}px`;
    for (const mark of [gutterMark, lineMark]) {
      mark.style.height = `${lineHeight}px`;
      mark.hidden = false;
    }
    if (marked.column) {
      columnMark.style.top = `${top + line * lineHeight - 3}px`;
      columnMark.style.left = `calc(${left}px + ${visualColumn(lines[line - 1] || '', marked.column)}ch)`;
      columnMark.hidden = false;
    } else {
      columnMark.hidden = true;
    }
  }

  // Number the lines again (after typing, or text set without typing).
  function refresh() {
    let count = 1;
    const text = textarea.value;
    for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) count += 1;
    if (count !== lineCount) {
      lineCount = count;
      numberText.data = Array.from({ length: count }, (_, index) => index + 1).join('\n');
      field.style.setProperty('--gutter-digits', String(String(count).length));
    }
    place();
    syncScroll();
  }

  textarea.addEventListener('input', refresh);
  textarea.addEventListener('scroll', syncScroll);
  // Text set by code (a saved request filled in, a cURL import, a duplicate) fires no
  // input event: this field's own `value` setter numbers the lines then.
  const native = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  Object.defineProperty(textarea, 'value', {
    configurable: true,
    get() { return native.get.call(this); },
    set(text) { native.set.call(this, text); refresh(); },
  });
  refresh();

  return {
    element: field,
    refresh,
    // problem: { line, column? } to mark, or null to clear.
    mark(problem) {
      marked = problem?.line ? { line: problem.line, column: problem.column || 0 } : null;
      refresh();
    },
  };
}
