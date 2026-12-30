// What the test runs did, as data. It is a reporter for node's test runner, and the same file run
// as a program reads cargo's output and coverage:
//
//   node --test --test-reporter ./web/evidence.mjs --test-reporter-destination DIR/suite-NAME.json ...
//   node web/evidence.mjs cargo LOG COVERAGE.json > DIR/suite-rust.json
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export default async function* report(source) {
  const tests = [];
  // Node reports the file itself as a test too. A test may be named after another file, as those of the examples are.
  for await (const { type, data } of source) {
    if ((type !== 'test:pass' && type !== 'test:fail') || data.details.type === 'suite' || (data.nesting === 0 && data.name.endsWith('.test.mjs'))) continue;
    tests.push({ name: data.name, part: data.nesting > 0, file: relative(root, data.file), line: data.line, ms: Math.round(data.details.duration_ms),
      state: data.skip !== undefined ? 'skipped' : type === 'test:pass' ? 'passed' : 'failed', ...(typeof data.skip === 'string' ? { why: data.skip } : {}) });
  }
  yield `${JSON.stringify({ tests }, null, 1)}\n`;
}

/**
 * The lines of a file that have code, and how many of them a test ran, as llvm-cov marks them line by
 * line. Its summary counts less: of a function compiled for several types it takes the one that ran
 * most, not what they ran together. A segment is [line, column, count, has a count, starts, gap].
 */
export function counted(segments) {
  const starts = Map.groupBy(segments, ([line]) => line);
  let lines = 0;
  let covered = 0;
  let before;
  for (let line = segments[0]?.[0]; line <= segments.at(-1)?.[0]; line += 1) {
    const here = starts.get(line) ?? [];
    const begun = here.filter(([, , , has, start, gap]) => has && start && !gap);
    const skipped = here.length > 0 && !here[0][3] && here[0][4];
    if ((!skipped && before?.[3]) || here.some(([, , , has, start]) => has && start)) {
      lines += 1;
      if (Math.max(before?.[2] ?? 0, ...begun.map(([, , count]) => count)) > 0) covered += 1;
    }
    before = here.at(-1) ?? before;
  }
  return { lines, covered };
}

/** `cargo test` output: which binary ran, and what it said of each test. */
export function cargo(log, coverage) {
  let file = '';
  const tests = log.split('\n').flatMap((line) => {
    const binary = line.match(/^\s*Running (?:unittests )?(\S+) /);
    if (binary) file = `rust/masscand/${binary[1]}`;
    const [, name, state] = line.match(/^test (.+?) \.\.\. (ok|FAILED|ignored)/) ?? [];
    return name ? [{ name: name.split('::').pop().replaceAll('_', ' '), part: false, file, state: { ok: 'passed', FAILED: 'failed', ignored: 'skipped' }[state] }] : [];
  });
  const files = coverage.data[0].files.map(({ filename, segments }) => ({ file: filename.replace(/^.*?(?=rust\/masscand\/)/, ''), ...counted(segments) }));
  return { tests, coverage: files };
}

/** What a suite measured beside its tests, each in a file of its own name, and kept in verified.json. */
export const measured = ['webmcp', 'functions', 'install', 'endpoints', 'lan', 'systemd'];

/** The results nobody has taken over yet: a new suite has none until CI ran it once. */
export function absent(verified, tests, suites) {
  return [
    ...measured.filter((name) => !verified[name]).map((name) => `verified.json has no results of "${name}"`),
    ...suites.filter((id) => !tests[id]).map((id) => `tests.json has no results of the suite "${id}"`),
  ];
}

if (process.argv[2] === 'cargo') {
  const [log, coverage] = process.argv.slice(3).map((path) => readFileSync(path, 'utf8'));
  process.stdout.write(`${JSON.stringify(cargo(log, JSON.parse(coverage)), null, 1)}\n`);
}
