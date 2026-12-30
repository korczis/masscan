// The site shows what web/evidence.mjs read. So it is tested on runs and a coverage whose result is
// known.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { absent, cargo, counted, measured } from '../../web/evidence.mjs';
import { figures, themes, ways } from '../../web/figures.mjs';
import { root } from './harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'masscan-evidence-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const reader = join(root, 'web/evidence.mjs');

// [line, column, count, has a count, starts a region, is a gap]
const segments = [
  [1, 1, 1, true, true, false], // a function that ran
  [2, 10, 0, true, true, false], // a branch that did not, from the end of line 2 into line 4
  [4, 6, 1, true, false, false],
  [5, 2, 0, false, false, false], // the function ends, lines 6 and 7 hold no code
  [8, 1, 2, true, true, false],
  [8, 9, 0, false, false, false],
  [9, 1, 0, false, true, false], // left out by the compiler
  [10, 1, 0, false, false, false],
];

test('a line counts once, and counts as run when any part of it ran', () => {
  assert.deepEqual(counted(segments), { lines: 6, covered: 4 });
  assert.deepEqual(counted([]), { lines: 0, covered: 0 });
  // A gap is the space between two regions. It is no line of its own and does not count as run.
  assert.deepEqual(counted([[1, 1, 0, true, true, false], [2, 1, 5, true, true, true], [2, 4, 0, true, true, false], [2, 9, 0, false, false, false]]), { lines: 2, covered: 0 });
});

test('what cargo printed becomes the tests of each file, with their states', () => {
  const log = join(dir, 'log');
  const coverage = join(dir, 'coverage.json');
  writeFileSync(log, '     Running unittests src/lib.rs (target/x)\ntest policy::a_rate_is_shared ... ok\n     Running tests/http.rs (target/y)\ntest it_answers ... FAILED\ntest it_transmits ... ignored, needs a network\nnoise\n');
  // The summary says less, as it does for a function compiled for several types.
  writeFileSync(coverage, JSON.stringify({ data: [{ files: [{ filename: '/home/x/masscan/rust/masscand/src/http.rs', summary: { lines: { count: 9, covered: 2 } }, segments }] }] }));
  const read = JSON.parse(execFileSync(process.execPath, [reader, 'cargo', log, coverage], { encoding: 'utf8' }));
  assert.deepEqual(read, {
    tests: [
      { name: 'a rate is shared', part: false, file: 'rust/masscand/src/lib.rs', state: 'passed' },
      { name: 'it answers', part: false, file: 'rust/masscand/tests/http.rs', state: 'failed' },
      { name: 'it transmits', part: false, file: 'rust/masscand/tests/http.rs', state: 'skipped' },
    ],
    coverage: [{ file: 'rust/masscand/src/http.rs', lines: 6, covered: 4 }],
  });
  assert.deepEqual(read, cargo(readFileSync(log, 'utf8'), JSON.parse(readFileSync(coverage, 'utf8'))));
});

test('results nobody has taken over yet are named', () => {
  const all = Object.fromEntries(measured.map((name) => [name, {}]));
  assert.deepEqual(absent(all, { rust: {}, ide: {} }, ['rust', 'ide']), []);
  const { endpoints, ...rest } = all;
  assert.ok(endpoints);
  assert.deepEqual(absent(rest, { rust: {} }, ['rust', 'ide']), [
    'verified.json has no results of "endpoints"', 'tests.json has no results of the suite "ide"',
  ]);
});

test('a failed test and a skipped one stay what they are', () => {
  const file = join(dir, 'some.test.mjs');
  writeFileSync(file, "import { test } from 'node:test';\ntest('good', (t) => t.test('a part', () => {}));\ntest('bad', () => { throw new Error('x'); });\ntest('left out', { skip: 'needs a network' }, () => {});\ntest('04-events.mjs', () => {});\n");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // or the run would report to the one it is in
  const { status, stdout } = spawnSync(process.execPath, ['--test', '--test-reporter', reader, '--test-reporter-destination', 'stdout', file], { encoding: 'utf8', env });
  assert.equal(status, 1);
  assert.deepEqual(JSON.parse(stdout).tests.map(({ name, part, line, state, why }) => [name, part, line, state, why]), [
    ['a part', true, 2, 'passed', undefined], ['good', false, 2, 'passed', undefined], ['bad', false, 3, 'failed', undefined], ['left out', false, 4, 'skipped', 'needs a network'],
    ['04-events.mjs', false, 5, 'passed', undefined],
  ]);
});

test('the bars of a figure add up to what was measured', () => {
  const read = (name) => JSON.parse(readFileSync(join(root, 'docs/generated', name), 'utf8'));
  const [matrix, bench] = [read('matrix.json'), read('benchmarks.json')];
  const { series } = figures(matrix, bench).latency.draw(themes.light, false);
  const shown = Object.keys(ways).map((_, i) => Number(series.reduce((sum, { data }) => sum + data[i], 0).toFixed(2)));
  assert.deepEqual(shown, Object.keys(ways).map((way) => bench.surfaces['targets.cidr'][way].p50));
});
