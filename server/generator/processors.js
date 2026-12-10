// Pre/post-processor scripts are inlined into the generated script as
// block-scoped code. Assignments to `vars.<name>` make {{name}} usable in
// later URLs/headers/bodies (see scanAssignedVars + interpolate.js).
import { parse } from "acorn";

const ASSIGNED_VAR =
  /\bvars\.([A-Za-z_]\w*)\s*(?:=(?!=)|[+\-*/%]=|\*\*=|&&=|\|\|=|\?\?=|\+\+|--)/g;

export function scanAssignedVars(code, into) {
  for (const m of code.matchAll(ASSIGNED_VAR)) into.add(m[1]);
}

// Compile (without executing) to reject broken user code with a clear
// message instead of producing a script that k6 cannot parse. In strict mode, as the
// script is a module: `010`, `with`, `let eval` and the like are refused here too.
//
// null when the code compiles, else { message, line, column } (line and column of the
// user's code, 1-based, or null). The compiler decides; its message has no position,
// so acorn reads the same code for one. When acorn agrees there is a problem, its
// message and position are shown (they point into the user's code, not the wrapper).
export function processorProblem(code, withRes) {
  const source = String(code ?? "");
  try {
    new Function(`"use strict";\n${withRes ? "const res = 0;\n" : ""}${source}`);
    return null;
  } catch (e) {
    try {
      parse(source, { ecmaVersion: "latest", sourceType: "module", allowReturnOutsideFunction: true, locations: true });
    } catch (located) {
      if (located instanceof SyntaxError && located.loc) {
        let message = located.message.replace(/\s*\(\d+:\d+\)$/, "");
        // acorn does not name the token; say which one, or that the code stops early.
        if (message === "Unexpected token") {
          message = located.pos >= source.trimEnd().length
            ? "The script ends too early: a closing ), } or ] is missing"
            : `Unexpected "${source[located.pos]}"`;
        }
        return {
          message,
          line: located.loc.line,
          column: located.loc.column + 1,
        };
      }
    }
    return { message: e.message, line: null, column: null };
  }
}

export function validateProcessor(code, label, withRes) {
  const problem = processorProblem(code, withRes);
  if (problem) {
    const where = problem.line ? ` (line ${problem.line}, column ${problem.column})` : "";
    throw new Error(`${label} is not valid JavaScript: ${problem.message}${where}`);
  }
}

export function buildProcessorBlock(code, label, resVar) {
  const body = code
    .split("\n")
    .map((l) => (l.trim() ? "    " + l : ""))
    .join("\n");
  const lines = [`  // ${label}`, `  {`];
  if (resVar) lines.push(`    const res = ${resVar};`);
  lines.push(body, `  }`);
  return lines.join("\n") + "\n";
}
