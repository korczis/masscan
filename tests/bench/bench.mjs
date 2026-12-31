// What the surfaces cost. Everything is measured on one machine over loopback, so no network
// latency is in any figure; `bare` is masscan itself, started from here without a server, and `floor`
// is an HTTP request that does nothing. node starts a process more slowly than masscand does, so
// `bare` is no part of the other times and is not subtracted from them. Nothing here transmits.
//
//   node tests/bench/bench.mjs [--quick]      writes docs/generated/benchmarks.json
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { Agent, request } from 'node:http';
import { arch, cpus, loadavg, totalmem, type } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { block, changes, findings, lines as tree, pageOf, perPort } from '../../web/src/tree.js';
import { graphql as asked } from '../../web/src/webmcp.js';
import { browser, masscand, offered, root, serve, until } from '../web/harness.mjs';

const quick = process.argv.includes('--quick');
const times = quick ? 5 : 100;
const masscan = join(root, 'bin/masscan');
const { tools } = JSON.parse(readFileSync(join(root, 'docs/generated/webmcp.json'), 'utf8'));
const tool = (id) => tools.find((t) => t.route.id === id);
const round = (n) => Number(n.toPrecision(3));
const summary = (ms) => {
  const s = [...ms].sort((a, b) => a - b);
  const at = (q) => round(s[Math.min(s.length - 1, Math.floor(q * s.length))]);
  return { n: s.length, p50: at(0.5), p95: at(0.95), max: at(1) };
};
async function measure(n, work) {
  for (let i = 0; i < Math.min(5, n); i += 1) await work(i);
  const ms = [];
  for (let i = 0; i < n; i += 1) {
    const start = performance.now();
    await work(i);
    ms.push(performance.now() - start);
  }
  return summary(ms);
}

const begun = performance.now();
const step = (name) => console.error(`bench: ${((performance.now() - begun) / 1000).toFixed(1).padStart(6)} s  ${name}`);

// Other work on the machine is in every figure, so the report says how much there was.
const load = [round(loadavg()[0])];
const agent = new Agent({ keepAlive: true, maxSockets: 64 });
function send(url, method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const text = body && JSON.stringify(body);
    const sent = request(url + path, { method, agent, headers: { ...(text && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) }), ...headers } }, (response) => {
      let size = 0;
      const parts = [];
      response.on('data', (d) => { size += d.length; parts.push(d); });
      response.on('end', () => (response.statusCode < 400 ? resolve({ size, text: () => Buffer.concat(parts).toString() }) : reject(new Error(`${path}: ${Buffer.concat(parts)}`))));
    });
    sent.on('error', reject);
    sent.end(text);
  });
}
const http = (url, { route }, input) => {
  const rest = { ...input };
  const path = route.path.replace(/\{(.+?)\}/g, (_, k) => { const v = rest[k]; delete rest[k]; return v; });
  return route.method === 'POST' ? send(url, 'POST', path, rest) : send(url, route.method, `${path}?${new URLSearchParams(rest)}`);
};
const modern = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
const message = (name, input) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input, _meta: modern } });
const mcp = (url, { name }, input) => send(url, 'POST', '/mcp', message(name, input), {
  accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': name,
});
const graphql = (url, t, input) => send(url, 'POST', '/graphql', asked(t, input), t.route.mode === 'stream' ? { accept: 'text/event-stream' } : {});
const program = (file, args) => execFileSync(file, args, { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });

const server = await serve();
const chrome = await browser();
const page = await chrome.newPage();
await page.goto(server.url);
await offered(page, tools.length);
const child = spawn(masscand, ['--mcp', '--mcp-transport=stdio', '--masscan', masscan, '--state-dir', join(server.dir, 'stdio')], { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = [];
createInterface({ input: child.stdout }).on('line', (line) => waiting.shift()(JSON.parse(line)));
const stdio = ({ name }, input) => new Promise((resolve) => { waiting.push(resolve); child.stdin.write(`${JSON.stringify(message(name, input))}\n`); });

const result = { surfaces: {}, operations: {}, throughput: [], stream: {}, scan: {}, size: {} };

/** The page times its own calls, so the test driver's round trips are not in the figure. */
const webmcp = (name, inputs) => page.evaluate(async ([n, all]) => {
  const found = (await document.modelContext.getTools()).find((t) => t.name === n);
  const ms = [];
  for (const input of all) {
    const start = performance.now();
    await document.modelContext.executeTool(found, input);
    ms.push(performance.now() - start);
  }
  return ms;
}, [name, inputs]);

// One question on every surface: a read the server answers alone, and one masscan has to answer.
const targets = { range: ['10.0.0.0/16'], exclude: ['10.0.3.0/24'] };
for (const [id, input] of [['system.status', {}], ['targets.cidr', targets]]) {
  const typed = id.split('.');
  const args = Object.entries(input).flatMap(([k, v]) => [`--${k}`, v[0]]);
  result.surfaces[id] = {
    http: await measure(times, () => http(server.url, tool(id), input)),
    graphql: await measure(times, () => graphql(server.url, tool(id), input)),
    mcp: await measure(times, () => mcp(server.url, tool(id), input)),
    'mcp-stdio': await measure(times, () => stdio(tool(id), input)),
    webmcp: summary((await webmcp(tool(id).name, Array(times + 5).fill(input))).slice(5)),
    'cli-server': await measure(times, () => program(masscand, [...typed, '--server', server.url, ...args])),
    'cli-local': await measure(times, () => program(masscand, [...typed, '--masscan', masscan, '--state-dir', join(server.dir, 'cli'), ...args])),
  };
}
step('every surface');
result.floor = await measure(times, () => send(server.url, 'GET', '/healthz'));
result.bare = await measure(times, () => program(masscan, ['10.0.0.0/16', '--exclude', '10.0.3.0/24', '--echo-cidr']));

// Every operation on every surface a program calls, with the contract's own example. None is left
// out: one that uses something up is given a fresh one each time, made before the clock starts.
const offline = { range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0, 'output-format': 'binary' };
const json = async (id, input) => JSON.parse((await http(server.url, tool(id), input)).text());
const finished = async () => (await json('scan.run', offline)).job.id;
/** A scan masscan paused when it was cancelled, which is what can be resumed. */
async function paused() {
  const { id } = await json('scan.start', { ...offline, range: ['10.0.0.0/16'], rate: 100 });
  await until('the scan to resume sends', async () => (await json('jobs.get', { job: id })).progress.sent);
  await json('jobs.cancel', { job: id });
  await until('the cancelled scan can be resumed', async () => (await json('jobs.get', { job: id })).resumable);
  return id;
}
const running = async () => (await json('scan.start', { ...offline, wait: 30 })).id;
/** Ends what a measurement left running. The next one would wait behind it for its turn. */
async function settle() {
  const left = async () => (await json('jobs.list', { limit: 500 })).jobs.filter((j) => ['queued', 'running'].includes(j.state));
  for (const job of await left()) await json('jobs.cancel', { job: job.id });
  await until('every job has ended', async () => !(await left()).length);
}
const kept = await finished();
const fresh = { 'jobs.delete': finished, 'jobs.cancel': running, 'scan.resume': paused };
const slow = { 'system.selftest': 1, 'system.benchmark': 1, 'scan.resume': 3, 'jobs.cancel': 5, 'scan.run': 10, 'scan.start': 10, 'scan.stream': 10, 'jobs.delete': 10 };
const callers = { http, mcp, graphql };
for (const t of tools) {
  const { id } = t.route;
  const n = quick ? 1 : slow[id] ?? Math.ceil(times / 2);
  const given = async () => {
    const input = { ...t.inputSchema.examples[0] };
    if (t.inputSchema.required?.includes('job')) input.job = fresh[id] ? await fresh[id]() : kept;
    return input;
  };
  const inputs = async () => { const all = []; for (let i = 0; i < n; i += 1) all.push(await given()); return all; };
  const costs = {};
  let refused = null;
  for (const [surface, ask] of Object.entries(callers)) {
    const ms = [];
    for (const input of await inputs()) {
      const start = performance.now();
      try { await ask(server.url, t, input); } catch (error) { refused = JSON.parse(error.message.slice(error.message.indexOf('{'))).error.code; }
      ms.push(performance.now() - start);
    }
    costs[surface] = summary(ms);
    await settle();
  }
  costs.webmcp = summary(await webmcp(t.name, await inputs()));
  // What transmits is refused here, since the server allows no network; the figure is the refusal's.
  result.operations[id] = { ...costs, ...(refused ? { refused } : {}) };
  await settle();
  step(id);
}

// Requests side by side.
for (const id of ['system.status', 'targets.cidr']) {
  for (const clients of [1, 4, 16, 64]) {
    const until = performance.now() + (quick ? 200 : 3000);
    const start = performance.now();
    let done = 0;
    await Promise.all(Array.from({ length: clients }, async () => {
      while (performance.now() < until) { await http(server.url, tool(id), id === 'targets.cidr' ? targets : {}); done += 1; }
    }));
    result.throughput.push({ operation: id, clients, 'per-second': Math.round(done / ((performance.now() - start) / 1000)) });
  }
}

step('throughput');

// Scans: the same offline scan by masscan alone and through a job, at a rate masscan can hold.
const scan = { range: ['10.0.0.0/18'], ports: '80,443', rate: 100000, wait: 0, offline: true };
const n = quick ? 1 : 5;
const alone = await measure(n, () => program(masscan, ['10.0.0.0/18', '-p80,443', '--rate', '100000', '--wait', '0', '--offline']));
const through = { ...scan };
const guarded = await serve('--max-rate', '100000');
const job2 = await measure(n, () => http(guarded.url, tool('scan.run'), through));
result.scan = { probes: 32768, rate: 100000, masscan: alone, job: job2 };
await guarded.stop();
step('scans');

// The service itself: from its start until it answers, what its one-shot switches cost, and its stop.
const settings = ['--api', '--mcp', '--webmcp', '--masscan', masscan, '--state-dir', join(server.dir, 'service')];
const turns = quick ? 1 : 20;
async function lifecycle(busy) {
  const ms = { start: [], stop: [] };
  for (let i = 0; i < turns; i += 1) {
    const begun = performance.now();
    const one = await serve();
    await send(one.url, 'GET', '/readyz');
    ms.start.push(performance.now() - begun);
    if (busy) {
      const { id } = JSON.parse((await http(one.url, tool('scan.start'), { ...offline, range: ['10.0.0.0/16'], rate: 100 })).text());
      await until('the scan to stop sends', async () => JSON.parse((await http(one.url, tool('jobs.get'), { job: id })).text()).progress.sent);
    }
    const asked = performance.now();
    await one.stop();
    ms.stop.push(performance.now() - asked);
  }
  return { start: summary(ms.start), stop: summary(ms.stop) };
}
const [idle, busy] = [await lifecycle(false), await lifecycle(true)];
result.service = {
  ready: idle.start, stop: idle.stop, 'stop-during-a-scan': busy.stop,
  check: await measure(turns, () => program(masscand, [...settings, '--check-server-config'])),
  unit: await measure(turns, () => program(masscand, [...settings, '--systemd-unit=user'])),
};

step('the service');

// Records: a stand-in prints them as fast as a shell can copy a file, so this is the server's own
// pace and no scan's result.
const count = quick ? 2000 : 50000;
const lines = Array.from({ length: count }, (_, i) => JSON.stringify({ ip: `10.0.${(i >> 8) & 255}.${i & 255}`, timestamp: '1700000000', port: 80, proto: 'tcp', rec_type: 'status', data: { status: 'open', reason: 'syn-ack', ttl: 64 } }));
writeFileSync(join(server.dir, 'lines'), `${lines.join('\n')}\n`);
const fixture = join(server.dir, 'fixture');
writeFileSync(fixture, `#!/bin/sh\nfor last; do :; done\ncase "$last" in\n--version) echo "Masscan version 0.0-fixture ( x )"; exit 1;;\n--echo) echo "range = 10.0.0.0/16"; echo "ports = 80"; echo "rate = 100"; echo "offline = true"; exit 0;;\n--echo-cidr) echo 10.0.0.0/16; exit 0;;\nesac\ncat ${join(server.dir, 'lines')}\n`);
chmodSync(fixture, 0o755);
const played = await serve('--masscan', fixture);
const start = performance.now();
const first = await new Promise((resolve, reject) => {
  const text = JSON.stringify({ range: ['10.0.0.0/16'], ports: '80', offline: true });
  const sent = request(`${played.url}/api/v1/scans/stream`, { method: 'POST', headers: { 'content-type': 'application/json' } }, (response) => {
    let begun;
    let seen = 0;
    let held = '';
    response.setEncoding('utf8');
    response.on('data', (d) => {
      begun ??= performance.now() - start;
      const frames = (held + d).split('\n\n');
      held = frames.pop();
      seen += frames.filter((f) => f.includes('\nevent: record\n')).length;
    });
    response.on('end', () => resolve({ 'first-event-ms': round(begun), seconds: round((performance.now() - start) / 1000), records: seen }));
  });
  sent.on('error', reject);
  sent.end(text);
});
result.stream = { fixture: true, sent: count, ...first, 'per-second': Math.round(first.records / first.seconds) };
await played.stop();
step('records');

// What the page does with a large scan, without the drawing: a hundred thousand records of ten thousand
// addresses in forty blocks.
const records = Array.from({ length: quick ? 5000 : 100_000 }, (_, i) => ({ ip: `10.0.${Math.floor((i % 10_000) / 250)}.${(i % 250) + 1}`, port: 1 + Math.floor(i / 10_000), proto: 'tcp', time: 1700000000 + i, status: 'open', reason: 'syn-ack', ttl: 64 }));
const taken = () => { const { hosts, add } = findings(); records.forEach(add); return [...hosts.values()]; };
const hosts = taken();
const [old, now] = [{ hosts: hosts.slice(1), ports: '1-100' }, { hosts, ports: '1-100' }];
result.tree = {
  records: records.length, addresses: hosts.length,
  findings: await measure(turns, taken), ports: await measure(turns, () => perPort(hosts)), changes: await measure(turns, () => changes(old, now)),
  page: await measure(turns, () => pageOf(tree([...Map.groupBy(hosts, (x) => block(x.ip))], () => true), hosts.length)),
};
step('the tree');

const pid = execFileSync('pgrep', ['-f', join(server.dir, 'state')], { encoding: 'utf8' }).trim().split('\n')[0];
result.size = {
  'masscand-bytes': statSync(masscand).size, 'masscan-bytes': statSync(masscan).size,
  'resident-bytes': Number(execFileSync('ps', ['-o', 'rss=', '-p', pid], { encoding: 'utf8' })) * 1024,
  'tools-list-bytes': (await send(server.url, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })).size,
  'first-load-bytes': await page.evaluate(() => performance.getEntriesByType('resource').reduce((sum, r) => sum + r.encodedBodySize, 0)),
};
child.kill();
await chrome.close();
await server.stop();

const machine = { cpu: cpus()[0].model, cores: cpus().length, 'memory-gib': Math.round(totalmem() / 2 ** 30), os: `${type()} ${arch()}`, 'load-before-and-after': [...load, round(loadavg()[0])] };
const versions = { masscand: program(masscand, ['help']).toString().includes('masscand') ? JSON.parse(readFileSync(join(root, 'docs/generated/openapi.json'), 'utf8')).info.version : '', node: process.version, chrome: chrome.version() };
const report = { measured: new Date().toISOString().slice(0, 10), unit: 'milliseconds unless named otherwise', machine, versions, repeats: times, ...result };
if (quick) console.log(JSON.stringify(report, null, 2));
else { writeFileSync(join(root, 'docs/generated/benchmarks.json'), `${JSON.stringify(report, null, 2)}\n`); console.log('bench: docs/generated/benchmarks.json written'); }
