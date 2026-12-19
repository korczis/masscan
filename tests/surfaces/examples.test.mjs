// Every file in examples/surfaces runs as it is written, against a server of its own, and says
// what the documentation promises.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { examples, request } from '../../web/src/webmcp.js';
import { masscand, root, save, serve } from '../web/harness.mjs';

const run = promisify(execFile);
const files = readdirSync(join(root, 'examples/surfaces')).filter((f) => /^\d/.test(f)).sort();
let server;
let dir;
before(async () => {
  server = await serve();
  // As a reader would have them: copied out, with the two packages the README names installed.
  dir = join(server.dir, 'examples');
  mkdirSync(dir);
  cpSync(join(root, 'examples/surfaces'), dir, { recursive: true });
  symlinkSync(join(root, 'web/node_modules'), join(dir, 'node_modules'));
});
after(() => server?.stop());

const says = {
  '01-plan.sh': [/"addresses":"255"/, /"probes":"1020"|"probes":"510"/, /"admitted":false/],
  '02-command-line.sh': [/"proto": "udp"/, /"state": "succeeded"/],
  '03-job.py': [/^succeeded 8 probes$/m],
  '04-events.mjs': [/^1 state \{"state":"queued"/, /"state":"succeeded"/],
  '05-stream.mjs': [/^100 %$/m, /^succeeded 0 records$/m],
  '06-mcp.mjs': [/^\d+ tools$/m, /^\d+ probes, admitted$/m, /^progress \d+ state$/m, /^succeeded$/m],
  '07-webmcp.mjs': [/tool: 'masscan_scan_stream', events: [1-9]\d*, state: 'succeeded'/],
};

test('every example has an expectation', () => assert.deepEqual(Object.keys(says).sort(), files));

for (const file of files) {
  test(file, async () => {
    const env = { ...process.env, MASSCAND_URL: server.url, MASSCAND: masscand, PATH: `${join(root, 'bin')}:${process.env.PATH}`, XDG_STATE_HOME: join(server.dir, `home-${file}`) };
    const command = { sh: 'sh', py: 'python3', mjs: process.execPath }[file.split('.').pop()];
    const { stdout } = await run(command, [join(dir, file)], { env, cwd: dir, timeout: 90_000 });
    for (const line of says[file]) assert.match(stdout, line);
  });
}

test('masscand.yaml is in effect as it stands, and a word on the command line counts more', async () => {
  const asks = (...more) => run(masscand, ['--server-config', join(dir, 'masscand.yaml'), '--masscan', join(root, 'bin/masscan'), ...more, '--check-server-config']);
  const said = JSON.parse((await asks()).stdout);
  assert.deepEqual([said.valid, said.surfaces, said['job-defaults']], [true, ['api', 'mcp', 'webmcp'], { rate: 1000, retries: 1 }]);
  assert.deepEqual(said.settings['max-rate'], { value: 5000, from: 'file' });
  assert.equal(JSON.parse((await asks('--max-rate', '2000')).stdout).settings['max-rate'].value, 2000);
  // The file's own rate would then be refused with every scan, so the service does not start with it.
  await assert.rejects(asks('--max-rate', '7'), /job-defaults\/rate: above --max-rate/);
});

// The pages put a reader's values, or those of a shared address, into a command to copy.
test('a command copied from a page hands the shell one value, whatever the value says', async () => {
  const { tools } = JSON.parse(readFileSync(join(root, 'docs/generated/webmcp.json'), 'utf8'));
  const typed = 'x\'; touch ran; echo "$(touch ran)`touch ran`" \\';
  const commands = tools.flatMap((tool) => {
    const input = Object.fromEntries(Object.entries(tool.inputSchema.properties ?? {}).map(([name, { type }]) => [name, type === 'array' ? [typed] : typed]));
    const { url, body } = request(tool, input);
    const value = { HTTP: body ? JSON.stringify(JSON.parse(body), null, 2) : `http://127.0.0.1:1${url}`, 'Command line': JSON.stringify(input, null, 2) };
    return examples(tool, input, 'http://127.0.0.1:1').filter(([, language]) => language === 'sh').map(([name, , text]) => [text, value[name]]);
  });
  const empty = join(server.dir, 'shell');
  mkdirSync(empty);
  // In place of each program, the shell prints the last argument it would have handed over. A value
  // has lines, so a zero ends it.
  const stand = ['curl', 'masscan', 'masscand'].map((name) => `${name}() { for last; do :; done; printf '%s\\0' "$last"; }`);
  const { stdout } = await run('sh', ['-c', [...stand, ...commands.map(([text]) => text)].join('\n')], { cwd: empty, timeout: 60_000 });
  assert.deepEqual(stdout.split('\0').slice(0, -1), commands.map(([, value]) => value));
  assert.equal(commands.length, tools.length * 2);
  assert.deepEqual(readdirSync(empty), [], 'a value ran as a command');
});

after(() => save('examples.json', { examples: files.length }));
