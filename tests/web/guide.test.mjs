// What a newcomer does first: the install script against a repository of its own, every step of the
// tutorial as it is printed, and the example session against the programs. Nothing transmits, and
// nothing outside a temporary directory changes.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { clients, stdio, usual } from '../../web/site/clients.mjs';
import { live, pick, record, source } from '../../web/demo.mjs';
import { load, root } from './harness.mjs';
import { bash, ran as lines, tracer } from './shell.mjs';

const { load: yaml } = load('js-yaml');
const read = (path) => readFileSync(join(root, path), 'utf8');
const temporary = mkdtempSync(join(tmpdir(), 'masscan-guide-'));
after(() => rmSync(temporary, { recursive: true, force: true }));
// Whoever runs this may have a masscan of their own, and the script would speak of it.
const clean = process.env.PATH.split(delimiter).filter((dir) => !existsSync(join(dir, 'masscan'))).join(delimiter);
const [traced, trace] = ['traced', 'trace'].map((name) => join(temporary, name));
if (bash) tracer(traced, trace);

const write = (path, text, mode = 0o644) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); chmodSync(path, mode); };
const tool = (dir, name, text) => write(join(dir, name), `#!/bin/sh\n${text}\n`, 0o755);

/** A repository that builds in no time, programs that say what they were asked, and an empty home. */
function stage(name, { rust = '1.90.0', make = '', server = true, system = 'Linux' } = {}) {
  const dir = join(temporary, name);
  const [repository, bin, home] = ['repository', 'bin', 'home'].map((part) => join(dir, part));
  write(join(repository, 'Makefile'), `all:\n\tmkdir -p bin\n\techo one > bin/masscan\n${make}surfaces:\n\techo two > bin/masscand\n`);
  if (server) write(join(repository, 'rust/masscand/Cargo.toml'), '');
  const git = (...args) => execFileSync('git', ['-C', repository, '-c', 'user.name=x', '-c', 'user.email=x@example.com', ...args], { stdio: 'pipe' });
  git('init', '--quiet', '--initial-branch', 'master');
  git('add', '--all');
  git('commit', '--quiet', '--message', 'x');
  tool(bin, 'cargo', `echo "cargo ${rust} (x)"`);
  tool(bin, 'cc', '');
  tool(bin, 'uname', `echo ${system}`);
  tool(bin, 'claude', `echo "$*" >> "${dir}/claude.log"; case $* in *remove*) exit 1 ;; esac`);
  mkdirSync(home);
  const run = (args, env = {}) => spawnSync('sh', [join(root, 'scripts/install.sh'), ...args], { encoding: 'utf8', cwd: dir, env: { HOME: home, PATH: `${bin}${delimiter}${traced}${delimiter}${clean}`, MASSCAN_REPOSITORY: `file://${repository}`, TMPDIR: dir, ...env } });
  return { dir, bin, home, run, commit: git('rev-parse', 'HEAD').toString().trim(), repository, asked: () => (existsSync(join(dir, 'claude.log')) ? readFileSync(join(dir, 'claude.log'), 'utf8').trim().split('\n') : []) };
}

test('the script installs both programs into the home directory and leaves nothing behind', () => {
  const { home, run, asked, dir } = stage('plain');
  const { status, stdout, stderr } = run([]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(['masscan', 'masscand'].map((name) => readFileSync(join(home, '.local/bin', name), 'utf8')), ['one\n', 'two\n']);
  assert.match(stdout, /add it to your PATH/);
  assert.deepEqual(asked(), [], 'Claude Code is left alone');
  assert.deepEqual(readdirSync(dir).sort(), ['bin', 'home', 'repository'], 'the source and the build are gone');
});

test('with --claude it registers the server, with the networks and the rate it was given', () => {
  const { home, run, asked } = stage('claude');
  const prefix = join(home, 'elsewhere');
  const { status, stdout, stderr } = run(['--claude', '--allow', '10.20.0.0/24', '--allow', '10.20.9.1-10.20.9.4', '--max-rate', '500', '--prefix', prefix, '--scope', 'project', '--ref', 'master'], { PATH: `${prefix}/bin${delimiter}${join(home, '../bin')}${delimiter}${traced}${delimiter}${clean}` });
  assert.equal(status, 0, stderr);
  assert.deepEqual(asked(), ['mcp remove --scope project masscan', `mcp add --scope project masscan -- ${prefix}/bin/masscand --mcp --mcp-transport=stdio --allow 10.20.0.0/24 --allow 10.20.9.1-10.20.9.4 --max-rate 500`]);
  assert.match(stdout, /Claude Code may scan: 10\.20\.0\.0\/24 10\.20\.9\.1-10\.20\.9\.4/);
  assert.doesNotMatch(stdout, /add it to your PATH/);
  assert.ok(asked()[1].endsWith(stdio({ allow: ['10.20.0.0/24', '10.20.9.1-10.20.9.4'], rate: 500 }).join(' ')), 'the script and the page register the same');
});

test('a prefix is registered as a whole path, and what masscan needs to send is named', () => {
  const { dir, run, asked } = stage('relative', { system: 'Darwin' });
  const { status, stdout, stderr } = run(['--claude', '--allow', '10.20.0.0/24', '--prefix', 'somewhere']);
  assert.equal(status, 0, stderr);
  const program = asked()[1].split(' -- ')[1].split(' ')[0];
  assert.equal(realpathSync(program), realpathSync(join(dir, 'somewhere/bin/masscand')));
  assert.ok(program.startsWith('/'), program);
  assert.match(stdout, /access to \/dev\/bpf\*/);
  assert.doesNotMatch(stdout, /setcap/);
});

test('the example session prints what the script prints', () => {
  const { home, run, commit, repository } = stage('session');
  const { shell, prints } = source().scenes[0].steps[0];
  const { status, stdout, stderr } = run(shell.split(' -s -- ')[1].split(' '), { MASSCAN_REF: commit });
  assert.equal(status, 0, stderr);
  assert.equal(stdout.replaceAll(`file://${repository}`, 'https://github.com/korczis/masscan').replaceAll(commit, '<commit>').replaceAll(home, '$HOME'), prints);
});

test('without a network it says that nothing can be transmitted, and it removes what it installed', () => {
  const { home, run, asked } = stage('gone');
  assert.match(run(['--claude']).stdout, /transmit nothing; name a network with --allow/);
  const { status, stdout } = run(['--uninstall']);
  assert.equal(status, 0);
  assert.match(stdout, /Claude Code had no entry/);
  assert.equal(asked().at(-1), 'mcp remove --scope user masscan');
  for (const name of ['masscan', 'masscand']) assert.ok(!existsSync(join(home, '.local/bin', name)));
});

test('another masscan on the PATH is named, with what makes the shell start the new one', () => {
  const { dir, home, bin, run } = stage('another');
  const [old, mine] = [join(dir, 'old'), join(home, '.local/bin')];
  tool(old, 'masscan', 'echo old');
  const says = (...dirs) => { const { status, stdout, stderr } = run([], { PATH: [...dirs, bin, traced, clean].join(delimiter) }); assert.equal(status, 0, stderr); return stdout; };
  const [first, look, path] = [`another masscan comes first on your PATH: ${old}/masscan`, 'hash -r', 'add it to your PATH'];
  for (const [dirs, holds, lacks] of [[[old], [first, path], [look]], [[old, mine], [first, path], [look]], [[mine, old], [`${old}/masscan`, look], [first, path]], [[mine], [], [first, look, path]]]) {
    const said = says(...dirs);
    for (const words of holds) assert.ok(said.includes(words), `${words}: ${said}`);
    for (const words of lacks) assert.ok(!said.includes(words), `${words}: ${said}`);
  }
});

test('it refuses what it cannot do before it changes anything', () => {
  const { home, run, bin } = stage('refusals');
  for (const [args, says] of [
    [['--allow', '10.0.0.0/8; reboot'], /--allow takes addresses/], [['--allow', '$(reboot)'], /--allow takes addresses/], [['--allow'], /--allow needs a value/], [['--max-rate', 'fast'], /takes a number/],
    [['--scope', 'world'], /local, project or user/], [['--now'], /unknown option --now/], [['--ref', 'nowhere'], /nowhere/],
  ]) {
    // In bash, which counts the lines, and in the sh of this system, which a reader has.
    for (const env of [{}, { PATH: `${bin}${delimiter}${clean}` }]) {
      const { status, stderr } = run(args, env);
      assert.notEqual(status, 0, args.join(' '));
      assert.match(stderr, says);
    }
  }
  // Only what every script needs, so that git, make, cc and cargo are missing.
  const bare = join(home, 'bare');
  mkdirSync(bare);
  for (const name of ['sh', 'cut']) execFileSync('ln', ['-s', execFileSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).trim(), join(bare, name)]);
  const lacking = spawnSync('/bin/sh', [join(root, 'scripts/install.sh'), '--claude'], { encoding: 'utf8', env: { HOME: home, PATH: bare } });
  assert.match(lacking.stderr, /missing: git make cc cargo claude\. .*Nothing was changed/);
  assert.ok(existsSync(bin));
  for (const [name, change, says] of [['old', { rust: '1.74.1' }, /cargo is 1\.74\.1, and 1\.90 is needed/], ['broken', { make: '\tfalse\n' }, /the build failed/], ['empty', { server: false }, /has no server to build/]]) {
    const other = stage(name, change);
    const { status, stderr } = other.run([]);
    assert.notEqual(status, 0);
    assert.match(stderr, says);
    assert.ok(!existsSync(join(other.home, '.local')), `${name} changed something`);
  }
  assert.equal(stage('newer', { rust: '2.0.0' }).run([]).status, 0);
  assert.ok(!existsSync(join(home, '.local')));
});

test('no line of the install script is left out', { skip: bash ? false : 'no bash 4.1 or newer, which can trace into a file' }, () => {
  const { lines: all, missed } = lines(trace, join(root, 'scripts/install.sh'));
  assert.deepEqual(missed, []);
  assert.ok(all > 50, `${all} lines are too few to be the script`);
});

test('each step of the tutorial answers what it says, as it is printed', () => {
  const steps = yaml(read('web/site/tutorial.yaml'));
  const env = { ...process.env, PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`, XDG_STATE_HOME: join(temporary, 'state') };
  let ran = 0;
  for (const { id, run, show, because, expect = [] } of steps) {
    if (!run) { assert.ok(show && because, `${id} is not run and does not say why`); continue; }
    const said = spawnSync('sh', ['-c', run], { encoding: 'utf8', env });
    for (const word of expect) assert.ok(`${said.stdout}${said.stderr}`.includes(word), `${id} does not answer ${word}: ${said.stdout}${said.stderr}`);
    ran += 1;
  }
  assert.ok(ran >= 4);
  const { text } = clients(usual, [])[0];
  assert.equal(steps.find((s) => s.id === 'connect').show.trim(), text.trim(), 'the tutorial and the page connect the same way');
});

test('the example session is what the programs answer, and it sends nothing', async () => {
  const recorded = JSON.parse(read('docs/generated/demo.json'));
  assert.deepEqual(await live(), recorded, 'record it again: node web/demo.mjs');
  const calls = source().scenes.flatMap((s) => s.steps).filter((s) => s.call);
  for (const { call, input } of calls) assert.ok(!/^scan\.(run|start|stream|resume)$/.test(call) || input.offline || input.range.every((r) => !usual.allow.includes(r)), `${call} may transmit`);
  const small = { title: 't', about: 'a', scenes: [{ title: 's', about: 'b', steps: [{ you: 'hi' }, { claude: 'yes' }, { shell: 'x', prints: 'p\n' }, { shell: 'y', run: true }, { call: 'a.b', show: ['c.d', 'e'] }, { call: 'a.b', input: { f: 1 } }] }] };
  const { scenes: [{ steps }] } = await record(small, { run: async () => 'ran\n', call: async () => ({ c: { d: 1 } }) });
  assert.deepEqual(steps.map((s) => s.text), ['hi', 'yes', 'x', 'p', 'y', 'ran', 'a.b()', '{\n  "d": 1,\n  "e": null\n}', 'a.b({"f":1})', '{\n  "c": {\n    "d": 1\n  }\n}']);
  assert.deepEqual(pick({ a: 1 }), { a: 1 });
});

test('the recorder writes what it recorded and refuses a recording that is old', () => {
  const file = join(temporary, 'demo.json');
  const play = (...args) => spawnSync(process.execPath, [join(root, 'web/demo.mjs'), '--file', file, ...args], { encoding: 'utf8' });
  assert.equal(play().status, 0);
  assert.equal(readFileSync(file, 'utf8'), read('docs/generated/demo.json'));
  assert.equal(play('--check').status, 0);
  writeFileSync(file, '{}\n');
  const old = play('--check');
  assert.equal(old.status, 1);
  assert.match(old.stderr, /not what the programs say now/);
});
