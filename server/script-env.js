// Which of the server's environment variables a project's scripts may read (k6's __ENV).
//
// k6 hands a script every environment variable of its process by default, so the
// pre/post-processor scripts of a project file from someone else could read the
// secrets of the shell K6UI was started from (cloud keys, tokens) and send them
// anywhere. K6UI starts every k6 with --include-system-env-vars=false, which empties
// __ENV, and passes on only the names listed in K6UI_SCRIPT_ENV (comma-separated) as
// --env=NAME=value. The k6 process itself keeps its whole environment: HTTP_PROXY /
// HTTPS_PROXY / NO_PROXY, SSL_CERT_FILE and K6_* options still apply to it.
//
// A value passed this way is on k6's command line, which other users of the same
// machine can see (ps) while a test runs. k6 has no other way in: `--env NAME` without
// a value gives an empty string, and there is no env file option.
import { NAME_PATTERN } from "../public/js/shared/basics.js";

export const SCRIPT_ENV_SETTING = "K6UI_SCRIPT_ENV";

// K6UI_SCRIPT_ENV → { names, unset, invalid }: `names` are set and passed on; `unset`
// are listed but not set (a script reads undefined); `invalid` are not
// [A-Za-z_]\w* and are left out. Each name counts once, in the order listed.
export function readScriptEnv(env = process.env) {
  const result = { names: [], unset: [], invalid: [] };
  const seen = new Set();
  for (const entry of String(env[SCRIPT_ENV_SETTING] ?? "").split(",")) {
    const name = entry.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    if (!NAME_PATTERN.test(name)) result.invalid.push(name);
    else if (typeof env[name] !== "string") result.unset.push(name);
    else result.names.push(name);
  }
  return result;
}

// The k6 arguments that set __ENV: always --include-system-env-vars=false, then one
// --env=NAME=value per name in K6UI_SCRIPT_ENV (one argument each, so k6 reads a value
// with spaces, commas or "=" as it is).
export function scriptEnvArgs(env = process.env) {
  const { names } = readScriptEnv(env);
  return ["--include-system-env-vars=false", ...names.map((name) => `--env=${name}=${env[name]}`)];
}

// What K6UI_SCRIPT_ENV does, said at start (names only, never a value); null when it
// is not set.
export function scriptEnvNotice(env = process.env) {
  if (!String(env[SCRIPT_ENV_SETTING] ?? "").trim()) return null;
  const { names, unset, invalid } = readScriptEnv(env);
  const lines = [names.length
    ? `Project scripts can read these environment variables through __ENV (${SCRIPT_ENV_SETTING}): ${names.join(", ")}.`
    : `Project scripts can read no environment variables (${SCRIPT_ENV_SETTING} names none that are set).`];
  if (unset.length) lines.push(`${SCRIPT_ENV_SETTING} names variables that are not set, so scripts read no value for them: ${unset.join(", ")}.`);
  if (invalid.length) lines.push(`${SCRIPT_ENV_SETTING} left out names that are not letters, digits and underscores: ${invalid.join(", ")}.`);
  return lines.join("\n");
}
