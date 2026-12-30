// The site and the Markdown as a reader meets them. Every command they show is run as it is shown, in
// a place where nothing was prepared that the page does not say: an older masscan is on the PATH too,
// another program has port 8642, and no server runs until the page's own command starts one. A command
// that is not run here stands in shown.yaml with the reason, or with the suite that runs it.
//
//   node web/site/build.mjs && SITE=web/public node --test tests/web/reader.test.mjs
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join, relative } from 'node:path';
import { after, before, test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { load, root } from './harness.mjs';

const site = join(root, process.env.SITE ?? 'web/public');
const usual = '127.0.0.1:8642';
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const { tools } = json('docs/generated/webmcp.json');
const allowed = load('js-yaml').load(readFileSync(join(root, 'tests/web/shown.yaml'), 'utf8'));

// What is shown --------------------------------------------------------------------------------------

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", '#x2F': '/', '#96': '`' };
const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&(#?\w+);/g, (all, name) => entities[name] ?? all);
const starts = /^(?:curl|masscand?|bin\/masscand?|claude|make|sudo|git|yarn|node|npx|sh|cargo|systemctl|journalctl|openssl|umask|mkdir|export|[A-Z_]+=\S* \w)\b/;

/** Whether a text ends inside a quote, as the shell reads it, so that its command goes on. */
function quoted(text) {
  let open = '';
  for (let i = 0; i < text.length; i += 1) {
    if (open !== "'" && text[i] === '\\') i += 1;
    else if (open) { if (text[i] === open) open = ''; }
    else if (text[i] === "'" || text[i] === '"') open = text[i];
    else if (text[i] === '#' && /^$|\s/.test(text[i - 1] ?? '')) i = text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i);
  }
  return Boolean(open);
}

/** The commands of a block: one a line, unless a line or a quote goes on. Comments are for the reader. */
export function commands(text) {
  const all = [];
  let open = '';
  for (const line of text.split('\n')) {
    open += line;
    if (line.endsWith('\\') || quoted(open)) { open += '\n'; continue; }
    const command = (open.includes('\n') ? open.replace(/(?<=['"\w])\s+#\s[^\n'"]*$/, '') : open.replace(/\s+#\s.*$/, '')).trim();
    if (command && !command.startsWith('#')) all.push(command);
    open = '';
  }
  if (open) throw new Error(`a command never ends: ${open.trim()}`);
  return all;
}

const pages = readdirSync(site, { recursive: true }).filter((file) => file.endsWith('index.html')).sort()
  .map((file) => ({ where: `/${file.replace(/index\.html$/, '')}`, html: readFileSync(join(site, file), 'utf8') }));
const onPages = pages.flatMap(({ where, html }) => [...html.matchAll(/<pre[^>]*>([^]*?)<\/pre>/g)].map(([, inner]) => plain(inner).trim())
  .filter((text) => starts.test(text)).map((text) => ({ where, text })));
const markdown = ['README.md', 'docs/masscan.md', ...readdirSync(join(root, 'docs/surfaces')).map((file) => `docs/surfaces/${file}`), ...readdirSync(join(root, 'examples')).map((dir) => `examples/${dir}/README.md`)]
  .filter((file) => file.endsWith('.md') && existsSync(join(root, file)));
const inMarkdown = markdown.flatMap((where) => [...readFileSync(join(root, where), 'utf8').matchAll(/^```(?:sh|bash|shell)\n([^]*?)^```/gm)].map(([, text]) => ({ where, text: text.trim() })));

/** Each distinct command once, with the places that show it. */
const shown = new Map();
for (const { where, text } of [...onPages, ...inMarkdown]) {
  // An example file is a program of its own; tests/surfaces/examples.test.mjs runs each whole.
  if (/^set -eu$/m.test(text)) continue;
  for (const command of commands(text)) shown.set(command, [...(shown.get(command) ?? []), where]);
}
const reason = (command) => allowed.find(({ is, starts: from }) => (is ? command === is : command.startsWith(from)));

// Where it is run ------------------------------------------------------------------------------------

const temporary = mkdtempSync(join(tmpdir(), 'masscan-reader-'));
const dir = (name) => { const path = join(temporary, name); mkdirSync(path, { recursive: true }); return path; };
const [mine, old, toolbox, home, desk] = ['home/.local/bin', 'old', 'tools', 'home', 'desk'].map(dir);
const clean = process.env.PATH.split(delimiter).filter((path) => !existsSync(join(path, 'masscan')) && !existsSync(join(path, 'masscand'))).join(delimiter);
const env = { HOME: home, TMPDIR: temporary, XDG_STATE_HOME: join(home, 'state'), PATH: [mine, old, toolbox, clean].join(delimiter) };
const script = (path, text) => { writeFileSync(path, `#!/bin/sh\n${text}\n`); chmodSync(path, 0o755); };

/**
 * Why a command may not run here, or nothing. It fails closed: what is not known to send nothing and
 * to stay in this directory is refused, because a page may show a real scan and this test has no
 * network it was allowed to scan (rule project.no-probe-without-authorization).
 */
export function unsafe(command) {
  if (/\bsudo\b|\/etc\/|\/usr\//.test(command)) return 'changes the machine';
  const called = command.match(/\bmasscand?\b(?:\s+--call)?\s+(scan)\s+(\w+)/);
  if (called && called[2] !== 'plan' && !/--offline\b|"offline":\s*true/.test(command) && !command.includes('--server ')) return 'may transmit';
  if (/\bmasscan\s/.test(command) && !/--(?:call|api|mcp|webmcp|server-config)\b/.test(command) && !/\s(?:-sL|--echo|--offline|--readscan|--selftest|--version|--help)\b/.test(command)) return 'may transmit';
  return '';
}
const run = (command) => {
  command = command.replace(/^bin\/(masscand?) /, '$1 ');
  const why = unsafe(command);
  if (why) throw new Error(`not run, it ${why}: ${command}`);
  return spawnSync('sh', ['-c', command], { cwd: desk, env, encoding: 'utf8', timeout: 60000 });
};

let other;
let server;
let address;

/** Runs a command that starts the server, until it says where it serves. */
function serve(command) {
  // A server without --allow refuses to transmit, whatever it is asked; these are started, never asked.
  const why = unsafe(command);
  if (why) throw new Error(`not started, it ${why}: ${command}`);
  const child = spawn('sh', ['-c', `exec ${command}`], { cwd: desk, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => { child.kill(); reject(new Error(`${command} did not serve: ${said}`)); }, 20000);
    const hear = (text) => {
      said += text;
      const at = said.match(/serves http:\/\/(\S+)/);
      if (at) { clearTimeout(late); resolve({ address: at[1], stop: () => new Promise((ended) => { child.once('exit', ended); child.kill(); }) }); }
    };
    child.stdout.on('data', hear);
    child.stderr.on('data', hear);
    child.once('exit', (code) => { clearTimeout(late); reject(new Error(`${command} ended with ${code}: ${said}`)); });
  });
}

before(async () => {
  for (const name of ['masscan', 'masscand']) cpSync(join(root, 'bin', name), join(mine, name));
  script(join(old, 'masscan'), 'echo "CONF: unknown config option: ${1#--}=$2" >&2; exit 1');
  script(join(toolbox, 'sudo'), 'echo "sudo is not for a test" >&2; exit 1');
  script(join(toolbox, 'claude'), `echo "$*" >> "${join(temporary, 'claude.log')}"`);
  const make = [...shown.keys()].filter((line) => /^(?:umask 077; openssl rand|mkdir -p )/.test(line));
  for (const line of make) assert.equal(run(line).status, 0, line);
  // A file a page shows in a block of its own, under the name the command after it uses.
  for (const name of ['masscand.yaml']) cpSync(join(root, 'examples/surfaces', name), join(desk, name));
  // Somebody else's program has the port, as on the machine where this was first tried.
  other = createServer((request, response) => { response.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not found"}'); });
  await new Promise((resolve) => { other.once('error', resolve).listen(Number(usual.split(':')[1]), '127.0.0.1', resolve); });
});
after(async () => {
  await server?.stop();
  other?.close();
  rmSync(temporary, { recursive: true, force: true });
});

// The tests ------------------------------------------------------------------------------------------

test('a page that shows a request to the server shows first how to start it', () => {
  const missing = pages.filter(({ html }) => {
    const text = plain(html.replace(/<script[^]*?<\/script>/g, ''));
    const asks = text.search(new RegExp(`(?:curl[^\\n]*|--server )'?http://${usual.replaceAll('.', '\\.')}`));
    const begins = text.search(/masscand? --api\b/);
    return asks >= 0 && (begins < 0 || begins > asks);
  }).map(({ where }) => where);
  assert.deepEqual(missing, []);
});

test('a page shows commands as an installed masscan takes them, with nothing left to fill in', () => {
  const faults = [...shown].flatMap(([command, places]) => {
    const here = places.filter((where) => /^\/(?!(?:\w\w\/)?docs\/)/.test(where)); // in every language
    const wrong = [[/(?:^|\s)bin\/masscan/, 'needs a checkout'], [/[=\s](?:RANGE|PATH|NAME|PPS|BYTES|SECONDS|ADDRESS|URL|N)(?:\s|$)/, 'has a word to fill in'], [/=\w+\|\w+/, 'is a pipe when it is pasted']].filter(([form]) => form.test(command));
    return here.length ? wrong.map(([, why]) => `${here[0]}: ${command} ${why}`) : [];
  });
  assert.deepEqual(faults, []);
});

test('the port is taken: the server says so and what to do, and that works', async () => {
  const refused = run('masscand --api --mcp --webmcp');
  assert.equal(refused.status, 5, refused.stdout + refused.stderr);
  assert.match(refused.stdout + refused.stderr, /this one is free: --listen 127\.0\.0\.1:\d+/);
  server = await serve('masscand --api --mcp --webmcp --listen 127.0.0.1:0');
  ({ address } = server);
  assert.notEqual(address, usual);
});

/** A job for a command that needs one, in the state it needs. */
function job(id) {
  const ask = (path, body) => JSON.parse(run(`curl -sS -X POST http://${address}/api/v1${path} -H 'content-type: application/json' -d '${JSON.stringify(body)}'`).stdout);
  const quick = { range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0, 'output-format': 'binary' };
  return id === 'jobs.cancel' ? ask('/scans', { ...quick, wait: 30 }).id : ask('/scans/run', quick).job.id;
}

/** A masscan that finds no Lua library cannot be asked about a script, as in the parity suite. */
const lacks = (command, code) => code === 'prerequisite_missing' && command.includes('"script":');

/** Whether a command gives this very input, however its JSON is laid out. */
const gives = (command, input) => { const [, json] = command.match(/--json '([^]*?)'(?: |$)/) ?? []; return json !== undefined && isDeepStrictEqual(JSON.parse(json), input); };

/** What the pages were seen to call, over HTTP and on the command line. */
const reached = new Set();
const unseen = (way) => tools.filter(({ route }) => !reached.has(`${route.id} ${way}`)).map(({ route }) => route.id);

/** The switches the start command of a page has beyond the usual ones: what its request needs. */
const beyond = (where) => plain(pages.find((page) => page.where === where)?.html ?? '').match(/masscand --api --mcp --webmcp --listen \S+ (--[^\n]+)/)?.[1];

test('each request a page shows is answered by the server, on every operation and option', async () => {
  const requests = [...shown.keys()].filter((command) => command.includes(`http://${usual}`) && !/--listen|^claude|^export/.test(command) && !reason(command));
  const { refused } = json('docs/generated/verified.json');
  const faults = [];
  for (const command of requests) {
    const tool = tools.find(({ route, name }) => command.startsWith(`${route.cli} `) || command.includes(`"${name}"`))
      ?? tools.find(({ route }) => new RegExp(`X ${route.method} '?http://[^/]+${route.path.replace(/\{.+?\}/g, '[^/?\']+')}['?\\s]`).test(`${command} `));
    const example = tool?.inputSchema.examples[0].job;
    const more = beyond(shown.get(command)[0]);
    const wider = more && await serve(`masscand --api --mcp --webmcp --listen 127.0.0.1:0 ${more} --state-dir "${mkdtempSync(join(temporary, 'state-'))}"`);
    const here = command.replaceAll(usual, wider?.address ?? address).replaceAll(example ?? '\0', example ? job(tool.route.id) : '');
    const { status, stdout: printed, stderr } = run(here.replace(/^(?:bin\/)?(masscand?) /, '$1 '));
    await wider?.stop();
    const file = here.match(/ > (\S+)$/)?.[1];
    const stdout = file && existsSync(join(desk, file)) ? readFileSync(join(desk, file), 'utf8') : printed;
    if (tool) reached.add(`${tool.route.id} ${command.startsWith('curl') ? 'http' : 'cli'}`);
    const code = (stdout + stderr).match(/"code":\s*"(\w+)"/)?.[1];
    const expected = (tool && refused.includes(`${tool.route.id}: ${code}`)) || lacks(command, code);
    if (!(stdout + stderr).trim() && tool?.route.id !== 'jobs.delete') faults.push(`${command}\n    says nothing, exit ${status}`);
    else if (code && !expected) faults.push(`${command}\n    ${code}: ${(stdout + stderr).slice(0, 300)}`);
    else if (status !== 0 && !expected) faults.push(`${command}\n    exit ${status}: ${(stdout + stderr).slice(0, 300)}`);
  }
  assert.deepEqual(faults, []);
  assert.ok([...shown.values()].some(([where]) => beyond(where)), 'no page has a request that needs more than the usual');
  assert.deepEqual(unseen('http'), [], 'shown on no page');
});

test('each command that starts a server starts one', async () => {
  const faults = [];
  for (const command of [...shown.keys()].filter((line) => /^(?:bin\/)?masscand? .*--(?:api|mcp|webmcp|server-config)\b/.test(line) && !line.includes('--server ') && !reason(line))) {
    const once = /--check-server-config|--systemd-unit|--mcp-transport[= ]stdio/.test(command);
    // A second server needs a place of its own, and here the port is taken.
    const here = `${command.replace(/^bin\//, '').replace(/ --listen[= ]\S+/, '')} --state-dir "${mkdtempSync(join(temporary, 'state-'))}"`;
    if (once) {
      const { status, stderr } = run(`${here} < /dev/null`);
      if (status !== 0) faults.push(`${command}\n    exit ${status}: ${stderr.slice(0, 300)}`);
    } else {
      await serve(`${here} --listen 127.0.0.1:0`).then((one) => one.stop(), (error) => faults.push(`${command}\n    ${error.message.slice(0, 400)}`));
    }
  }
  assert.deepEqual(faults, []);
});

test('each other masscan command runs as it is shown and sends nothing', async () => {
  // They need no server, so none runs: a command would ask the one that does, with its limits.
  await server?.stop();
  server = undefined;
  const { refused } = json('docs/generated/verified.json');
  const faults = [];
  for (const command of [...shown.keys()].filter((line) => /^(?:bin\/)?masscand? /.test(line) && !/--(?:api|mcp|webmcp|server-config)\b/.test(line) && !line.includes(usual) && !reason(line))) {
    const { status, stdout, stderr } = run(command.replace(/^bin\//, ''));
    // What the operator must allow first is refused in words, and its page shows that answer.
    // Only for the very input that was refused when the answer on that page was recorded.
    const tool = tools.find(({ route }) => command.startsWith(`${route.cli} `));
    if (tool) reached.add(`${tool.route.id} cli`);
    const code = (stdout + stderr).match(/"code":\s*"(\w+)"/)?.[1];
    const recorded = tool && refused.includes(`${tool.route.id}: ${code}`) && gives(command, tool.inputSchema.examples[0]);
    if (recorded || lacks(command, code)) continue;
    if (status !== 0 || !(stdout + stderr).trim()) faults.push(`${command}\n    exit ${status}: ${(stdout + stderr).slice(0, 300)}`);
  }
  assert.deepEqual(faults, []);
  assert.deepEqual(unseen('cli'), [], 'shown on no page');
});

test('a command that is not run here says why, and nothing is excused that nobody shows', () => {
  const runs = (line) => /^(?:bin\/)?masscand? |^(?:umask 077; openssl rand|mkdir -p )/.test(line) || (line.startsWith('curl ') && line.includes(`http://${usual}`));
  assert.deepEqual([...shown].filter(([line]) => !runs(line) && !reason(line)).map(([line, places]) => `${places[0]}: ${line}`), [], 'neither run nor explained');
  assert.deepEqual(allowed.filter(({ is, starts: from }) => ![...shown.keys()].some((line) => (is ? line === is : line.startsWith(from)))), [], 'excused and shown nowhere');
  for (const { because, by, ...rest } of allowed) {
    assert.ok(because?.length > 20, `${JSON.stringify(rest)} has no reason`);
    if (by) assert.ok(existsSync(join(root, by)), `${by} is no file`);
  }
});

test('nothing that may transmit or change the machine is run', () => {
  for (const line of ['masscan --call scan stream 10.20.0.0/24 -p80 --allow 10.20.0.0/24', 'masscand scan run 10.0.0.0/30 -p80', 'bin/masscan 10.0.0.0/24 -p80', 'masscan --api --systemd-unit=system | sudo tee /etc/x', 'sudo make install']) {
    assert.ok(unsafe(line), line);
    assert.throws(() => run(line), /^Error: not run/);
  }
  for (const line of ['masscan --call scan plan 10.20.0.0/24 -p80', 'masscan --call scan run 10.20.0.0/30 -p80 --offline --wait 0', 'masscan -sL 10.0.0.0/29', 'masscan --api --mcp --webmcp', 'masscan --call targets list 10.0.0.0/30 -p80']) assert.equal(unsafe(line), '', line);
});

test('the reader of this test sees what a page shows', () => {
  assert.ok(pages.length > 200 && shown.size > 250, `${pages.length} pages and ${shown.size} commands`);
  assert.throws(() => commands("masscan --echo\necho don't\nmasscan --version"), /never ends: echo don't/);
  assert.throws(() => commands('a \\'), /never ends/);
  assert.deepEqual(commands('# no\na \\\n  b   # why\n\nc'), ['a \\\n  b', 'c']);
  assert.deepEqual(commands("a '{\n  \"b\": 1\n}'\n# don't\nc \"it's\"  # isn't\nd"), ["a '{\n  \"b\": 1\n}'", 'c "it\'s"', 'd']);
  assert.equal(plain('<b>a</b> &lt;&#39;&amp;'), "a <'&");
  assert.equal(relative(root, site).startsWith('..'), false);
});
