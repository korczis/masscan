// The command every page shows, as a newcomer runs it: curl fetches the script, sh runs it, and it
// fetches the source and builds both programs for real. Then they are used, through the very command
// that was registered with Claude Code, and removed. tests/web/guide.test.mjs has the refusals, with
// a build that takes no time.
//
//   INSTALL=1 node --test tests/service/install.test.mjs                    this commit, served here
//   INSTALL=https://korczis.github.io/masscan/ node --test tests/service/install.test.mjs    the public site
//
// It compiles for minutes, so without INSTALL every test is skipped. It writes into a temporary
// directory only and transmits nothing. INSTALL_TIMES installs more than once, for the benchmark.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { arch, cpus, tmpdir, type } from 'node:os';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import { installer } from '../../web/site/installer.mjs';
import { root, save } from '../web/harness.mjs';

const { INSTALL, INSTALL_TIMES = '1' } = process.env;
const skip = INSTALL ? false : 'INSTALL is not set; this builds both programs from source';
const published = INSTALL?.startsWith('https://');
const temporary = mkdtempSync(join(tmpdir(), 'masscan-install-'));
const [prefix, work, tools, log] = ['prefix', 'work', 'tools', 'claude.log'].map((name) => join(temporary, name));
const program = (name) => join(prefix, 'bin', name);
const asked = () => readFileSync(log, 'utf8').trim().split('\n');
const env = {
  ...process.env, TMPDIR: work, XDG_STATE_HOME: join(temporary, 'state'), PATH: `${tools}${delimiter}${process.env.PATH}`,
  ...(published ? {} : { MASSCAN_REPOSITORY: `file://${root}` }),
};
// The published script has to find its repository and its commit by itself.
if (published) for (const name of ['MASSCAN_REPOSITORY', 'MASSCAN_REF']) delete env[name];

let site = INSTALL;
let commit;
let server;

/** Runs a line in sh, as it is printed. Not at once: the script may be served by this process. */
const shell = (line) => new Promise((resolve, reject) => {
  const child = spawn('sh', ['-c', line], { cwd: temporary, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const said = { stdout: '', stderr: '' };
  for (const name of Object.keys(said)) child[name].setEncoding('utf8').on('data', (text) => { said[name] += text; });
  child.on('error', reject).on('close', (status) => resolve({ status, ...said }));
});
const fetched = async (path) => {
  const answer = await fetch(`${site}${path}?at=${Date.now()}`);
  assert.equal(answer.status, 200, `${site}${path}`);
  return answer.text();
};

before(async () => {
  if (skip) return;
  for (const dir of [work, tools]) mkdirSync(dir);
  // Claude Code is the one thing not real: it would change the settings of whoever runs this.
  writeFileSync(join(tools, 'claude'), `#!/bin/sh\necho "$*" >> "${log}"\n`);
  chmodSync(join(tools, 'claude'), 0o755);
  if (published) { commit = (await fetched('revision.txt')).trim(); return; }
  commit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const script = installer(readFileSync(join(root, 'scripts/install.sh'), 'utf8'), commit);
  server = createServer((request, response) => {
    const here = request.url.split('?')[0] === '/install.sh';
    response.writeHead(here ? 200 : 404).end(here ? script : '');
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  site = `http://127.0.0.1:${server.address().port}/`;
});
after(() => { server?.close(); rmSync(temporary, { recursive: true, force: true }); });

test('the script that is served installs the commit of its site', { skip }, async () => {
  assert.match(await fetched('install.sh'), new RegExp(`^#!/bin/sh\n[^]*\\$\\{MASSCAN_REF:-${commit}\\}`));
});

test('the command every page shows builds and installs both programs', { skip }, async () => {
  const ms = [];
  for (let i = 0; i < Number(INSTALL_TIMES); i += 1) {
    rmSync(prefix, { recursive: true, force: true });
    const start = performance.now();
    const { status, stdout, stderr } = await shell(`curl -fsSL ${site}install.sh | sh -s -- --claude --allow 192.0.2.0/24 --max-rate 100 --prefix "${prefix}"`);
    ms.push(Math.round(performance.now() - start));
    assert.equal(status, 0, stdout + stderr);
    assert.ok(stdout.includes(`at ${commit}\n`), stdout);
    // A download that fails leaves sh with nothing to do, which it does with success.
    assert.deepEqual(readdirSync(join(prefix, 'bin')).sort(), ['masscan', 'masscand'], stderr);
    assert.deepEqual(readdirSync(work), [], 'the source and the build are gone');
  }
  save('install.json', { ms: ms.toSorted((a, b) => a - b)[Math.floor(ms.length / 2)], runs: ms, cores: cpus().length, os: `${type()} ${arch()}` });
});

test('a shell that used another masscan before starts the new one by its name', { skip }, async () => {
  // What a package left behind. The steps of the tutorial call masscan by its name alone.
  const old = join(temporary, 'old');
  mkdirSync(old);
  writeFileSync(join(old, 'masscan'), '#!/bin/sh\necho "an old masscan"\n');
  chmodSync(join(old, 'masscan'), 0o755);
  const aside = join(temporary, 'aside');
  const { status, stdout, stderr } = await shell(`PATH="${prefix}/bin:${old}:$PATH"; mv "${program('masscan')}" "${aside}"; masscan; mv "${aside}" "${program('masscan')}"; hash -r; masscan --call targets list 10.0.0.0/30 -p80,443 --seed 1 --limit 4`);
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^an old masscan\n/);
  assert.equal(JSON.parse(stdout.slice(stdout.indexOf('{'))).targets.length, 4);
});

test('both programs run from where they were installed', { skip }, async () => {
  assert.match((await shell(`"${program('masscan')}" --version`)).stdout, /Masscan version/);
  const { status, stdout, stderr } = await shell(`"${program('masscan')}" --call targets list 10.0.0.0/30 -p80,443 --limit 8`);
  assert.equal(status, 0, stderr);
  const { targets, truncated } = JSON.parse(stdout);
  assert.equal(new Set(targets.map(({ ip, port }) => `${ip}:${port}`)).size, 8);
  assert.equal(truncated, false);
});

test('Claude Code was given a command that starts a server and offers the tools', { skip }, async () => {
  const [, registered] = asked().at(-1).split(' -- ');
  assert.equal(registered, `${program('masscand')} --mcp --mcp-transport=stdio --allow 192.0.2.0/24 --max-rate 100`);
  const [file, ...args] = registered.split(' ');
  const child = spawn(file, args, { cwd: temporary, env, stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    const answers = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const ask = async (id, method, params) => {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      const answer = JSON.parse((await answers.next()).value);
      assert.equal(answer.id, id);
      assert.equal(answer.error, undefined, JSON.stringify(answer.error));
      return answer.result;
    };
    const { serverInfo } = await ask(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'install-test', version: '1' } });
    assert.ok(serverInfo.name);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const offered = (await ask(2, 'tools/list', {})).tools.map((tool) => tool.name);
    assert.ok(offered.length > 0);
    if (!published) assert.deepEqual(offered.toSorted(), JSON.parse(readFileSync(join(root, 'docs/generated/webmcp.json'), 'utf8')).tools.map((tool) => tool.name).toSorted());
  } finally {
    const ended = new Promise((resolve) => { child.once('exit', resolve); });
    child.stdin.end();
    child.kill();
    await ended;
  }
});

test('the same command with --uninstall takes it all back', { skip }, async () => {
  const { status, stderr } = await shell(`curl -fsSL ${site}install.sh | sh -s -- --uninstall --prefix "${prefix}"`);
  assert.equal(status, 0, stderr);
  for (const name of ['masscan', 'masscand']) assert.ok(!existsSync(program(name)), name);
  assert.equal(asked().at(-1), 'mcp remove --scope user masscan');
});
