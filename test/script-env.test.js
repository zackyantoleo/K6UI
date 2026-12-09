// What a project's scripts may read of the server's environment (server/script-env.js):
// nothing, unless K6UI_SCRIPT_ENV names a variable. Names are said at start; a value
// never is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCRIPT_ENV_SETTING, readScriptEnv, scriptEnvArgs, scriptEnvNotice } from '../server/script-env.js';
import { sharedNetworkWarning } from '../server/index.js';

test('without K6UI_SCRIPT_ENV a script reads no environment variable', () => {
  const env = { PATH: '/usr/bin', AWS_SECRET_ACCESS_KEY: 'abc' };
  assert.equal(SCRIPT_ENV_SETTING, 'K6UI_SCRIPT_ENV');
  assert.deepEqual(readScriptEnv(env), { names: [], unset: [], invalid: [] });
  assert.deepEqual(scriptEnvArgs(env), ['--include-system-env-vars=false']);
  assert.equal(scriptEnvNotice(env), null, 'nothing to say at start');
  assert.equal(scriptEnvNotice({ K6UI_SCRIPT_ENV: '  ' }), null);
});

test('K6UI_SCRIPT_ENV: each name that is set becomes one --env argument, its value as it is', () => {
  const env = {
    K6UI_SCRIPT_ENV: ' API_TOKEN, BASE_URL ,API_TOKEN,,EMPTY',
    API_TOKEN: 'a,b=c "q" ü\nline 2',
    BASE_URL: 'https://api.example.com',
    EMPTY: '',
    OTHER_SECRET: 'not listed',
  };
  assert.deepEqual(readScriptEnv(env), { names: ['API_TOKEN', 'BASE_URL', 'EMPTY'], unset: [], invalid: [] });
  assert.deepEqual(scriptEnvArgs(env), [
    '--include-system-env-vars=false',
    '--env=API_TOKEN=a,b=c "q" ü\nline 2',
    '--env=BASE_URL=https://api.example.com',
    '--env=EMPTY=',
  ]);
});

test('names that are not set or not identifiers are left out and said at start, values never', () => {
  const env = { K6UI_SCRIPT_ENV: 'API_TOKEN,MISSING,bad-name,1ST,ProgramFiles(x86)', API_TOKEN: 'secret-value' };
  assert.deepEqual(readScriptEnv(env), {
    names: ['API_TOKEN'],
    unset: ['MISSING'],
    invalid: ['bad-name', '1ST', 'ProgramFiles(x86)'],
  });
  assert.deepEqual(scriptEnvArgs(env), ['--include-system-env-vars=false', '--env=API_TOKEN=secret-value']);

  const notice = scriptEnvNotice(env);
  assert.match(notice, /can read these environment variables through __ENV \(K6UI_SCRIPT_ENV\): API_TOKEN\./);
  assert.match(notice, /not set, so scripts read no value for them: MISSING\./);
  assert.match(notice, /not letters, digits and underscores: bad-name, 1ST, ProgramFiles\(x86\)\./);
  assert.doesNotMatch(notice, /secret-value/);
  assert.match(scriptEnvNotice({ K6UI_SCRIPT_ENV: 'MISSING' }), /can read no environment variables/);
});

test('a shared K6UI names the environment variables anyone\'s scripts can read, never their values', () => {
  assert.doesNotMatch(sharedNetworkWarning('0.0.0.0', {}), /__ENV/, 'none named, nothing to warn about');
  const warning = sharedNetworkWarning('0.0.0.0', { K6UI_SCRIPT_ENV: 'API_TOKEN,MISSING', API_TOKEN: 'secret-value' });
  assert.match(warning, /environment variables K6UI_SCRIPT_ENV names \(__ENV\): API_TOKEN\./);
  assert.doesNotMatch(warning, /secret-value/);
});
