// Nothing waits for ever. A loop that only waits hides what went wrong: the job is stopped by its
// own limit half an hour later, and its log names no reason. That happened here three times.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { load, root } from '../web/harness.mjs';

// A script in quotes is told to sleep; it is no pause of the test.
const pause = /setTimeout\((\w+), \d+\)|(?<!['"])\bsleep\(/;
const loop = /^\s*(for|while|do|loop)\b/;
const counted = /\bfor (\(.*<|\w+ in \d+\.\.)/;
const bound = /performance\.now\(\)|elapsed\(\)|timeout\(/;
const indent = (line) => line.search(/\S/);

/** The lines that pause inside a loop which neither counts nor looks at a clock. */
function endless(text) {
  const lines = text.split('\n');
  return lines.flatMap((line, at) => {
    if (!pause.test(line)) return [];
    // The loop may stand on the line of its pause.
    let depth = indent(line) + 1;
    for (let i = at; i >= 0 && depth > 0; i -= 1) {
      if (!lines[i].trim() || indent(lines[i]) >= depth) continue;
      depth = indent(lines[i]);
      if (!loop.test(lines[i])) continue;
      const end = i === at ? at : lines.findIndex((l, j) => j > at && l.trim() && indent(l) <= depth);
      // The line above may hold the clock: `timeout(limit, async {` around the loop does.
      const block = lines.slice(Math.max(0, i - 1), end + 1).join('\n');
      return counted.test(lines[i]) || bound.test(block) ? [] : [at + 1];
    }
    return [];
  });
}

const jobsWithoutLimit = (workflow) => Object.entries(load('js-yaml').load(workflow).jobs)
  .filter(([, job]) => !job['timeout-minutes']).map(([name]) => name);

test('it recognizes a wait without an end', () => {
  const js = (condition) => `async function ready() {\n  ${condition}\n    await new Promise((resolve) => { setTimeout(resolve, 50); });\n  }\n}\n`;
  assert.deepEqual(endless(js('while (!await seen()) {')), [3]);
  assert.deepEqual(endless(js('for (;;) {')), [3]);
  assert.deepEqual(endless(js('while (performance.now() < end) {')), []);
  assert.deepEqual(endless(js('for (let i = 0; i < 9; i += 1) {')), []);
  assert.deepEqual(endless(js('{')), [], 'a single pause ends');
  const one = (condition) => `  while (${condition}) await new Promise((r) => { setTimeout(r, 20); });`;
  assert.deepEqual([endless(one('!seen')), endless(one('performance.now() < end'))], [[1], []], 'also on one line');
  const rust = (header) => `fn ready() {\n    ${header}\n        std::thread::sleep(Duration::from_millis(20));\n    }\n}\n`;
  assert.deepEqual(endless(rust('while !check() {')), [3]);
  assert.deepEqual(endless(rust('loop {')), [3]);
  assert.deepEqual(endless("for (const id of ids) {\n  await run('sleep(60000)');\n}\n"), [], 'the text of a script');
  assert.deepEqual(endless(rust('for _ in 0..600 {')), []);
  assert.deepEqual(endless(rust('while start.elapsed() < limit {')), []);
  assert.deepEqual(jobsWithoutLimit('jobs:\n  a:\n    timeout-minutes: 5\n  b:\n    steps: []\n'), ['b']);
});

test('every wait in a test, a benchmark or an example ends', () => {
  const found = [];
  let pauses = 0;
  for (const dir of ['tests', 'examples', 'web/src', 'web/site', 'rust/masscand/tests']) {
    for (const file of readdirSync(join(root, dir), { recursive: true })) {
      if (!/\.(m?js|rs)$/.test(file) || /node_modules|vendor/.test(file) || file.endsWith('waits.test.mjs')) continue;
      const text = readFileSync(join(root, dir, file), 'utf8');
      pauses += text.split('\n').filter((line) => pause.test(line)).length;
      found.push(...endless(text).map((line) => `${dir}/${file}:${line}`));
    }
  }
  assert.ok(pauses > 5, `only ${pauses} pauses were found, so this looks in the wrong place`);
  assert.deepEqual(found, []);
});

test('every job of CI has a time limit', () => {
  const dir = join(root, '.github/workflows');
  const files = readdirSync(dir).filter((file) => /\.ya?ml$/.test(file));
  assert.ok(files.length > 1);
  assert.deepEqual(files.flatMap((file) => jobsWithoutLimit(readFileSync(join(dir, file), 'utf8')).map((job) => `${file}: ${job}`)), []);
});
