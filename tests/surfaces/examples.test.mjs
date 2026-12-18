// Every file in examples/surfaces runs as it is written, against a server of its own, and says
// what the documentation promises.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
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
  '07-webmcp.mjs': [/tool: 'masscan_scan_stream', state: 'succeeded'/],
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

after(() => save('examples.json', { examples: files.length }));
