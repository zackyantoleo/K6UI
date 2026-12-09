#!/usr/bin/env node
// `k6ui` on the command line: start K6UI. The work is in server/cli.js.
import { main } from "../server/cli.js";

main(process.argv.slice(2));
