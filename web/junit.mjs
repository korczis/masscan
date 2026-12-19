// The test results of tests.json as JUnit XML, the form CI dashboards and test reporters read: one
// <testsuite> per suite of web/suites.json, one <testcase> per test, with its file and line, its time,
// and a <failure> or <skipped> where it did not pass. Parts of a test are named under it.
//
//   node web/junit.mjs docs/generated/tests.json > junit.xml
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const escape = (text) => String(text)
  // XML 1.0 has no form for these, not even as references.
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '\ufffd')
  .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const seconds = (ms) => ((ms ?? 0) / 1000).toFixed(3);

/** `suites` is tests.json: { id: { tests: [{ name, file, line, ms, state, why }] } }. */
export function junit(suites, names = {}) {
  const all = Object.entries(suites).map(([id, { tests = [] }]) => {
    const count = (state) => tests.filter((t) => t.state === state).length;
    const time = tests.reduce((sum, t) => sum + (t.ms ?? 0), 0);
    const cases = tests.map((t) => {
      const where = t.file ? ` file="${escape(t.file)}"${t.line ? ` line="${t.line}"` : ''}` : '';
      const head = `    <testcase classname="${escape(id)}" name="${escape(t.part ? `  ${t.name}` : t.name)}" time="${seconds(t.ms)}"${where}`;
      if (t.state === 'failed') return `${head}>\n      <failure message="failed"/>\n    </testcase>`;
      if (t.state === 'skipped') return `${head}>\n      <skipped${t.why ? ` message="${escape(t.why)}"` : ''}/>\n    </testcase>`;
      return `${head}/>`;
    });
    const label = names[id] ? `${id}: ${names[id]}` : id;
    return `  <testsuite name="${escape(label)}" tests="${tests.length}" failures="${count('failed')}" errors="0" skipped="${count('skipped')}" time="${seconds(time)}">\n${cases.map((c) => `${c}\n`).join('')}  </testsuite>`;
  });
  const every = Object.values(suites).flatMap((s) => s.tests ?? []);
  const failed = every.filter((t) => t.state === 'failed').length;
  const skipped = every.filter((t) => t.state === 'skipped').length;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="masscan" tests="${every.length}" failures="${failed}" errors="0" skipped="${skipped}">\n${all.map((s) => `${s}\n`).join('')}</testsuites>\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL('suites.json', import.meta.url), 'utf8'))).map(([id, s]) => [id, s.name]));
  process.stdout.write(junit(JSON.parse(readFileSync(process.argv[2], 'utf8')), names));
}
