// Nothing waits for ever. A loop that only waits hides what went wrong: the job is stopped by its
// own limit half an hour later, and its log names no reason. That happened here three times.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { load, root, until } from '../web/harness.mjs';

// What pauses, in each language the tests, the examples and the scripts are written in.
const pause = /\bsetTimeout\(|\bwaitForTimeout\(|\bsleep\(|\bsleep\s+[\d."$]/;
const loop = /(?:^|[\s;{(])(?:for|while|do|loop)\b(?!['"])/;
const shellLoop = /(?:^|[\s;{('])(?:for|while|until)\s/;
// Going through something that has an end: numbers up to a limit, or the members of a list.
const counted = /\bfor\s*\((?:[^;]*;[^;]*[<>]|\s*(?:const|let)\s[^;]*\b(?:of|in)\b)|\bfor\s+\S+\s+in\s+(?!\d*\.\.\s*\{|.*\b(?:count|repeat)\()|--\s*>\s*0/;
const clock = /(?:\bnow\(\)|\belapsed\(\)|\bmonotonic\(\)|\btime\.time\(\))[^;]*?[<>]|[<>]=?\s*(?:performance|Date|Instant|time)(?:\.|::)\w+\(\)/;
// A clock ends a loop where it decides: in the condition, or where the loop is left.
const leaves = /\b(?:if|assert!?)\b/;
const limited = /(?:^|[^\w])timeout(?:\(| \d)/;
const indent = (line) => line.search(/\S/);

/** Without what is only said: comments, and the text in quotes unless a shell runs it. */
const code = (line, shell) => {
  const bare = line.replace(/(^|\s)(?:\/\/|\/?\*|#(?!\[)).*$/, '$1');
  return shell ? bare : bare.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.){2,}'/g, '""');
};

/** The lines that pause inside a loop which has no end one can see. It fails closed. */
function endless(text, shell = false) {
  const lines = text.split('\n').map((line) => code(line, shell));
  const bounded = (from, to) => {
    // The condition may go on over lines, up to the one that opens the body.
    const opens = lines.findIndex((l, j) => j >= from && (/[{:]\s*$|\bdo\b/.test(l) || j >= to));
    const condition = lines.slice(from, opens + 1).join(' ');
    return counted.test(condition) || clock.test(condition) || limited.test(condition)
      || lines.slice(from, to + 1).some((l) => leaves.test(l) && clock.test(l.slice(l.search(leaves))));
  };
  return lines.flatMap((line, at) => {
    if (!pause.test(line)) return [];
    const around = [];
    let depth = indent(line) + 1; // the loop may stand on the line of its pause
    for (let i = at; i >= 0 && depth > 0; i -= 1) {
      if (!lines[i].trim() || indent(lines[i]) >= depth) continue;
      // A line that closes a bracket belongs to the one at the same depth that opened it.
      depth = indent(lines[i]) + (/^\s*[)\]}]/.test(lines[i]) ? 1 : 0);
      around.push(i);
    }
    if (around.some((i) => limited.test(lines[i]))) return [];
    for (const i of around.filter((each) => (shell ? shellLoop : loop).test(lines[each]))) {
      const end = lines.findIndex((l, j) => j > at && l.trim() && indent(l) <= indent(lines[i]));
      if (!bounded(i, i === at ? at : end < 0 ? lines.length - 1 : end)) return [at + 1];
    }
    return [];
  });
}

const jobsWithoutLimit = (workflow) => Object.entries(load('js-yaml').load(workflow).jobs)
  .filter(([, job]) => !job['timeout-minutes']).map(([name]) => name);

const asleep = {
  js: 'await new Promise((resolve) => { setTimeout(resolve, 50); });', rs: 'std::thread::sleep(PAUSE);', py: 'time.sleep(0.5)', sh: 'sleep 0.2',
};
const inside = (language, head, body = '', tail = '}') => {
  const lines = ['begin', `  ${head}`, ...(body ? [`    ${body}`] : []), `    ${asleep[language]}`, `  ${tail}`, 'end'];
  return endless(lines.join('\n'), language === 'sh').length === 1;
};

test('it sees a wait without an end, however it is written', () => {
  for (const [language, head, body, tail] of [
    ['js', 'while (!await seen()) {'],
    ['js', 'for (;;) {'],
    ['js', 'for (;;) {', 'console.log(performance.now());'],
    ['js', 'for (;;) {', "socket.set_read_timeout('5 seconds');"],
    ['js', 'ready(); while (!seen) {'],
    ['js', 'while (\n    !await seen()\n  ) {'],
    ['js', 'for (;;) {\n   for (let i = 0; i < 9; i += 1) {', '', ' }\n  }'],
    ['js', 'do {', '', '} while (!seen);'],
    ['rs', 'while !check() {'],
    ['rs', 'loop {'],
    ['rs', "'wait: loop {"],
    ['rs', 'for _ in 0.. {'],
    ['py', 'while job["finished"] is None:'],
    ['py', 'for _ in itertools.count():'],
    ['sh', 'until curl -sf "$url"; do', '', 'done'],
    ['sh', 'while :; do', '', 'done'],
  ]) assert.ok(inside(language, head, body, tail), `${language}: ${head} ${body ?? ''}`);
  for (const wait of ['setTimeout(r, 5_000)', 'setTimeout(r, pauseMs)', 'setTimeout(() => r(), 50)']) {
    assert.deepEqual(endless(`while (!seen) await new Promise((r) => { ${wait}; });`), [1], wait);
  }
  for (const wait of ['setTimeout(50)', 'page.waitForTimeout(50)', 'sleep(50)']) {
    assert.deepEqual(endless(`while (!seen) await ${wait};`), [1], wait);
  }
  assert.deepEqual(endless('until curl "$url"; do sleep 1; done', true), [1]);
});

test('and lets one pass that ends', () => {
  for (const [language, head, body, tail] of [
    ['js', '{'],
    ['js', 'async function until(seen) {'],
    ['js', 'while (performance.now() < end) {'],
    ['js', 'while (!seen && Date.now() < end) {'],
    ['js', 'while (end > Date.now()) {'],
    ['js', 'for (;;) {', "if (performance.now() > end) throw new Error('late');"],
    ['js', 'for (let i = 0; i < 9; i += 1) {'],
    ['js', 'for (const page of pages) {'],
    ['js', 'while (tries-- > 0) {'],
    ['rs', 'for _ in 0..600 {'],
    ['rs', 'for x in &list {'],
    ['rs', 'while start.elapsed() < limit {'],
    ['rs', 'while Instant::now() < end {'],
    ['rs', 'while !check() {', 'assert!(start.elapsed() < LIMIT, "never: {what}");'],
    ['rs', 'timeout(LIMIT, async {\n   while !check() {', '', ' }\n  }'],
    ['py', 'while time.monotonic() < end:'],
    ['py', 'while True:', 'if time.monotonic() > end: raise TimeoutError'],
    ['sh', 'for attempt in $(seq 1 60); do', '', 'done'],
    ['sh', "timeout 20 sh -c 'until curl; do", '', "done'"],
  ]) assert.ok(!inside(language, head, body, tail), `${language}: ${head} ${body ?? ''}`);
  assert.deepEqual(endless('let deaf = fake("while :; do sleep 1; done");'), [], 'a program in quotes is not this one');
});

test('the helper that waits ends by itself, and says what did not come', async () => {
  assert.equal(await until('an answer', async () => 7), 7);
  for (const [seen, why] of [
    [() => new Promise(() => {}), /has not come back/], // a look that hangs
    [() => { throw new Error('refused'); }, /refused/],
  ]) {
    await assert.rejects(until('the answer', seen, 0.2), (error) => {
      assert.match(error.message, /not within 0\.2 seconds: the answer/);
      return why.test(error.cause.message);
    });
  }
  await assert.rejects(until('the answer', () => false, 0.2), { cause: undefined });
});

test('the timer alone ends a wait, so a look that answered never reads as one that hung', async () => {
  // libuv can fire a timer before performance.now() reaches the same instant. A clock that
  // falls 50 ms behind after its first read lets a second clock start a look after the timer
  // fired, which is what a loaded CI runner did.
  const now = performance.now.bind(performance);
  let reads = 0;
  performance.now = () => now() - (reads++ === 0 ? 0 : 50);
  try {
    await assert.rejects(until('the answer', () => false, 0.2), { cause: undefined });
  } finally { performance.now = now; }
});

test('a job of CI without a limit is seen', () => {
  assert.deepEqual(jobsWithoutLimit('jobs:\n  a:\n    timeout-minutes: 5\n  b:\n    steps: []\n'), ['b']);
});

test('every wait in a test, a benchmark, an example, a script or a workflow ends', () => {
  const found = [];
  const paused = new Set();
  for (const dir of ['tests', 'examples', 'scripts', 'web/src', 'web/site', 'rust/masscand/tests', '.github']) {
    for (const file of readdirSync(join(root, dir), { recursive: true })) {
      const kind = file.match(/\.(m?js|rs|py|sh|yml)$/)?.[1];
      if (!kind || /node_modules|vendor/.test(file) || file.endsWith('waits.test.mjs')) continue;
      const text = readFileSync(join(root, dir, file), 'utf8');
      if (pause.test(text)) paused.add(kind);
      found.push(...endless(text, ['sh', 'yml'].includes(kind)).map((line) => `${dir}/${file}:${line}`));
    }
  }
  assert.deepEqual([...paused].sort(), ['js', 'mjs', 'py', 'rs', 'sh', 'yml'], 'it looks where the pauses are');
  assert.deepEqual(found, []);
});

test('every job of CI has a time limit', () => {
  const dir = join(root, '.github/workflows');
  const files = readdirSync(dir).filter((file) => /\.ya?ml$/.test(file));
  assert.ok(files.length > 1);
  assert.deepEqual(files.flatMap((file) => jobsWithoutLimit(readFileSync(join(dir, file), 'utf8')).map((job) => `${file}: ${job}`)), []);
});
