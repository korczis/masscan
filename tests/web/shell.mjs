// Which lines of a shell script the tests ran. A `sh` that comes first on the PATH runs the script in
// bash, which writes each line it comes to into a file of its own, so what the script prints stays as
// it was. The tests that need no count keep the system's own sh.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** A bash that can trace into a file: 4.1 or newer. macOS has 3.2, and Homebrew a new one. */
export const bash = ['/opt/homebrew/bin/bash', '/usr/local/bin/bash', '/bin/bash', '/usr/bin/bash'].find((path) => {
  if (!existsSync(path)) return false;
  const [major, minor] = execFileSync(path, ['-c', 'echo "${BASH_VERSINFO[0]} ${BASH_VERSINFO[1]}"'], { encoding: 'utf8' }).split(' ').map(Number);
  return major > 4 || (major === 4 && minor >= 1);
});

/** Puts that `sh` into `dir`, to be named first on a PATH. It writes to `trace`. */
export function tracer(dir, trace) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'sh'), `#!${bash}\nexec 19>>"${trace}"\nexport BASH_XTRACEFD=19 PS4='@@\${BASH_SOURCE[0]:-stdin}@\${LINENO}@ '\nexec ${bash} --posix -x "$@"\n`);
  chmodSync(join(dir, 'sh'), 0o755);
}

// Comments, and words that only give a script its shape, are never traced.
const shape = /^\s*(?:#.*|[{}]|then|else|fi|do|done|esac|;;|[\w.-]+\(\) \{|case .* in)?\s*$/;

/** The lines of `script` that hold a command, and those among them that no test ran. */
export function ran(trace, script) {
  const seen = new Set([...readFileSync(trace, 'utf8').matchAll(/^@+([^@\n]*)@(\d+)@/gm)].filter(([, file]) => basename(file) === basename(script)).map(([, , line]) => Number(line)));
  const lines = readFileSync(script, 'utf8').split('\n');
  const commands = lines.flatMap((line, i) => (shape.test(line) || lines[i - 1]?.endsWith('\\') ? [] : [i + 1]));
  return { lines: commands.length, missed: commands.filter((n) => !seen.has(n)).map((n) => `${basename(script)}:${n}: ${lines[n - 1].trim()}`) };
}
