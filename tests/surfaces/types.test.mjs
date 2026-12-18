// The generated types describe the HTTP API that runs: TypeScript accepts a program that uses them
// correctly, refuses each wrong use, and the program gets from a real server what its types say.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { load, root, serve } from '../web/harness.mjs';

const ts = load('typescript');
const dir = mkdtempSync(join(tmpdir(), 'masscan-types-'));
let server;
before(async () => { server = await serve(); });
after(async () => { await server.stop(); rmSync(dir, { recursive: true, force: true }); });

const program = (input, use = 'answer.probes') => `import type { paths } from '${join(root, 'docs/generated/api.d.ts')}';
type Plan = paths['/api/v1/scans/plan']['post'];
type Input = NonNullable<Plan['requestBody']>['content']['application/json'];
type Answer = Plan['responses'][200]['content']['application/json'];
export async function plan(url: string) {
  const input: Input = ${input};
  const response = await fetch(url + '/api/v1/scans/plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  const answer = await response.json() as Answer;
  return ${use};
}
`;

/** What the compiler says of a program, and the program it makes. */
function compile(name, text) {
  const file = join(dir, `${name}.mts`);
  writeFileSync(file, text);
  const options = { strict: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], types: [], outDir: dir };
  const made = ts.createProgram([file], options);
  const said = [...ts.getPreEmitDiagnostics(made)].map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' '));
  made.emit();
  return said;
}

test('a typed client compiles and gets what its types say', async () => {
  assert.deepEqual(compile('right', program("{ range: ['10.0.0.0/30'], ports: '80,443' }")), []);
  const { plan } = await import(pathToFileURL(join(dir, 'right.mjs')));
  assert.equal(await plan(server.url), '8');
});

test('the compiler refuses a wrong type, an unknown option and an answer that does not exist', () => {
  for (const [name, text, says] of [
    ['type', program("{ range: ['10.0.0.0/30'], ports: '80', rate: 'fast' }"), /'string' is not assignable to type 'number'/],
    ['option', program("{ range: ['10.0.0.0/30'], ports: '80', extra: true }"), /'extra' does not exist/],
    ['answer', program("{ range: ['10.0.0.0/30'], ports: '80' }", 'answer.hosts'), /'hosts' does not exist/],
  ]) assert.match(compile(name, text).join('\n'), says, name);
});
