// Which public functions of the C code the command line reaches, as the linker sees it: it keeps
// what main() needs and reports the rest. What is kept is behind the contract's options and
// operations; what is dropped must be listed in functions.yaml with a reason.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { load, root, save } from '../web/harness.mjs';

const run = promisify(execFile);
const big = { maxBuffer: 1 << 27 };
const mac = process.platform === 'darwin';
const dir = mkdtempSync(join(tmpdir(), 'masscan-functions-'));
const listed = load('js-yaml').load(readFileSync(join(root, '.ai/repo/surface/functions.yaml'), 'utf8')).unreached
  .filter((f) => !f.platform || f.platform === process.platform);
let declared;
let dropped;

/** Every function with external linkage that the objects define. */
async function functions(objects) {
  const { stdout } = await run('nm', ['-g', ...objects], big);
  return new Set([...stdout.matchAll(/^[0-9a-f]+ T (\S+)$/gm)].map(([, name]) => (mac ? name.replace(/^_/, '') : name)));
}

/** Compiles `sources` and says what the linker drops because main() does not reach it. */
async function unreached(sources, where) {
  const queue = sources.map((source) => [source, join(where, `${basename(source, '.c')}.o`)]);
  const objects = queue.map(([, object]) => object);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await run('cc', ['-O0', '-w', '-ffunction-sections', `-I${root}`, '-c', next[0], '-o', next[1]], big);
  }));
  const program = join(where, 'program');
  const map = join(where, 'map');
  const libraries = mac ? ['-lm'] : ['-lm', '-lrt', '-ldl', '-lpthread'];
  const { stderr } = await run('cc', ['-o', program, ...objects, ...libraries, ...(mac ? ['-Wl,-dead_strip', `-Wl,-map,${map}`] : ['-Wl,--gc-sections', '-Wl,--print-gc-sections'])], big);
  const all = await functions(objects);
  const gone = mac ? readFileSync(map, 'latin1').split('# Dead Stripped Symbols:')[1].matchAll(/^<<dead>>\s+\S+\s+\[\s*\d+\] _(\S+)$/gm) : stderr.matchAll(/section '\.text\.(\S+)'/g);
  return { all, gone: new Set([...gone].map(([, name]) => name).filter((name) => all.has(name))) };
}

before(async () => {
  const sources = readdirSync(join(root, 'src')).filter((f) => f.endsWith('.c')).map((f) => join(root, 'src', f));
  ({ all: declared, gone: dropped } = await unreached(sources, dir));
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('every public function is reached by the command line or listed with a reason', () => {
  const names = new Set(listed.map((f) => f.name));
  assert.equal(names.size, listed.length, 'a function is listed once');
  assert.ok(declared.size > 300 && dropped.size > 20, `${declared.size} functions, ${dropped.size} dropped`);
  assert.deepEqual([...dropped].filter((name) => !names.has(name)), [], 'dropped by the linker and not listed');
  assert.deepEqual([...names].filter((name) => declared.has(name) && !dropped.has(name)), [], 'listed and yet reached');
  assert.deepEqual(listed.filter((f) => !f.reason), []);
  save('functions.json', { public: declared.size, reached: declared.size - dropped.size, listed: names.size });
});

test('the linker does tell a function nobody calls', async () => {
  const small = join(dir, 'small');
  mkdirSync(small);
  writeFileSync(join(small, 'a.c'), 'int used(void) { return 0; }\nint forgotten(void) { return 1; }\nint main(void) { return used(); }\n');
  const { all, gone } = await unreached([join(small, 'a.c')], small);
  assert.deepEqual([...all].sort(), ['forgotten', 'main', 'used']);
  assert.deepEqual([...gone], ['forgotten']);
});
