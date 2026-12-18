// masscan as a real systemd service: installed for the machine, then for a user, started, asked,
// stopped in the middle of a scan, killed, restarted and removed.
//
//   SYSTEMD=1 node --test tests/service/systemd.test.mjs
//
// It installs into /usr and /etc, starts services and needs sudo without a password, so without
// SYSTEMD every test is skipped. Run it on a machine made for it, such as a CI runner. LAN names a
// network that may be scanned (see tests/lan/lan.test.mjs) and LAN_OPEN one port that is open there
// as ADDRESS:PORT; LAN_OPTIONS are further options of that scan.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { root, save } from '../web/harness.mjs';

const skip = process.env.SYSTEMD ? false : 'SYSTEMD is not set; this installs and removes services';
const { LAN: range, LAN_OPEN: open } = process.env;
const url = 'http://127.0.0.1:8080';
const token = 'a-token-only-the-service-and-this-test-know';
const { uid, username } = userInfo();
const env = { ...process.env, XDG_RUNTIME_DIR: `/run/user/${uid}` };

/** Runs a program; what it wrote, or an error that holds it. */
function run(...words) {
  const { status, stdout, stderr } = spawnSync(words[0], words.slice(1), { cwd: root, env, encoding: 'utf8' });
  assert.equal(status, 0, `${words.join(' ')}\n${stdout}${stderr}`);
  return stdout;
}
const says = (...words) => spawnSync(words[0], words.slice(1), { env, encoding: 'utf8' }).stdout.trim();
const system = (...words) => run('sudo', 'systemctl', ...words);
const user = (...words) => run('systemctl', '--user', ...words);
const property = (ctl, name) => ctl('show', 'masscan.service', '--value', '--property', name).trim();
// The programs are already built; -o keeps make from building them a second time.
const make = (...words) => run('make', '-o', 'bin/masscan', '-o', 'surfaces', ...words);

const ask = async (path, body, auth = token) => {
  const headers = { ...(body && { 'content-type': 'application/json' }), ...(auth && { authorization: `Bearer ${auth}` }) };
  const response = await fetch(url + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
};
async function until(what, check) {
  const end = performance.now() + 30_000;
  for (;;) {
    const found = await Promise.resolve().then(check).catch(() => false);
    if (found) return found;
    assert.ok(performance.now() < end, `still not after 30 seconds: ${what}`);
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
}
/** The processes of the account, masscan among them. */
const processes = () => says('ps', '-o', 'comm=', '-u', 'masscand').split('\n').filter(Boolean);
const timed = (work) => { const start = performance.now(); work(); return Math.round(performance.now() - start); };
const slow = { range: ['192.0.2.0/24'], ports: '80', offline: true, rate: 1, wait: 0 };
const facts = {};

after(() => {
  if (skip) return;
  // Whatever failed above, the machine is left without the services.
  for (const words of [['sudo', 'systemctl', 'disable', '--now', 'masscan.service'], ['systemctl', '--user', 'disable', '--now', 'masscan.service']]) spawnSync(words[0], words.slice(1), { env });
});

test('installing for the machine checks everything and starts nothing', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'masscan-token-'));
  writeFileSync(join(dir, 'token'), token, { mode: 0o600 });
  run('sudo', 'install', '-D', '-o', 'root', '-m', '600', join(dir, 'token'), '/etc/masscan/token');
  const service = `--api --mcp --webmcp --token-file /etc/masscan/token${range ? ` --allow ${range}` : ''}`;
  const refused = spawnSync('sudo', ['sh', 'scripts/service.sh', 'install', 'system', '--api', '--max-jobs', 'many'], { cwd: root, encoding: 'utf8' });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /max-jobs/);
  assert.equal(says('systemctl', 'show', 'masscan.service', '--value', '--property', 'LoadState'), 'not-found', 'refused settings install no unit');

  const said = run('sudo', 'make', '-o', 'bin/masscan', '-o', 'surfaces', 'install', 'install-surfaces', 'install-service', `SERVICE=${service}`);
  assert.match(said, /installed \/etc\/systemd\/system\/masscan\.service/);
  assert.match(said, /start it: {2}systemctl enable --now masscan\.service/);
  assert.equal(says('systemctl', 'is-active', 'masscan.service'), 'inactive');
  assert.equal(says('systemctl', 'is-enabled', 'masscan.service'), 'disabled');
  const unit = readFileSync('/etc/systemd/system/masscan.service', 'utf8');
  assert.ok(!unit.includes(token), 'the unit names the file of the token and not the token');
  assert.throws(() => execFileSync('/usr/libexec/masscan/masscan', ['--version']), { code: 'EACCES' }, 'only the service may run the masscan that may send');
  facts.systemd = Number(says('systemctl', '--version').match(/\d+/)[0]);
});

test('it is active when it answers, under an account without any right', { skip }, async () => {
  facts['start-ms'] = timed(() => system('enable', '--now', 'masscan.service'));
  // No waiting here: systemctl returns when the service said it is ready.
  const { status, body } = await ask('/readyz', undefined, null);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.surfaces, ['api', 'mcp', 'webmcp']);
  assert.deepEqual(body.scans, { masscan: true, 'raw-packets': true });
  assert.equal((await ask('/api/v1/jobs', undefined, null)).status, 401);
  assert.equal((await ask('/api/v1/jobs')).status, 200);
  const pid = property(system, 'MainPID');
  const about = run('sudo', 'cat', `/proc/${pid}/status`);
  assert.match(about, /^Name:\tmasscand$/m, 'the process systemd watches is the server itself');
  assert.match(about, /^CapEff:\t0+$/m);
  assert.equal(says('ps', '-o', 'user=', '-p', pid), 'masscand');
  assert.ok(!run('sudo', 'cat', `/proc/${pid}/cmdline`).includes(token));
  assert.ok(!run('sudo', 'journalctl', '-u', 'masscan.service', '--no-pager').includes(token));
});

test('a scan through the service sends real packets', { skip: skip || (range && open ? false : 'LAN and LAN_OPEN name no network') }, async () => {
  const [ip, port] = open.split(':');
  const { body } = await ask('/api/v1/scans/run', { range: [range], ports: port, rate: 300, wait: 3, ...JSON.parse(process.env.LAN_OPTIONS ?? '{}') });
  assert.equal(body.job?.state, 'succeeded', JSON.stringify(body));
  assert.equal(body.job.plan.transmits, true);
  assert.ok(body.records.some((r) => r.ip === ip && r.port === Number(port) && r.status === 'open'), JSON.stringify(body.records));
  facts['scanned-for-real'] = true;
});

test('stopping ends the scan and keeps it; only a request resumes it', { skip }, async () => {
  const { body: job } = await ask('/api/v1/scans', slow);
  await until('the scan runs', async () => (await ask(`/api/v1/jobs/${job.id}`)).body.progress?.sent > 0);
  assert.ok(processes().includes('masscan'));
  facts['stop-ms'] = timed(() => system('stop', 'masscan.service'));
  assert.deepEqual(processes(), [], 'nothing outlives the service');
  assert.equal(property(system, 'Result'), 'success');
  assert.equal(property(system, 'ExecMainStatus'), '0');

  system('start', 'masscan.service');
  const { body: found } = await ask(`/api/v1/jobs/${job.id}`);
  assert.equal(found.state, 'interrupted');
  assert.ok(!processes().includes('masscan'), 'a start begins no scan');
  const { body: again } = await ask(`/api/v1/jobs/${job.id}/resume`, {});
  await until('the resumed scan runs', async () => (await ask(`/api/v1/jobs/${again.id}`)).body.state === 'running');
});

test('a killed service comes back, and its scan is gone and marked', { skip }, async () => {
  const before = property(system, 'MainPID');
  const { body: job } = await ask('/api/v1/scans', slow);
  await until('masscan runs', () => processes().includes('masscan'));
  run('sudo', 'kill', '-KILL', before);
  await until('another process serves', async () => !['0', before].includes(property(system, 'MainPID')) && (await ask('/readyz', undefined, null)).status === 200);
  assert.equal(property(system, 'NRestarts'), '1');
  assert.ok(!processes().includes('masscan'));
  assert.equal((await ask(`/api/v1/jobs/${job.id}`)).body.state, 'interrupted');
});

test('settings that are refused are not tried again and again', { skip }, async () => {
  run('sudo', 'mkdir', '-p', '/run/systemd/system/masscan.service.d');
  run('sudo', 'sh', '-c', 'printf "[Service]\\nExecStart=\\nExecStart=/usr/bin/masscand --api --listen nowhere\\n" > /run/systemd/system/masscan.service.d/wrong.conf');
  system('daemon-reload');
  assert.notEqual(spawnSync('sudo', ['systemctl', 'restart', 'masscan.service']).status, 0);
  assert.equal(property(system, 'ActiveState'), 'failed');
  assert.equal(property(system, 'ExecMainStatus'), '2');
  assert.equal(property(system, 'NRestarts'), '0');
  run('sudo', 'rm', '-r', '/run/systemd/system/masscan.service.d');
  system('daemon-reload');
});

test('removing it leaves the jobs', { skip }, () => {
  const jobs = () => run('sudo', 'ls', '/var/lib/masscand/jobs').trim().split('\n').length;
  const before = jobs();
  run('sudo', 'make', 'uninstall-service');
  assert.equal(says('systemctl', 'show', 'masscan.service', '--value', '--property', 'LoadState'), 'not-found');
  assert.notEqual(spawnSync('sudo', ['test', '-e', '/usr/libexec/masscan']).status, 0);
  assert.equal(jobs(), before);
  run('sudo', 'make', 'uninstall-service');
});

test('a user runs the same without any privilege, and is told what that means', { skip }, async () => {
  run('sudo', 'loginctl', 'enable-linger', username);
  await until('the user has a systemd', () => ['running', 'degraded'].includes(says('systemctl', '--user', 'is-system-running')));
  const said = make('install-service-user', 'SERVICE=--webmcp --api');
  assert.match(said, /start it: {2}systemctl --user enable --now masscan\.service/);
  user('enable', '--now', 'masscan.service');
  const { status, body } = await ask('/readyz', undefined, null);
  assert.equal(status, 200);
  assert.deepEqual(body.surfaces, ['api', 'webmcp']);
  assert.deepEqual(body.scans, { masscan: true, 'raw-packets': false }, 'ready, and honest about what it cannot do');
  assert.equal((await fetch(`${url}/mcp`, { method: 'POST' })).status, 404);

  const { body: job } = await ask('/api/v1/scans/run', { ...slow, range: ['192.0.2.0/30'], rate: 1000 });
  assert.equal(job.job.state, 'succeeded', 'what sends nothing works');
  user('restart', 'masscan.service');
  assert.equal((await ask(`/api/v1/jobs/${job.job.id}`)).body.state, 'succeeded', 'jobs survive a restart');
  make('uninstall-service-user');
  assert.equal(says('systemctl', '--user', 'show', 'masscan.service', '--value', '--property', 'LoadState'), 'not-found');
  facts.user = true;
  save('systemd.json', { ...facts, date: new Date().toISOString().slice(0, 10) });
});
