// A real scan of a network you name, compared with what ordinary TCP connections find there.
//
//   LAN=192.0.2.0/24 node --test tests/lan/lan.test.mjs
//
// It transmits, so it has no default: without LAN every test is skipped. Scan only a network you
// are authorised to scan. LAN_PORTS, LAN_OPTIONS (a JSON object of scan options, for example the
// adapter) and LAN_FREE_IP (an address nobody uses, needed for banners) are optional. No address
// is written to the evidence.
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { load, save, serve } from '../web/harness.mjs';

const { LAN: range, LAN_PORTS: ports = '22,80,443,8080', LAN_FREE_IP: free } = process.env;
const skip = range ? false : 'LAN names no network';
// A host cannot hear its own probes, so its addresses are left out on both sides.
const own = Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4').map((a) => a.address);
const options = { ports, rate: 300, retries: 1, wait: 4, exclude: own, ...JSON.parse(process.env.LAN_OPTIONS ?? '{}') };

let server;
let addresses;
const ask = async (path, body) => (await fetch(server.url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const open = (records) => [...new Set(records.filter((r) => r.kind === 'status' && r.status === 'open').map((r) => `${r.ip}:${r.port}`))].sort();

/** The open ports as the operating system's own TCP sees them. */
async function connected() {
  const pairs = addresses.flatMap((ip) => ports.split(',').map((port) => [ip, Number(port)]));
  const found = [];
  await Promise.all(Array.from({ length: 64 }, async () => {
    for (let pair = pairs.pop(); pair; pair = pairs.pop()) {
      const [host, port] = pair;
      const answered = await new Promise((resolve) => {
        const socket = connect({ host, port, timeout: 1500 });
        socket.once('connect', () => resolve(true)).once('timeout', () => resolve(false)).once('error', () => resolve(false));
        socket.once('connect', () => socket.destroy()).once('timeout', () => socket.destroy());
      });
      if (answered) found.push(`${host}:${port}`);
    }
  }));
  return found.sort();
}

/** Devices come and go: what was open before and after must be found, and nothing that never was. */
function agrees(found, earlier, later) {
  const lasting = earlier.filter((p) => later.includes(p));
  const missed = lasting.filter((p) => !found.includes(p)).length;
  const invented = found.filter((p) => !earlier.includes(p) && !later.includes(p)).length;
  assert.ok(lasting.length > 0, 'nothing is open there, so the scan would prove nothing');
  assert.deepEqual({ missed, invented }, { missed: 0, invented: 0 });
  return lasting.length;
}

before(async () => {
  if (skip) return;
  server = await serve('--allow', range, '--max-rate', '500', '--max-packets', '20000');
  const listed = await ask('/api/v1/targets/list', { range: [range], ports: '1', exclude: own, limit: 4096 });
  addresses = listed.targets.map((t) => t.ip);
});
after(() => server?.stop());

test('a scan finds the ports that accept a connection, and no other', { skip }, async () => {
  const earlier = await connected();
  const { job, records, error } = await ask('/api/v1/scans/run', { range: [range], ...options });
  assert.equal(job?.state, 'succeeded', JSON.stringify(error ?? job?.reason));
  assert.equal(job.plan.transmits, true);
  const expected = agrees(open(records), earlier, await connected());
  save('lan.json', { network: process.env.LAN_IS ?? 'a local network', probes: job.progress.sent, found: open(records).length, expected, date: new Date().toISOString().slice(0, 10) });
});

test('a derived filter loses no answer, and one that fits nothing finds nothing', { skip }, async () => {
  const scan = { range: [range], ...options, 'adapter-port': ['61000'] };
  const derivable = Object.fromEntries(Object.entries(scan).filter(([name]) => name !== 'bpf'));
  const { expression, error } = await ask('/api/v1/bpf/derive', derivable);
  assert.ok(expression, JSON.stringify(error));
  const earlier = await connected();
  const { job, records } = await ask('/api/v1/scans/run', { ...scan, bpf: expression });
  assert.equal(job?.state, 'succeeded', job?.reason);
  agrees(open(records), earlier, await connected());
  const deaf = await ask('/api/v1/scans/run', { ...scan, bpf: 'arp or port 1' });
  assert.deepEqual([deaf.job?.state, open(deaf.records).length], ['succeeded', 0], deaf.job?.reason);
  const wrong = await ask('/api/v1/scans/run', { ...scan, bpf: 'tcp prot 80' });
  assert.equal(wrong.job?.state, 'failed', 'a filter that does not compile is not ignored');
  assert.match(wrong.job.reason, /bpf/);
});

test('an agent finds the same over MCP, record by record', { skip }, async () => {
  const sdk = (path) => import(pathToFileURL(load.resolve(`@modelcontextprotocol/sdk/${path}`)));
  const { Client } = await sdk('client/index.js');
  const { StreamableHTTPClientTransport } = await sdk('client/streamableHttp.js');
  const client = new Client({ name: 'lan', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', server.url)));
  const earlier = await connected();
  const heard = [];
  const { structuredContent, isError } = await client.callTool({ name: 'masscan_scan_stream', arguments: { range: [range], ...options } }, undefined,
    { timeout: 120_000, onprogress: ({ message }) => heard.push(JSON.parse(message)) });
  assert.ok(!isError, JSON.stringify(structuredContent));
  agrees(open(structuredContent.records), earlier, await connected());
  assert.deepEqual(open(heard.filter((e) => e.type === 'record').map((e) => e.data)), open(structuredContent.records));
  await client.close();
});

test('a banner comes from the service itself', { skip: skip || (free ? false : 'LAN_FREE_IP names no free address') }, async () => {
  const { records } = await ask('/api/v1/scans/run', { range: [range], ...options, banners: true, 'adapter-ip': [free], wait: 10 });
  assert.ok(records.some((r) => r.kind === 'banner' && r.banner));
});

test('nothing outside the scope is scanned, whoever asks', { skip }, async () => {
  for (const other of ['198.51.100.1', '0.0.0.0/0']) {
    const { error } = await ask('/api/v1/scans', { range: [other], ...options });
    assert.equal(error.code, 'scope_denied', other);
  }
  const { error } = await ask('/api/v1/scans', { range: [range], ...options, rate: 5000 });
  assert.match(error.message, /--max-rate/);
});
