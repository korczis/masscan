// A real scan: raw packets from an unprivileged server's masscan to three known open ports, on an
// internal Docker network that nothing can leave. `docker compose -f tests/lab/compose.yaml up`
// brings it up; this test never starts a scan anywhere else.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { load, root, save } from '../web/harness.mjs';

const url = 'http://127.0.0.1:18765';
const headers = { authorization: `Bearer ${readFileSync(join(root, 'tests/lab/token'), 'utf8').trim()}`, 'content-type': 'application/json' };
const ask = async (path, body) => (await fetch(url + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) })).json();
const wire = { adapter: ['eth0'], 'router-ip': ['172.30.77.1'], rate: 1000, wait: 3 };
const open = ['172.30.77.10:80', '172.30.77.10:8080', '172.30.77.11:80'];
const ports = (records) => records.filter((r) => r.kind === 'status' && r.status === 'open').map((r) => `${r.ip}:${r.port}`).sort();

test('the server is not privileged, and its only network is internal', () => {
  const inside = (...args) => execFileSync('docker', ['exec', 'masscan-lab-scanner-1', ...args], { encoding: 'utf8' });
  assert.match(inside('cat', '/proc/1/status'), /CapEff:\t0+\n/);
  assert.deepEqual(inside('ls', '/sys/class/net').trim().split('\n').sort(), ['eth0', 'lo']);
  assert.equal(execFileSync('docker', ['network', 'inspect', 'masscan-lab_lab', '--format', '{{.Internal}}'], { encoding: 'utf8' }).trim(), 'true');
});

test('a scan of the network finds the open ports, all of them and no other', async () => {
  const { job, records } = await ask('/api/v1/scans/run', { range: ['172.30.77.0/24'], ports: '9,80,8080', ...wire });
  assert.equal(job.state, 'succeeded', job.reason);
  assert.equal(job.plan.transmits, true);
  assert.deepEqual(ports(records), open);
  save('lab.json', { probes: job.progress.sent, found: ports(records).length, expected: open.length });
});

test('banners come from the services themselves', async () => {
  const { records } = await ask('/api/v1/scans/run', { range: ['172.30.77.10/31'], ports: '80,8080', banners: true, ...wire, 'adapter-ip': ['172.30.77.7'], wait: 8 });
  const titles = records.filter((r) => r.service === 'title').map((r) => r.banner).sort();
  assert.deepEqual(titles, ['lab target a', 'lab target b', 'second door']);
});

test('an agent finds the same over MCP, with progress', async () => {
  const sdk = (path) => import(pathToFileURL(load.resolve(`@modelcontextprotocol/sdk/${path}`)));
  const { Client } = await sdk('client/index.js');
  const { StreamableHTTPClientTransport } = await sdk('client/streamableHttp.js');
  const client = new Client({ name: 'lab', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', url), { requestInit: { headers: { authorization: headers.authorization } } }));
  const heard = [];
  const { structuredContent } = await client.callTool({ name: 'masscan_scan_stream', arguments: { range: ['172.30.77.10/31'], ports: '80,8080', ...wire } },
    undefined, { onprogress: ({ message }) => heard.push(JSON.parse(message).type) });
  assert.deepEqual(ports(structuredContent.records), open);
  assert.equal(heard.filter((k) => k === 'record').length, open.length);
  await client.close();
});

test('nothing outside the scope is scanned, whoever asks', async () => {
  for (const range of ['198.51.100.1', '172.30.77.0/23', '0.0.0.0/0']) {
    const { error } = await ask('/api/v1/scans', { range: [range], ports: '80', ...wire });
    assert.equal(error.code, 'scope_denied', range);
  }
  const { error } = await ask('/api/v1/scans', { range: ['172.30.77.10'], ports: '80', ...wire, rate: 5000 });
  assert.match(error.message, /--max-rate/);
});

test('a script runs where there is a Lua library', async () => {
  const { job, records } = await ask('/api/v1/scans/run', { range: ['172.30.77.11'], ports: '80', ...wire, script: '-- nothing' });
  assert.equal(job?.state, 'succeeded', JSON.stringify(job));
  assert.deepEqual(ports(records), ['172.30.77.11:80']);
});
