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
  for await (const { type, data } of source) {
    if ((type !== 'test:pass' && type !== 'test:fail') || data.details.type === 'suite' || (data.nesting === 0 && data.name.endsWith('.mjs'))) continue;
    tests.push({ name: data.name, part: data.nesting > 0, file: relative(root, data.file), line: data.line, ms: Math.round(data.details.duration_ms),
      state: data.skip !== undefined ? 'skipped' : type === 'test:pass' ? 'passed' : 'failed', ...(typeof data.skip === 'string' ? { why: data.skip } : {}) });
  }
  yield `${JSON.stringify({ tests }, null, 1)}\n`;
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
  const files = coverage.data[0].files.map(({ filename, summary }) => ({ file: filename.replace(/^.*?(?=rust\/masscand\/)/, ''), lines: summary.lines.count, covered: summary.lines.covered }));
  return { tests, coverage: files };
}

if (process.argv[2] === 'cargo') {
  const [log, coverage] = process.argv.slice(3).map((path) => readFileSync(path, 'utf8'));
  process.stdout.write(`${JSON.stringify(cargo(log, JSON.parse(coverage)), null, 1)}\n`);
}
