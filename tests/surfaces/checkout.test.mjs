// The checkout as a place to work in: .envrc, with direnv's functions, and scripts/doctor.sh. Each
// test has a copy of both in an empty directory, so nothing here depends on what is built.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const SOURCES = ['src/main.c', 'rust/masscand/src/lib.rs', '.ai/repo/surface/options.yaml', 'web/src/app.js', 'web/dist/app.js'];
// What direnv gives an .envrc, as its manual describes it.
const DIRENV = 'PATH_add() { PATH="$PWD/$1:$PATH"; }; watch_file() { :; }; source_env_if_exists() { [ ! -f "$1" ] || . "./$1"; }; ';

function checkout(t, built) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'masscan-checkout-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ['.envrc', 'scripts/doctor.sh']) cpSync(join(root, file), join(dir, file));
  const put = (file, text, age) => {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
    utimesSync(join(dir, file), 1e9 - age, 1e9 - age);
  };
  for (const file of SOURCES) put(file, '', 100);
  for (const name of built) {
    put(`bin/${name}`, `#!/bin/sh\necho ${name} of this checkout\n`, 0);
    chmodSync(join(dir, 'bin', name), 0o755);
  }
  const run = (command, env = {}) => {
    const { status, stdout, stderr } = spawnSync('bash', ['-c', command], { cwd: dir, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: dir, ...env } });
    return { status, stdout, stderr };
  };
  return { dir, put, run };
}

test('a fresh checkout is told each step, in the order to take them', (t) => {
  const { run } = checkout(t, []);
  const { status, stdout } = run('sh scripts/doctor.sh');
  assert.equal(status, 1, stdout);
  const steps = ['not built: make -j4', 'not built: make surfaces', 'yarn --cwd web install', 'masscan is not found'];
  const at = steps.map((step) => stdout.indexOf(step));
  assert.ok(at.every((place, i) => place > (at[i - 1] ?? 0)), stdout);
  assert.doesNotMatch(stdout, /next:/);
});

test('entering puts this masscan before another one, and says all is ready', (t) => {
  const { dir, put, run } = checkout(t, ['masscan', 'masscand']);
  mkdirSync(join(dir, 'web/node_modules'), { recursive: true });
  put('other/masscan', '#!/bin/sh\necho another\n', 0);
  chmodSync(join(dir, 'other/masscan'), 0o755);
  const PATH = `${dir}/other:/usr/bin:/bin`;
  const before = run('sh scripts/doctor.sh', { PATH });
  assert.ok(before.status === 0 && before.stdout.includes(`masscan is ${dir}/other/masscan; use bin/masscan, or direnv allow`), before.stdout);
  assert.match(before.stdout, /next: bin\/masscan /, 'the command shown starts this one');
  const { status, stdout, stderr } = run(`${DIRENV}. ./.envrc; masscan`, { PATH });
  assert.deepEqual([status, stdout], [0, 'masscan of this checkout\n'], stderr);
  assert.match(stderr, /ok +command/);
  assert.match(stderr, /next: masscan --api --mcp --webmcp --listen 127\.0\.0\.1:0/);
  assert.doesNotMatch(stderr, /todo|note|\x1b/, 'nothing is left to do, and no colour goes into a pipe');
});

test('each kind of source makes the program built from it stale, and no other', (t) => {
  const { put, run } = checkout(t, ['masscan', 'masscand']);
  for (const [i, file] of SOURCES.entries()) {
    put(file, '', -100);
    const { stdout } = run('sh scripts/doctor.sh');
    const stale = [...stdout.matchAll(/todo +(\w+) +older than its source/g)].map((m) => m[1]);
    assert.deepEqual(stale, [i ? 'masscand' : 'masscan'], `${file}\n${stdout}`);
    put(file, '', 100);
  }
});

test('a clone whose commits and pushes nobody checks is told to turn the checks on', (t) => {
  const { dir, run } = checkout(t, ['masscan', 'masscand']);
  mkdirSync(join(dir, 'web/node_modules'), { recursive: true });
  run('git init -q');
  const { status, stdout } = run('sh scripts/doctor.sh');
  assert.equal(status, 1, stdout);
  assert.match(stdout, /todo +hooks +no commit or push is checked: make hooks/);
  run('git config core.hooksPath .githooks');
  const after = run('sh scripts/doctor.sh');
  assert.equal(after.status, 0, after.stdout);
  assert.match(after.stdout, /ok +hooks/);
});

test('it is silent when told to be and in CI, and takes settings of your own', (t) => {
  const { put, run } = checkout(t, []);
  for (const env of [{ MASSCAN_BANNER: 'off' }, { CI: 'true' }]) assert.deepEqual(run(`${DIRENV}. ./.envrc`, env), { status: 0, stdout: '', stderr: '' });
  put('.envrc.local', 'export MASSCAN_BANNER=off MINE=yes\n', 0);
  assert.deepEqual(run(`${DIRENV}. ./.envrc; echo "$MINE"`), { status: 0, stdout: 'yes\n', stderr: '' });
});
