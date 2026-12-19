// The test results as JUnit XML: what a CI dashboard reads is what tests.json says.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { junit } from '../../web/junit.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('each suite, test, failure and skip is one element, with its file, line and time', () => {
  const xml = junit({
    a: { tests: [
      { name: 'passes', file: 'x.rs', ms: 1500, state: 'passed' },
      { name: 'a part', part: true, file: 'y.mjs', line: 7, state: 'failed' },
      { name: 'later', state: 'skipped', why: 'needs <root>' },
      { name: 'skipped silently', state: 'skipped' },
    ] },
    b: {},
  }, { a: 'Suite & one' });
  assert.equal(xml, `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="masscan" tests="4" failures="1" errors="0" skipped="2">
  <testsuite name="a: Suite &amp; one" tests="4" failures="1" errors="0" skipped="2" time="1.500">
    <testcase classname="a" name="passes" time="1.500" file="x.rs"/>
    <testcase classname="a" name="  a part" time="0.000" file="y.mjs" line="7">
      <failure message="failed"/>
    </testcase>
    <testcase classname="a" name="later" time="0.000">
      <skipped message="needs &lt;root&gt;"/>
    </testcase>
    <testcase classname="a" name="skipped silently" time="0.000">
      <skipped/>
    </testcase>
  </testsuite>
  <testsuite name="b" tests="0" failures="0" errors="0" skipped="0" time="0.000">
  </testsuite>
</testsuites>
`);
});

test('text XML cannot carry is replaced, and quotes cannot end an attribute', () => {
  const xml = junit({ s: { tests: [{ name: 'a "b"\u0001\uffff', state: 'passed' }] } });
  assert.match(xml, /name="a &quot;b&quot;\ufffd\ufffd"/);
});

test('the program reads tests.json and names each suite as web/suites.json does', () => {
  const xml = execFileSync('node', [join(root, 'web/junit.mjs'), join(root, 'docs/generated/tests.json')], { encoding: 'utf8' });
  const results = JSON.parse(readFileSync(join(root, 'docs/generated/tests.json'), 'utf8'));
  const total = Object.values(results).reduce((n, s) => n + (s.tests?.length ?? 0), 0);
  assert.match(xml, new RegExp(`^<testsuites name="masscan" tests="${total}" `, 'm'));
  assert.match(xml, /<testsuite name="rust: [^"]+" tests="\d+"/);
  assert.equal((xml.match(/<testcase /g) ?? []).length, total);
});
