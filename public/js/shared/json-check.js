// Is a request body valid JSON? (pure, no DOM; the browser and the server share it)
//
// JSON.parse is not enough here: a body holds {{variables}}, and `{"id": {{user_id}}}`
// is valid once K6UI puts the value in, but JSON.parse refuses it as typed. Its
// messages also differ from browser to browser, and some give no position. So this is
// a small strict JSON reader (RFC 8259) of its own that also accepts a {{variable}}
// where a value goes, and says what is wrong in plain words, with the line and column.
//
// It checks the syntax only: whether the value of a variable is valid JSON in that
// place is known during the run, not here.

const PLACEHOLDER = /\{\{\$?\w+\}\}/y;
const WORD = /[A-Za-z_$][\w$]*/y;
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WHITESPACE = new Set([' ', '\t', '\n', '\r']);

class JsonProblem extends Error {
  constructor(message, offset) {
    super(message);
    this.offset = offset;
  }
}

const shown = char => (char === '\n' ? 'a line break' : char === '\t' ? 'a tab' : `"${char}"`);

function reader(source) {
  let at = 0;

  const fail = (message, offset = at) => { throw new JsonProblem(message, offset); };
  const skipSpace = () => {
    while (at < source.length) {
      if (WHITESPACE.has(source[at])) { at += 1; continue; }
      if (source.startsWith('//', at) || source.startsWith('/*', at)) {
        fail('JSON has no comments: remove the // or /* */ text.');
      }
      return;
    }
  };
  const ended = what => fail(`The body ends too early: ${what}.`);
  const match = pattern => {
    pattern.lastIndex = at;
    const found = pattern.exec(source);
    return found ? found[0] : null;
  };

  function string() {
    const start = at;
    at += 1; // the opening quote
    while (at < source.length) {
      const char = source[at];
      if (char === '"') { at += 1; return; }
      if (char === '\\') {
        const next = source[at + 1];
        if (next === undefined) break;
        if (next === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(source.slice(at + 2, at + 6))) fail('\\u must be followed by 4 hex digits.');
          at += 6;
        } else if ('"\\/bfnrt'.includes(next)) {
          at += 2;
        } else {
          fail(`"\\${next}" is not a JSON escape: write \\\\ for a backslash.`);
        }
        continue;
      }
      if (char < ' ') {
        fail(char === '\n'
          ? 'A text value cannot span lines: close it with " or write \\n for a line break.'
          : `${shown(char)} cannot be inside a text value: write \\t for a tab.`);
      }
      at += 1;
    }
    fail('This text value is never closed: a " is missing.', start);
  }

  function word() {
    const start = at;
    const found = match(WORD);
    const hint = {
      True: 'write true in lower case', False: 'write false in lower case', Null: 'write null in lower case',
      None: 'use null', undefined: 'use null', NaN: 'JSON has no NaN: use null', Infinity: 'JSON has no Infinity',
    }[found];
    if (found === 'true' || found === 'false' || found === 'null') { at += found.length; return; }
    fail(hint
      ? `${found} is not a JSON value: ${hint}.`
      : `${found} is not a JSON value: put text in double quotes ("${found}").`, start);
  }

  function number() {
    const start = at;
    const found = match(NUMBER);
    if (!found) fail('This is not a valid number.', start);
    const next = source[at + found.length];
    if (next !== undefined && /[\w.]/.test(next)) {
      fail(/^-?0\d/.test(source.slice(start)) ? 'A number cannot start with 0 (write 7, not 07).' : 'This is not a valid number.', start);
    }
    at += found.length;
  }

  function object() {
    at += 1; // {
    skipSpace();
    if (source[at] === '}') { at += 1; return; }
    let comma = -1; // where the last comma is: a trailing one is shown there
    for (;;) {
      skipSpace();
      const char = source[at];
      if (char === undefined) ended('a } is missing');
      if (char === '}') fail('Remove the comma before }: JSON has no trailing comma.', comma);
      if (char === "'") fail('Use double quotes (") around names, not single quotes.');
      if (char !== '"') {
        const name = match(WORD);
        fail(name ? `Put the name in double quotes: "${name}".` : `Expected a "name" in double quotes, found ${shown(char)}.`);
      }
      string();
      skipSpace();
      if (source[at] === undefined) ended('a : and a value are missing');
      if (source[at] === '=') fail('Use : between a name and its value, not =.');
      if (source[at] !== ':') fail(`Expected : after the name, found ${shown(source[at])}.`);
      at += 1;
      value();
      skipSpace();
      const after = source[at];
      if (after === ',') { comma = at; at += 1; continue; }
      if (after === '}') { at += 1; return; }
      if (after === undefined) ended('a } is missing');
      if (after === '"') fail('A comma is missing before this name.');
      fail(after === ']' ? 'This ] closes an object: use } instead.' : `Expected , or } after the value, found ${shown(after)}.`);
    }
  }

  function array() {
    at += 1; // [
    skipSpace();
    if (source[at] === ']') { at += 1; return; }
    let comma = -1;
    for (;;) {
      skipSpace();
      if (source[at] === ']') fail('Remove the comma before ]: JSON has no trailing comma.', comma);
      value();
      skipSpace();
      const after = source[at];
      if (after === ',') { comma = at; at += 1; continue; }
      if (after === ']') { at += 1; return; }
      if (after === undefined) ended('a ] is missing');
      fail(after === '}' ? 'This } closes a list: use ] instead.' : 'A comma is missing before this value.');
    }
  }

  function value() {
    skipSpace();
    const char = source[at];
    if (char === undefined) ended('a value is missing');
    if (char === '{') {
      const placeholder = match(PLACEHOLDER);
      if (placeholder) { at += placeholder.length; return; }
      object();
    } else if (char === '[') array();
    else if (char === '"') string();
    else if (char === "'") fail('Use double quotes (") around text, not single quotes.');
    else if (char === '-' || (char >= '0' && char <= '9')) number();
    else if (/[A-Za-z_$]/.test(char)) word();
    else if (char === ',') fail('A value is missing before this comma.');
    else fail(`Expected a value, found ${shown(char)}.`);
  }

  return {
    read() {
      value();
      skipSpace();
      if (at < source.length) fail('There is more text after the JSON value: a body holds one value (wrap several in [ ]).');
    },
  };
}

// 1-based line and column of an offset.
export function lineAndColumn(source, offset) {
  const before = source.slice(0, offset);
  const line = before.split('\n').length;
  return { line, column: offset - before.lastIndexOf('\n') };
}

// null when `source` is valid JSON ({{variables}} allowed where a value goes), else
// { message, line, column, offset }. Leading and trailing whitespace is fine.
export function jsonProblem(source) {
  const text = String(source ?? '');
  if (!text.trim()) return null;
  try {
    reader(text).read();
    return null;
  } catch (error) {
    if (!(error instanceof JsonProblem)) throw error;
    return { message: error.message, offset: error.offset, ...lineAndColumn(text, error.offset) };
  }
}

// The Content-Type of a request: the first header lists that has one wins, so pass the
// request's own headers first, then its group's, then the global ones ('' when none).
export function contentTypeOf(...lists) {
  for (const list of lists) {
    const found = (Array.isArray(list) ? list : [])
      .find(header => String(header?.key || '').trim().toLowerCase() === 'content-type');
    if (found) return String(found.value || '').trim();
  }
  return '';
}

// Should this body be read as JSON? A gRPC message always is. Otherwise a JSON
// Content-Type says so, any other Content-Type says no, and without one (or with a
// {{variable}} as its value) a body that starts with { or [ is taken for JSON.
export function isJsonBody(body, { contentType = '', grpc = false } = {}) {
  const text = String(body ?? '').trim();
  if (!text) return false;
  if (grpc) return true;
  const type = String(contentType).toLowerCase();
  if (type && !type.includes('{{')) return /[/+]json\b/.test(type);
  return text.startsWith('{') || text.startsWith('[');
}

// The JSON problem of a request's body, or null (no body, not JSON, or valid).
// `headerLists`: the group's and the global headers, after the request's own.
export function requestBodyProblem(request, ...headerLists) {
  const contentType = contentTypeOf(request?.headers, ...headerLists);
  if (!isJsonBody(request?.body, { contentType, grpc: request?.type === 'grpc' })) return null;
  return jsonProblem(request.body);
}
