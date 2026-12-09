// Command line of K6UI (`k6ui`, started by bin/k6ui.js): options, help, and start-up errors
// said in plain words. The server itself is createServer() in index.js, unchanged.
import { parseArgs } from "node:util";

import { createServer } from "./index.js";
import { K6UI_VERSION } from "./update-check.js";

const MAX_PORT = 65535;

export const HELP = `K6UI ${K6UI_VERSION}: build and run k6 load tests from a web page.

Usage: k6ui [options]

Options:
  -p, --port <number>   Port to listen on (default: the PORT variable, else 3000)
      --host <address>  Address to listen on (default: the HOST variable, else 127.0.0.1;
                        a network address shares K6UI on purpose, see the README)
  -v, --version         Print the version
  -h, --help            Print this help

Needs the k6 binary on your PATH to run tests (not to build scripts).
`;

// ["--port", "8080"] → { port: 8080 }; throws an Error whose message is for the user.
export function parseCliArgs(args) {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      allowPositionals: false,
      options: {
        port: { type: "string", short: "p" },
        host: { type: "string" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
    }));
  } catch (error) {
    throw new Error(error.message.split("\n")[0]);
  }
  const options = { help: !!values.help, version: !!values.version, port: undefined, host: undefined };
  if (values.port !== undefined) {
    const port = /^\d+$/.test(values.port) ? Number(values.port) : NaN;
    if (!(port <= MAX_PORT)) throw new Error(`--port must be a whole number from 0 to ${MAX_PORT}, got "${values.port}"`);
    options.port = port;
  }
  if (values.host !== undefined) {
    if (values.host.trim() === "") throw new Error("--host needs an address, for example 127.0.0.1");
    options.host = values.host.trim();
  }
  return options;
}

// What a failed listen() means for the person who typed the command.
export function startErrorText(error, port) {
  const shown = error.port ?? port;
  if (error.code === "EADDRINUSE") return `Port ${shown} is already in use. Pick another one, for example: k6ui --port ${Number(shown) + 1}`;
  if (error.code === "EACCES") return `Not allowed to listen on port ${shown} (ports below 1024 need extra rights). Pick another one, for example: k6ui --port 3000`;
  return `K6UI could not start: ${error.message}`;
}

// `io` is for tests: where text goes and how the process ends.
export function main(args, { log = console.log, error = console.error, exit = process.exit } = {}) {
  let options;
  try {
    options = parseCliArgs(args);
  } catch (problem) {
    error(`k6ui: ${problem.message}\nRun k6ui --help to see the options.`);
    return exit(2);
  }
  if (options.help || options.version) {
    log(options.help ? HELP : K6UI_VERSION);
    return undefined;
  }

  const server = createServer({ port: options.port, host: options.host });
  server.on("error", problem => {
    error(`k6ui: ${startErrorText(problem, options.port ?? process.env.PORT ?? 3000)}`);
    exit(1);
  });
  return server;
}
