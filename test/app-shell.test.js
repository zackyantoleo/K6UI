// App shell layout (public/css/shell.css): on a desktop the page itself never scrolls;
// the workspace does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('.app holds its absolute descendants, so .sr-only texts in a long flow cannot make the page scroll', () => {
  const shell = read('public/css/shell.css');
  const rule = shell.match(/^\.app \{([^}]*)\}/m)?.[1] || '';
  assert.match(rule, /position: relative/, '.app is the containing block');
  assert.match(rule, /height: 100vh/);
  assert.match(rule, /overflow: hidden/, 'and clips what is past its edge');
  const srOnly = read('public/css/base.css');
  assert.match(srOnly, /\.sr-only \{[^}]*position: absolute/, 'the texts it holds are absolute');
});
