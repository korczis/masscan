// The proofs of proofs/: Lean accepts every one, none rests on anything but Lean's own axioms, and the
// answers tests/web/tree.test.mjs asks the page's code for are those of the proved model.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '../../..');
const cwd = join(root, 'proofs');
const lake = (...args) => execFileSync('lake', args, { cwd, encoding: 'utf8', timeout: 600_000, stdio: ['ignore', 'pipe', 'pipe'] });
const proved = [...readFileSync(join(cwd, 'Tree.lean'), 'utf8').matchAll(/^theorem (\w+)/gm)].map(([, name]) => name);

test('Lean accepts every proof, and none leaves a gap', () => {
  const said = lake('build');
  assert.doesNotMatch(said, /sorry/);
  assert.ok(proved.length > 10);
  const dir = mkdtempSync(join(tmpdir(), 'proofs-'));
  try {
    const file = join(dir, 'Axioms.lean');
    writeFileSync(file, `import Tree\n${proved.map((name) => `#print axioms Tree.${name}`).join('\n')}\n`);
    const answers = lake('env', 'lean', file).replaceAll(/\s+/g, ' ').split(/(?='Tree\.)/).filter(Boolean);
    assert.equal(answers.length, proved.length);
    for (const answer of answers) assert.deepEqual((answer.match(/\[(.*)\]/)?.[1].split(', ') ?? []).filter((a) => !['propext', 'Quot.sound', 'Classical.choice'].includes(a)), [], answer);
    // A gap would be seen.
    writeFileSync(file, 'theorem gap : 1 = 2 := sorry\n#print axioms gap\n');
    assert.match(lake('env', 'lean', file), /sorryAx/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the answers the page is held to are those of the proved model', () => {
  assert.equal(readFileSync(join(root, 'tests/fixtures/tree.json'), 'utf8'), lake('exe', 'vectors'), 'write them again: cd proofs && lake exe vectors > ../tests/fixtures/tree.json');
});
