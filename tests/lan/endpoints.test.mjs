// Every operation, and every parameter the OpenAPI document shows, does its real work over HTTP, MCP
// and WebMCP: real scans of a real host, judged by the packets on the wire and by the answers. A
// refusal is a failure here. What was sent is compared with the served /openapi.json at the end, so
// a parameter that gains no test stops the build.
//
//   LAN=192.0.2.0/24 LAN_FREE_IP=192.0.2.250 node --test tests/lan/endpoints.test.mjs
//   sh tests/net/namespaces.sh && . tests/net/env.sh && node --test tests/lan/endpoints.test.mjs
//
// It transmits, so it has no default. Against a network of your own it needs an open HTTP port and an
// address nobody uses; what asks for the services of tests/net/host.mjs is then skipped by name.
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { root, save, serve, until } from '../web/harness.mjs';
import { connect } from 'node:net';
import { execFileSync } from 'node:child_process';
import { listen, packets, decode, pcap } from '../net/wire.mjs';
import { doors, left, tool, tools } from '../surfaces/doors.mjs';
import { rhai } from '../web/packages.mjs';

const { LAN: range, LAN_FREE_IP: free, LAN_HOST: own } = process.env;
const skip = range && free ? false : 'LAN and LAN_FREE_IP name no network';
const given = JSON.parse(process.env.LAN_OPTIONS ?? '{}');
const main = ['http', 'mcp', 'webmcp'];
const b64 = (text) => Buffer.from(text).toString('base64');
const unique = (list) => [...new Set(list)];

let server;
let open;
let wire;
let redis;
let host;
let net;
let here;
const effects = {};

/** The first address of the network whose port 80 takes a connection. */
async function someone(candidates) {
  const tries = candidates.map((ip) => new Promise((resolve, reject) => {
    const socket = connect({ host: ip, port: 80, timeout: 2000 });
    const no = () => { socket.destroy(); reject(new Error(ip)); };
    socket.once('connect', () => { socket.destroy(); resolve(ip); }).once('timeout', no).once('error', no);
  }));
  return Promise.any(tries);
}

/** Enough of a Redis server for masscan to write to, and what it was told. */
async function fakeRedis(address) {
  const told = [];
  const sockets = new Set();
  const listener = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('data', (data) => {
      const text = String(data);
      told.push(text);
      const answers = { AUTH: '+OK\r\n', PING: '+PONG\r\n', SADD: ':1\r\n', QUIT: '+OK\r\n' };
      socket.write([...text.matchAll(/AUTH|PING|SADD|QUIT/g)].map(([word]) => answers[word]).join(''));
    });
  });
  await new Promise((resolve) => { listener.listen(0, address, resolve); });
  return { told, at: `${address}:${listener.address().port}`, stop: () => { sockets.forEach((s) => s.destroy()); listener.close(); } };
}

before(async () => {
  if (skip) return;
  const interfaces = Object.entries(networkInterfaces()).flatMap(([name, all]) => all.map((a) => ({ name, ...a })));
  server = await serve('--allow', range, '--allow', 'fd77::/64', '--allow-scripts', '--max-rate', '2000', '--max-jobs', '6', '--max-packets', '100000',
    '--handlers', join(root, 'handlers'), '--allow-handlers');
  const args = ['--allow', range, '--masscan', join(root, 'bin/masscan'), '--state-dir', join(server.dir, 'stdio')];
  open = await doors(server, { standard: args });
  const { targets } = await open.surfaces.http(tool('targets.list'), { range: [range], ports: '1', limit: 4096, exclude: interfaces.filter((a) => a.family === 'IPv4').map((a) => a.address) });
  host = own ?? await someone(targets.map((t) => t.ip));
  const near = (a) => a.family === 'IPv4' && a.address.split('.').slice(0, 3).join('.') === host.split('.').slice(0, 3).join('.');
  here = given.adapter ? interfaces.find((a) => a.name === given.adapter[0] && a.family === 'IPv4') : interfaces.find(near);
  net = { adapter: [here.name], ...given };
  [wire, redis] = await Promise.all([listen(here.name, host), fakeRedis(here.address)]);
});
after(async () => { const lost = await wire?.stop(); redis?.stop(); await open?.close(); await server?.stop(); if (wire) assert.equal(lost, 0, 'packets the capture lost'); });

let port = 20_000;
const another = () => { port += 1; return port; };

/**
 * One scan over one door, and everything that can be known of it. `own` names the packets of a scan
 * that has no source port; the others are told apart by it, so scans run side by side.
 */
async function scan(surface, input, kind) {
  const source = Number(input['adapter-port']?.[0] ?? another());
  const began = Date.now();
  const whole = { range: [host], ports: '80', rate: 200, wait: 2, retries: 0, ...net, 'adapter-port': [String(source)], ...input };
  for (const name of Object.keys(whole)) if (whole[name] === undefined) delete whole[name];
  const answer = await open.surfaces[surface](tool('scan.run'), whole);
  assert.ok(answer.job, JSON.stringify(answer.error));
  const ended = Date.now();
  await wire.caughtUp();
  const { events } = await open.surfaces.http(tool('jobs.events'), { job: answer.job.id, limit: 1000 });
  const during = wire.seen.filter((p) => p.time >= began - 5 && p.time <= ended + 5);
  return {
    ...answer, source, began, ended, log: events.filter((e) => e.type === 'log').map((e) => e.data.line).join('\n'),
    sent: during.filter((p) => (kind ? kind(p) : p.sport === source)),
    back: during.filter((p) => p.dport === source), arp: during.filter((p) => p.kind === 'arp'),
    file: async (name) => {
      const kept = await open.surfaces.http(tool('jobs.artifact'), { job: answer.job.id, name });
      assert.ok(!kept.error, JSON.stringify(kept.error));
      return Buffer.from(kept.content, kept.encoding === 'base64' ? 'base64' : 'utf8');
    },
  };
}

// What a scan asks; its own answers to an answer, such as a reset, are no probes.
const probes = (r) => r.sent.filter((p) => p.kind !== 'tcp' || p.flags === 'S');
const ports = (r) => probes(r).map((p) => p.dport);
const opened = (r) => unique(r.records.filter((x) => x.kind === 'status' && x.status === 'open').map((x) => x.port)).sort((a, b) => a - b);
const said = (r) => r.sent.filter((p) => p.payload?.length).map((p) => p.payload.toString('latin1')).join('');
const syn = (r) => r.sent.find((p) => p.flags === 'S');
const banners = (r) => r.records.filter((x) => x.kind === 'banner');
const http = { ports: '80', banners: true, 'adapter-ip': [free], wait: 5 };
const quietly = { ...http, ports: '9998' };
const tls = { ...http, ports: '443' };
const asks = (word) => (r) => assert.match(said(r), word);
const order = async (extra) => (await open.surfaces.http(tool('targets.list'), { range: [host], ports: '1-20', limit: 100, ...extra })).targets.map((t) => t.port);
const twenty = { ports: '1-20', seed: 7 };

/**
 * What each option does to a real scan: the input that shows it, and where it shows. `kind` picks the
 * packets of a scan without ports, `needs` is `host` where only tests/net/host.mjs can answer, and
 * `lua` where the machine needs that library.
 */
const shows = {
  range: { with: () => ({ range: [host] }), see: (r) => assert.deepEqual([unique(r.sent.map((p) => p.dst)), opened(r)], [[host], [80]]) },
  ports: { with: () => ({ ports: '80,81' }), see: (r) => assert.deepEqual(ports(r).sort(), [80, 81]) },
  'tcp-ports': { with: () => ({ ports: undefined, 'tcp-ports': '80,82' }), see: (r) => assert.deepEqual(ports(r).sort(), [80, 82]) },
  'udp-ports': { with: () => ({ ports: undefined, 'udp-ports': '9999' }), see: (r) => assert.deepEqual(r.sent.map((p) => [p.kind, p.dport]), [['udp', 9999]]) },
  oprotos: { with: () => ({ ports: undefined, oprotos: '47' }), kind: (p) => p.kind === 'proto 47' && p.dst === host, see: (r) => assert.deepEqual(r.sent.map((p) => p.length <= 60), [true]) },
  'top-ports': { with: () => ({ ports: undefined, 'top-ports': 5 }), see: (r) => assert.equal(unique(ports(r)).length, 5) },
  exclude: { with: () => ({ range: [host, free], exclude: [free] }), see: (r) => assert.deepEqual(probes(r).map((p) => p.dst), [host]) },
  'exclude-ports': { with: () => ({ ports: '80-82', 'exclude-ports': '81' }), see: (r) => assert.deepEqual(ports(r).sort(), [80, 82]) },
  includefile: { with: () => ({ range: undefined, includefile: `${host}\n${free}\n` }), see: (r) => assert.deepEqual(probes(r).map((p) => p.dst).sort(), [host, free].sort()) },
  excludefile: { with: () => ({ range: [host, free], excludefile: `${free}\n` }), see: (r) => assert.deepEqual(probes(r).map((p) => p.dst), [host]) },
  'scan-types': { with: () => ({ ports: '9999', 'scan-types': ['udp'] }), see: (r) => assert.deepEqual(r.sent.map((p) => p.kind), ['udp']) },
  ping: { with: () => ({ ping: true }), kind: (p) => p.kind === 'icmp' && p.type === 8 && p.dst === host, see: (r) => { assert.equal(r.sent.length, 1); assert.ok(r.records.some((x) => x.proto === 'icmp')); } },
  arpscan: { with: () => ({ ports: undefined, arpscan: true, 'router-ip': undefined, 'router-mac': ['02-00-00-00-00-77'] }), kind: (p) => p.kind === 'arp' && p.asks && p.dst === host, see: (r) => { assert.ok(r.sent.length > 0); assert.ok(r.records.some((x) => x.proto === 'arp' && x.status === 'up')); } },
  vuln: { with: () => ({ ports: undefined, vuln: 'ntp-monlist' }), kind: (p) => p.kind === 'udp' && p.dport === 123, see: (r) => assert.equal(r.sent[0].payload[3], 42) },
  heartbleed: { with: () => ({ ...tls, heartbleed: true }), needs: 'host', see: asks(/^\x16\x03[^]*\x00\x0f\x00\x01\x01/) },
  ticketbleed: { with: () => ({ ...tls, ticketbleed: true }), needs: 'host', see: asks(/^\x16\x03[^]*\x00\x23/) },
  rate: { with: () => ({ ports: '1-10', rate: 5 }), see: (r) => assert.ok(r.sent.at(-1).time - r.sent[0].time > 1000) },
  wait: { with: () => ({ wait: 3 }), see: (r) => assert.ok(r.ended - r.sent.at(-1).time > 2500) },
  retries: { with: () => ({ retries: 2 }), see: (r) => assert.equal(probes(r).length, 3) },
  seed: { with: () => twenty, see: async (r) => assert.deepEqual(ports(r), await order({ seed: 7 })) },
  shard: { with: () => ({ ...twenty, shard: '2/2' }), see: async (r) => assert.deepEqual(ports(r), (await order({ seed: 7 })).filter((_, i) => i % 2)) },
  'resume-index': { with: () => ({ ...twenty, 'resume-index': 5 }), see: async (r) => assert.deepEqual(ports(r), (await order({ seed: 7 })).slice(5)) },
  'resume-count': { with: () => ({ ...twenty, 'resume-count': 6 }), see: async (r) => assert.deepEqual(ports(r), (await order({ seed: 7 })).slice(0, 6)) },
  infinite: { with: () => ({ infinite: true, 'deadline-seconds': 2 }), see: (r) => { assert.equal(r.job.state, 'interrupted'); assert.ok(r.sent.length > 20); } },
  'blackrock-rounds': { with: () => ({ ...twenty, 'blackrock-rounds': 3 }), see: async (r) => { assert.notDeepEqual(ports(r), await order({ seed: 7 })); assert.equal(unique(ports(r)).length, 20); } },
  offline: { with: () => ({ offline: true }), see: (r) => { assert.equal(r.job.plan.transmits, false); assert.deepEqual(r.sent, []); } },
  'output-format': { with: () => ({ 'output-format': 'xml' }), see: async (r) => assert.match(String(await r.file('scan.xml')), new RegExp(`<nmaprun[^]*${host}`)) },
  'output-show': { with: () => ({ ports: '80,81', 'output-show': ['closed'] }), see: (r) => assert.deepEqual(r.records.map((x) => [x.port, x.status]).sort(), [[80, 'open'], [81, 'closed']]) },
  'output-noshow': { with: () => ({ ports: '80,81', 'output-show': ['open', 'closed'], 'output-noshow': ['open'] }), see: (r) => assert.deepEqual(r.records.map((x) => x.port), [81]) },
  'output-show-open': { with: () => ({ ports: '80,81', 'output-show-open': true }), see: (r) => assert.deepEqual(r.records.map((x) => x.port), [80]) },
  stylesheet: { with: () => ({ 'output-format': 'xml', stylesheet: 'https://example.org/look.xsl' }), see: async (r) => assert.match(String(await r.file('scan.xml')), /xml-stylesheet[^>]*example\.org\/look\.xsl/) },
  'no-stylesheet': { with: () => ({ 'output-format': 'xml', 'no-stylesheet': true }), see: async (r) => assert.doesNotMatch(String(await r.file('scan.xml')), /xml-stylesheet/) },
  webxml: { with: () => ({ 'output-format': 'xml', webxml: true }), see: async (r) => assert.match(String(await r.file('scan.xml')), /xml-stylesheet[^>]*nmap\.org/) },
  rotate: { with: () => ({ 'output-format': 'list', rotate: '1', wait: 3 }), see: (r) => assert.ok(r.job.artifacts.some((f) => /^\d{6}-\d{6}-scan\.list$/.test(f)), String(r.job.artifacts)) },
  'rotate-offset': { with: () => ({ 'output-format': 'list', rotate: '4', 'rotate-offset': '1', wait: 5 }), see: (r) => assert.ok(r.job.artifacts.some((f) => /^\d{6}-\d{6}-scan\.list$/.test(f)), String(r.job.artifacts)) },
  'rotate-size': { with: () => ({ 'output-format': 'list', ports: '80,100-140', 'output-show': ['open', 'closed'], 'rotate-size': '200' }), see: (r) => assert.ok(r.job.artifacts.filter((f) => /^scan-\d{5}\.list$/.test(f)).length > 1, String(r.job.artifacts)) },
  redis: { with: () => ({ redis: redis.at }), see: () => assert.ok(redis.told.some((t) => t.includes(`SADD\r\n$4\r\nhost\r\n$${host.length}\r\n${host}`)), String(redis.told)) },
  'redis-pwd': { with: () => ({ redis: redis.at, 'redis-pwd': 'a-word-for-a-test' }), see: () => assert.ok(redis.told.some((t) => t.includes('AUTH\r\n$17\r\na-word-for-a-test'))) },
  banners: { with: () => http, see: (r) => assert.ok(banners(r).some((x) => /HTTP\/1/.test(x.banner))) },
  nobanners: { with: () => ({ ...http, banners: undefined, nobanners: true }), see: (r) => { assert.deepEqual([banners(r), said(r)], [[], '']); assert.deepEqual(opened(r), [80]); } },
  rawudp: { with: () => ({ ports: 'U:9999', banners: true, rawudp: true }), needs: 'host', see: (r) => assert.ok(banners(r).some((x) => /answer of a test host/.test(x.banner)), JSON.stringify(r.records)) },
  'banner-types': { with: () => ({ ...http, ports: '22,80', 'banner-types': ['ssh'] }), needs: 'host', see: (r) => assert.deepEqual(unique(banners(r).map((x) => x.port)), [22]) },
  capture: { with: () => ({ ...http, capture: ['html'] }), needs: 'host', see: (r) => assert.ok(banners(r).some((x) => /<body>hello/.test(x.banner)), JSON.stringify(banners(r))) },
  nocapture: { with: () => ({ ...tls, nocapture: ['cert'] }), needs: 'host', see: (r) => { assert.ok(banners(r).length > 0); assert.ok(!banners(r).some((x) => x.service === 'X509')); } },
  'connection-timeout': { with: () => ({ ...quietly, 'connection-timeout': 2, hello: 'http' }), needs: 'host', see: (r) => { const end = r.sent.find((p) => /[FR]/.test(p.flags)); assert.ok(end && end.time - syn(r).time < 4500, JSON.stringify(r.sent.map((p) => [p.flags, p.time - r.began]))); } },
  hello: { with: () => ({ ...quietly, hello: 'ssl' }), needs: 'host', see: asks(/^\x16\x03/) },
  'hello-string': { with: () => ({ ...quietly, 'hello-string': [{ port: 9998, data: b64('from a string') }] }), needs: 'host', see: asks(/^from a string$/) },
  'hello-file': { with: () => ({ ...quietly, 'hello-file': [{ port: 9998, data: b64('from a file') }] }), needs: 'host', see: asks(/^from a file$/) },
  'hello-timeout': { with: () => ({ ...quietly, wait: 7, 'hello-timeout': 4, 'hello-string': [{ port: 9998, data: b64('late') }] }), needs: 'host', see: (r) => { const first = r.sent.find((p) => p.payload.length); assert.ok(first.time - syn(r).time > 3000, String(first.time - syn(r).time)); } },
  'http-method': { with: () => ({ ...http, 'http-method': 'HEAD' }), see: asks(/^HEAD \/ /) },
  'http-url': { with: () => ({ ...http, 'http-url': '/status' }), see: asks(/^GET \/status /) },
  'http-version': { with: () => ({ ...http, 'http-version': 'HTTP/1.1' }), see: asks(/^GET \/ HTTP\/1\.1\r\n/) },
  'http-host': { with: () => ({ ...http, 'http-host': 'example.org' }), see: asks(/\r\nHost: example\.org\r\n/) },
  'http-user-agent': { with: () => ({ ...http, 'http-user-agent': 'a test' }), see: asks(/\r\nUser-Agent: a test\r\n/) },
  'http-header': { with: () => ({ ...http, 'http-header': ['X-Test:yes'] }), see: asks(/\r\nX-Test: ?yes\r\n/) },
  'http-field-remove': { with: () => ({ ...http, 'http-field-remove': ['User-Agent'] }), see: (r) => { assert.match(said(r), /^GET /); assert.doesNotMatch(said(r), /User-Agent/); } },
  'http-cookie': { with: () => ({ ...http, 'http-cookie': ['a=b'] }), see: asks(/\r\nCookie: a=b\r\n/) },
  'http-payload': { with: () => ({ ...http, 'http-method': 'POST', 'http-payload': 'q=1' }), see: asks(/\r\n\r\nq=1$/) },
  ttl: { with: () => ({ ttl: 33 }), see: (r) => assert.equal(syn(r).ttl, 33) },
  badsum: { with: () => ({ badsum: true }), see: (r) => assert.deepEqual([syn(r).right, opened(r)], [false, []]) },
  'tcp-mss': { with: () => ({ 'tcp-mss': 1000 }), see: (r) => assert.equal(syn(r).options.mss, 1000) },
  'tcp-wscale': { with: () => ({ 'tcp-wscale': 5 }), see: (r) => assert.equal(syn(r).options.wscale, 5) },
  'tcp-tsecho': { with: () => ({ 'tcp-tsecho': true }), see: (r) => assert.equal(syn(r).options.tsecho, true) },
  'tcp-sackok': { with: () => ({ 'tcp-sackok': true }), see: (r) => assert.equal(syn(r).options.sackok, true) },
  noreset: { with: () => ({ 'adapter-ip': [free], noreset: true }), see: (r) => { assert.deepEqual(opened(r), [80]); assert.ok(!r.sent.some((p) => p.flags.includes('R'))); } },
  bpf: { with: () => ({ ports: '80,81', 'output-show': ['open', 'closed'], bpf: 'arp or tcp src port 81' }), see: (r) => { assert.deepEqual(ports(r).sort(), [80, 81]); assert.deepEqual(r.records.map((x) => x.port), [81]); } },
  adapter: { with: () => ({ adapter: [here.name] }), see: (r) => assert.equal(syn(r).from, here.mac.replaceAll(':', '-')) },
  'adapter-ip': { with: () => ({ 'adapter-ip': [free] }), see: (r) => { assert.equal(syn(r).src, free); assert.deepEqual(opened(r), [80]); } },
  'adapter-port': { with: () => ({ 'adapter-port': [String(another())] }), see: (r) => { assert.equal(syn(r).sport, r.source); assert.deepEqual(opened(r), [80]); } },
  'adapter-mac': { with: () => ({ 'adapter-mac': ['02-00-00-00-00-09'] }), see: (r) => assert.equal(syn(r).from, '02-00-00-00-00-09') },
  vlan: { with: () => ({ vlan: [10], 'router-ip': undefined, 'router-mac': ['02-00-00-00-00-77'] }), see: (r) => assert.equal(syn(r).vlan, 10) },
  'router-mac': { with: () => ({ 'router-ip': undefined, 'router-mac': ['02-00-00-00-00-77'] }), see: (r) => assert.equal(syn(r).to, '02-00-00-00-00-77') },
  'router-mac-ipv4': { with: () => ({ 'router-ip': undefined, 'router-mac-ipv4': ['02-00-00-00-00-78'] }), see: (r) => assert.equal(syn(r).to, '02-00-00-00-00-78') },
  'router-mac-ipv6': { with: () => ({ range: ['fd77::2'], 'adapter-ip': ['fd77::9'], 'router-ip': undefined, 'router-mac-ipv6': ['02-00-00-00-00-79'] }), see: (r) => assert.deepEqual([syn(r).dst, syn(r).to], ['fd77:0:0:0:0:0:0:2', '02-00-00-00-00-79']) },
  'router-ip': { with: () => ({ 'router-ip': [host] }), see: (r) => { const arp = wire.seen.find((p) => p.kind === 'arp' && !p.asks && p.src === host); assert.equal(syn(r).to, arp.from); } },
  'nmap-payloads': { with: () => ({ ports: 'U:9999', 'nmap-payloads': 'udp 9999 "from nmap"\n' }), see: asks(/^from nmap$/) },
  'pcap-payloads': { with: () => ({ ports: 'U:9999', 'pcap-payloads': pcap([datagram(9999, 'from a capture')]).toString('base64') }), see: asks(/^from a capture$/) },
  'pcap-filename': { with: () => ({ 'pcap-filename': true }), see: async (r) => assert.ok(packets(await r.file('capture.pcap')).packets.some(({ frame, time }) => decode(frame, time)?.flags === 'SA')) },
  script: { with: () => ({ script: 'io.stderr:write("lua was here\\n")' }), needs: 'lua', see: (r) => assert.match(r.log, /lua was here/) },
  verbosity: { with: () => ({ verbosity: 2 }), see: (r) => assert.match(r.log, /starting transmit thread/) },
  'packet-trace': { with: () => ({ 'packet-trace': true }), see: (r) => assert.match(r.log, /SENT [^]*SYN/) },
  'debug-tcp': { with: () => ({ ...http, 'debug-tcp': true }), see: (r) => assert.match(r.log, new RegExp(`${host.replaceAll('.', '\\.')}`)) },
};
/** They choose a driver this machine has not; that the scan works with them off is all there is to see. */
const drivers = { pfring: 'needs a PF_RING card', sendq: 'is for Windows' };
for (const name of Object.keys(drivers)) shows[name] = { with: () => ({ [name]: false }), see: (r) => assert.deepEqual(opened(r), [80]) };

/** A UDP datagram to this port, as a capture would hold it. */
function datagram(to, text) {
  const data = Buffer.from(text);
  const frame = Buffer.alloc(42 + data.length);
  frame.writeUInt16BE(0x0800, 12);
  frame[14] = 0x45;
  frame.writeUInt16BE(28 + data.length, 16);
  frame.set([64, 17], 22);
  frame.set([192, 0, 2, 1, 192, 0, 2, 2], 26);
  frame.writeUInt16BE(5000, 34);
  frame.writeUInt16BE(to, 36);
  frame.writeUInt16BE(8 + data.length, 38);
  data.copy(frame, 42);
  return frame;
}

/** Runs the jobs, a few at a time, and fails with every failure instead of the first. */
async function each(jobs, atOnce) {
  const wrong = [];
  const queue = [...jobs];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try { await job.run(); } catch (error) { wrong.push(`${job.name}: ${error.message}${error.context ?? ''}`); }
    }
  }));
  assert.equal(wrong.length, 0, `${wrong.length} of ${jobs.length}:\n${wrong.join('\n\n')}`);
}

const options = tool('scan.run') && Object.keys(tool('scan.run').inputSchema.properties).filter((n) => !['label', 'deadline-seconds'].includes(n));

test('each option of a scan has a check of what it does', () => {
  assert.deepEqual(Object.keys(shows).sort(), [...options].sort());
});

for (const surface of main) {
  test(`every option does to a real scan what it says, asked over ${surface}`, { skip }, async (t) => {
    const { contents } = { contents: await open.surfaces.http(tool('scan.run'), { range: [host], ports: '80', offline: true, wait: 0, script: '-- nothing' }) };
    const lua = !contents.error && contents.job.state === 'succeeded';
    const jobs = Object.entries(shows).flatMap(([name, { with: input, see, kind, needs }]) => {
      const missing = (needs === 'host' && !own && 'only the host of tests/net can show it') || (needs === 'lua' && !lua && 'no Lua 5.3 library on this machine');
      if (missing) { t.diagnostic(`${name} not shown: ${missing}`); return []; }
      return [{ name, run: async () => {
        const r = await scan(surface, input(), kind);
        try { await see(r); } catch (error) {
          // Enough to tell from the log alone whether the scan, the wire or the check was wrong.
          const line = (p) => `${Math.round(p.time - r.began)} ms ${p.kind} ${p.flags ?? ''} ${p.sport ?? ''}>${p.dport ?? ''} ${p.payload?.length ?? 0}`;
          const arp = r.arp.map((p) => `${Math.round(p.time - r.began)} ms ${p.asks ? 'asks' : 'answers'}${[p.src, p.dst].includes(host) ? ' the host' : ''}`);
          const some = [...[...r.sent, ...r.back].sort((a, b) => a.time - b.time).slice(0, 12).map(line), `arp: ${arp.join(', ') || 'none'}`, `${r.records.length} records`];
          throw Object.assign(error, { context: `\n  on the wire: ${some.join('; ')}\n  said: ${r.log.slice(-600)}` });
        }
        (effects[name] ??= []).push(surface);
      } }];
    });
    await each(jobs, 5);
  });
}

test('masscan has room for a burst of answers', { skip: skip || (process.platform !== 'linux' && 'the kernel shows the buffer on Linux alone') }, async () => {
  const { id } = await open.surfaces.http(tool('scan.start'), { range: [host], ports: '80', wait: 5, ...net, 'adapter-port': [String(another())] });
  // One of them is this test's own capture. Each is as many slots as packets that can wait.
  const rooms = () => [...execFileSync('ss', ['-0', '-e'], { encoding: 'utf8' }).matchAll(/ring_rx\([^)]*frm_nr:(\d+)/g)].map((m) => Number(m[1]));
  await until('masscan listens', () => rooms().length > 1);
  const slots = rooms();
  assert.ok(Math.min(...slots) >= 500, `slots: ${slots.join(', ')}`);
  await open.surfaces.http(tool('jobs.cancel'), { job: id });
});

test('every option reaches every other operation that takes it', { skip }, async () => {
  // Offline, so this is about the way there; what an option does was seen on the wire.
  const value = (name) => ({ 'adapter': [here.name], 'redis': redis.at, infinite: true, pfring: false, sendq: false })[name] ?? tool('scan.run').inputSchema.properties[name].examples?.[0] ?? 'a-word';
  const given = (name) => ({ range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0, seed: 1,
    ...(name.startsWith('rotate') ? { 'output-format': 'binary' } : {}), ...(name === 'redis-pwd' ? { redis: redis.at } : {}), ...(name === 'infinite' ? {} : {}), [name]: value(name) });
  const { surfaces } = open;
  const lua = !(await surfaces.http(tool('config.echo'), given('script'))).error;
  const jobs = tools.filter((o) => 'blackrock-rounds' in o.inputSchema.properties && o.route.id !== 'scan.run').flatMap((of) => main.flatMap((surface) => options.filter((n) => n !== 'script' || lua).map((name) => ({
    name: `${of.route.id} ${name} over ${surface}`,
    run: async () => {
      const input = given(name);
      const ends = of.route.id === 'scan.start' || of.route.id === 'scan.stream';
      const answer = await surfaces[surface](of, { ...input, ...(ends && name === 'infinite' ? { 'deadline-seconds': 1 } : {}) });
      assert.ok(!answer.error, JSON.stringify(answer.error));
      if (!ends) {
        // An operation that does not scan answers the same whichever door carried the option.
        const plain = (a) => JSON.stringify(a).replaceAll(/[^"= ]*\/[0-9a-f]{16}\//g, '/x/').replaceAll(/(adapter-port|seed|adapter-ip) = .*?\\n/g, '').replaceAll(/"fingerprint":"\w+"/g, '');
        assert.equal(plain(answer), plain(await surfaces.http(of, input)));
        return;
      }
      const job = answer.job ?? answer;
      const { finished } = await (async function wait(after) {
        const page = await surfaces.http(tool('jobs.events'), { job: job.id, after, 'wait-ms': 10_000 });
        // A page that is an error has no cursor: asking again would ask the same until the time limit.
        assert.ok(!page.error, `${job.id}: ${JSON.stringify(page.error)}`);
        return page.finished ? page : wait(page.cursor);
      }(0));
      assert.ok(finished);
      const { state, plan, reason } = await surfaces.http(tool('jobs.get'), { job: job.id });
      assert.equal(state, name === 'infinite' ? 'interrupted' : 'succeeded', reason);
      // The same configuration as scan.plan makes of the same input, down to the byte.
      if (!/file$|payloads|script/.test(name)) assert.equal(plan.fingerprint, (await surfaces.http(tool('scan.plan'), input)).fingerprint);
    },
  }))));
  await each(jobs, 6);
});

/** Waits for a job over the door it was started through, and returns all its events. */
async function follow(ask, job) {
  const events = [];
  for (let after = 0; ;) {
    const page = await ask('jobs.events', { job, after, limit: 50, 'wait-ms': 5000 });
    assert.ok(!page.error, `${job}: ${JSON.stringify(page.error)}`);
    events.push(...page.events);
    after = page.cursor;
    if (page.finished) return events;
  }
}

const journeys = [...main, 'stdio', 'graphql', 'cli'];
for (const surface of journeys) {
  test(`every operation does its real work over ${surface}`, { skip }, async (t) => {
    const ask = async (id, input = {}) => {
      const answer = await open.surfaces[surface](tool(id), input);
      assert.ok(!answer.error || 'state' in answer, `${id}: ${JSON.stringify(answer.error)}`);
      return answer;
    };
    const base = { range: [host], ports: '80,81', rate: 200, wait: 1, retries: 0, ...net };
    const done = [];
    const step = (ids, run) => t.test(ids.join(', '), async () => { await run(); done.push(...ids); });
    let kept;

    await step(['scan.run'], async () => {
      const { job, records } = await ask('scan.run', { ...base, 'output-show': ['open', 'closed'], label: 'a note', 'deadline-seconds': 60, seed: 7 });
      assert.deepEqual([job.state, job.label, job.plan.transmits, job.progress.sent], ['succeeded', 'a note', true, 2]);
      assert.deepEqual(records.map((r) => [r.ip, r.port, r.status]).sort(), [[host, 80, 'open'], [host, 81, 'closed']]);
      kept = job.id;
    });
    await step(['jobs.get', 'jobs.list', 'jobs.results'], async () => {
      assert.equal((await ask('jobs.get', { job: kept })).id, kept);
      const { jobs: [last], next } = await ask('jobs.list', { state: 'succeeded', limit: 1 });
      assert.equal(last.id, kept);
      if (next) assert.notEqual((await ask('jobs.list', { state: 'succeeded', limit: 1, after: kept })).jobs[0].id, kept);
      else assert.deepEqual((await ask('jobs.list', { after: kept })).jobs, []);
      const first = await ask('jobs.results', { job: kept, limit: 1 });
      assert.deepEqual([first.records.length, first.total, first.next], [1, 2, 1]);
      const second = await ask('jobs.results', { job: kept, offset: 1, limit: 1 });
      assert.notEqual(second.records[0].port, first.records[0].port);
      assert.deepEqual((await ask('jobs.results', { job: kept, port: 81 })).records.map((r) => r.port), [81]);
      assert.equal((await ask('jobs.results', { job: kept, ip: host })).total, 2);
      assert.equal((await ask('jobs.results', { job: kept, ip: free })).total, 0);
    });
    await step(['scan.start', 'jobs.events', 'jobs.stream'], async () => {
      const input = { ...base, label: 'started', 'deadline-seconds': 60, 'idempotency-key': `once-${surface}` };
      const [one, two] = [await ask('scan.start', input), await ask('scan.start', input)];
      assert.equal(one.id, two.id);
      const ended = await ask('jobs.stream', { job: one.id, after: 0 });
      assert.equal(ended.job.state, 'succeeded');
      const events = await follow(ask, one.id);
      assert.deepEqual(events.map((e) => e.seq), events.map((_, i) => i + 1));
      assert.ok(events.some((e) => e.type === 'record' && e.data.port === 80));
    });
    await step(['scan.stream'], async () => {
      const { job, records } = await ask('scan.stream', { ...base, label: 'streamed', 'deadline-seconds': 60 });
      assert.deepEqual([job.label, records.map((r) => r.port)], ['streamed', [80]]);
    });
    await step(['jobs.cancel', 'scan.resume'], async () => {
      const many = { ...base, ports: '80,1000-1499', rate: 100, seed: 7 };
      const { id } = await ask('scan.start', many);
      for (let after = 0, sent = 0; sent < 50;) {
        const page = await ask('jobs.events', { job: id, after, 'wait-ms': 2000 });
        assert.ok(!page.finished, 'it ended before it could be cancelled');
        sent = Math.max(sent, ...page.events.filter((e) => e.type === 'progress').map((e) => e.data.sent));
        after = page.cursor;
      }
      await ask('jobs.cancel', { job: id });
      await follow(ask, id);
      const stopped = await ask('jobs.get', { job: id });
      assert.deepEqual([stopped.state, stopped.resumable, stopped.partial], ['cancelled', true, true]);
      const rest = await ask('scan.resume', { job: id });
      await follow(ask, rest.id);
      const whole = await ask('jobs.get', { job: rest.id });
      assert.equal(whole.state, 'succeeded', whole.reason);
      assert.ok(whole.progress.sent < 501, `it began again: ${whole.progress.sent} probes`);
      const found = await Promise.all([id, rest.id].map((job) => ask('jobs.results', { job })));
      assert.ok(found.some((f) => f.records.some((r) => r.port === 80)));
    });
    await step(['jobs.artifact', 'results.convert', 'jobs.delete'], async () => {
      const { job } = await ask('scan.run', { ...base, 'output-format': 'binary', 'output-show': ['open', 'closed'] });
      const part = await ask('jobs.artifact', { job: job.id, name: 'scan.binary', offset: 0, limit: 9 });
      assert.equal(Buffer.from(part.content, part.encoding.replace('_', '-')).toString(), 'masscan/1');
      const file = await ask('jobs.artifact', { job: job.id, name: 'scan.binary' });
      const text = async (input) => (await ask('results.convert', input)).content;
      const data = file.content;
      assert.match(await text({ job: job.id, 'output-format': 'xml', stylesheet: 'https://example.org/a.xsl' }), new RegExp(`a\\.xsl[^]*${host}`));
      assert.match(await text({ data, 'output-format': 'xml', webxml: true }), /nmap\.org/);
      assert.doesNotMatch(await text({ data, 'output-format': 'xml', 'no-stylesheet': true }), /xml-stylesheet/);
      assert.match(await text({ data, 'output-format': 'list', 'output-show': ['open', 'closed'] }), /closed tcp 81/);
      assert.doesNotMatch(await text({ data, 'output-format': 'list', 'output-show': ['open', 'closed'], 'output-noshow': ['closed'] }), /closed/);
      assert.doesNotMatch(await text({ data, 'output-format': 'list', 'output-show-open': true }), /closed/);
      // A kept scan with banners: each of these leaves something of it out.
      const kept = { data: readFileSync(join(root, 'tests/fixtures/lab.scan')).toString('base64'), 'output-format': 'list' };
      const lines = async (input) => (await text({ ...kept, ...input })).split('\n').filter((l) => /^(open|banner) /.test(l)).map((l) => l.split(' '));
      assert.deepEqual(unique((await lines({})).map((l) => l[0])).sort(), ['banner', 'open']);
      assert.deepEqual(unique((await lines({ range: ['172.30.77.11'] })).map((l) => l[3])), ['172.30.77.11']);
      assert.deepEqual(unique((await lines({ ports: '8080' })).map((l) => l[2])), ['8080']);
      assert.deepEqual(unique((await lines({ 'banner-types': ['http'] })).map((l) => l[5])), ['http']);
      assert.equal((await ask('jobs.delete', { job: job.id })).deleted, job.id);
      assert.equal((await open.surfaces[surface](tool('jobs.get'), { job: job.id })).error.code, 'not_found');
    });
    await step(['scan.plan', 'targets.list', 'targets.ranges', 'targets.cidr', 'config.echo', 'config.parse'], async () => {
      assert.deepEqual((({ probes, admitted, transmits }) => [probes, admitted, transmits])(await ask('scan.plan', base)), ['2', true, true]);
      const listed = await ask('targets.list', { range: ['10.0.0.0/28'], ports: '80', limit: 5, seed: 1 });
      assert.deepEqual([listed.targets.length, listed.truncated], [5, true]);
      const wide = { range: ['10.0.0.0/25', '10.0.0.128/25'] };
      assert.deepEqual((await ask('targets.ranges', wide)).ranges, ['10.0.0.0/24']);
      assert.match(JSON.stringify(await ask('targets.cidr', wide)), /10\.0\.0\.0\/24/);
      const [some, all] = [await ask('config.echo', { ...wide, ports: '80' }), await ask('config.echo', { ...wide, ports: '80', all: true })];
      assert.ok(/ports = 80/.test(some.text) && all.text.length > some.text.length);
      assert.equal((await ask('config.parse', { text: some.text })).options.ports, '80');
    });
    await step(['system.status', 'system.adapters', 'system.adapter_check', 'system.version', 'system.selftest', 'system.benchmark', 'system.help', 'system.capture_parse'], async () => {
      const status = await ask('system.status');
      assert.deepEqual([status.ready, status.name], [true, 'masscand']);
      assert.ok((await ask('system.adapters')).adapters.some((a) => a.name === here.name));
      assert.match((await ask('system.adapter_check', { adapter: here.name })).text, new RegExp(here.address.replaceAll('.', '\\.')));
      assert.match((await ask('system.version')).version, /^\d+\.\d+/);
      assert.equal((await ask('system.selftest')).passed, true);
      assert.match((await ask('system.benchmark')).text, /rate|pps|Mpps|million/i);
      assert.notEqual((await ask('system.help', { topic: 'nmap' })).text, (await ask('system.help')).text);
      assert.equal((await ask('system.capture_parse', { data: pcap([datagram(53, 'x')]).toString('base64') })).parsed, true);
    });
    await step(['bpf.derive', 'bpf.compile', 'bpf.run', 'bpf.language'], async () => {
      const { expression, program } = await ask('bpf.derive', { ...base, 'adapter-port': ['61000'] });
      const built = await ask('bpf.compile', { expression, link: 'ethernet' });
      assert.equal(built.bytecode, program.bytecode);
      assert.notEqual((await ask('bpf.compile', { expression, link: 'raw' })).bytecode, built.bytecode);
      assert.equal((await ask('bpf.compile', { bytecode: built.bytecode })).instructions.length, built.instructions.length);
      // The answers of a real scan, kept by masscan, pass the filter derived for it.
      const { job } = await ask('scan.run', { ...base, 'adapter-port': ['61000'], bpf: expression, 'pcap-filename': true });
      const { content } = await ask('jobs.artifact', { job: job.id, name: 'capture.pcap' });
      const ran = await ask('bpf.run', { data: content, bytecode: built.bytecode, limit: 1, trace: 0 });
      assert.ok(ran.packets > 0);
      assert.deepEqual([ran.matched, ran.results.length, ran.trace.length > 0], [ran.packets, 1, true]);
      assert.equal((await ask('bpf.run', { data: content, expression: 'udp' })).matched, 0);
      assert.ok((await ask('bpf.language')).words.some((w) => w.name === 'portrange'));
    });
    await step(['script.check', 'script.functions', 'script.library', 'script.run', 'script.stream'], async () => {
      const source = 'let r = scan_run(params.scan); print(`${r.records.len} open`); r.records.map(|x| x.port)';
      const checked = await ask('script.check', { source });
      assert.deepEqual([checked.valid, checked.operations.map((o) => o.id)], [true, ['scan.run']]);
      assert.ok((await ask('script.functions')).functions.some((f) => f.name === 'scan_run'));
      assert.ok((await ask('script.library')).scripts.length >= 5);
      for (const id of ['script.run', 'script.stream']) {
        const ran = await ask(id, { source, params: { scan: base }, 'deadline-seconds': 60 });
        assert.deepEqual([ran.state, ran.value, ran.output, ran.calls.map((c) => [c.operation, c.ok])], ['succeeded', [80], ['1 open'], [['scan.run', true]]], JSON.stringify(ran.error));
      }
      assert.equal((await ask('script.run', { source: 'sleep(60000)', 'deadline-seconds': 1 })).state, 'interrupted');
    });
    await step(['extensions.validate', 'extensions.install', 'extensions.activate', 'extensions.rollback', 'extensions.list'], async () => {
      // A handler of this journey, in two versions: kept as two revisions, switched and rolled back.
      const id = `journey-${surface}`;
      const [one, two] = ['1.0.0', '2.0.0'].map((version) => rhai(id, `fn handle(records) { [] } // ${version}\n`, { version }));
      assert.equal((await ask('extensions.validate', { package: one })).passed, true);
      assert.equal((await ask('extensions.install', { package: one })).active, 1);
      assert.equal((await ask('extensions.install', { package: two })).active, 2);
      assert.equal((await ask('extensions.install', { package: two })).active, 2, 'the same package twice is one revision');
      const back = await ask('extensions.activate', { id, revision: 1 });
      assert.deepEqual([back.active, back.activations], [1, [1, 2, 1]]);
      assert.equal((await ask('extensions.rollback', { id })).active, 2);
      const listed = (await ask('extensions.list')).extensions.find((e) => e.id === id);
      assert.deepEqual([listed.active, listed.revisions.map((r) => r.number)], [2, [1, 2]]);
    });
    await step(['capture.plan', 'capture.start', 'capture.status', 'capture.list', 'stream.read', 'stream.follow', 'bindings.upsert', 'capture.stop'], async () => {
      // The contract's own replay: a recording of DNS lookups, read by the shipped dns-observer.
      const input = tool('capture.start').inputSchema.examples[0];
      const planned = await ask('capture.plan', { filter: input.filter, handler: input.rules[0].handler });
      assert.equal(planned.rules[0].handler, input.rules[0].handler);
      const { session, source } = await ask('capture.start', input);
      assert.equal(source, 'replay');
      await until(`capture ${session} ends`, async () => (await ask('capture.status', { session })).state === 'ended');
      assert.ok((await ask('capture.list')).captures.some((c) => c.session === session));
      const { events } = await ask('stream.read', { session });
      assert.deepEqual(events.map((e) => e.seq), events.map((_, i) => i + 1));
      assert.ok(events.some((e) => e.kind === 'dns-query'), JSON.stringify(events.map((e) => e.kind)));
      const followed = await ask('stream.follow', { session, seconds: 1 });
      assert.deepEqual([followed.session, followed.gap, followed.running], [session, 0, false]);
      const rule = input.rules[0].name;
      const kept = await ask('bindings.upsert', { session, rule, handler: input.rules[0].handler, 'expected-generation': 1 });
      assert.deepEqual([kept.generation, kept.steps], [1, ['unchanged']]);
      assert.equal((await ask('capture.stop', { session })).state, 'ended');
    });
    await step(['contract.options', 'contract.operations'], async () => {
      assert.deepEqual((await ask('contract.options', { name: 'rate' })).options.map((o) => o.name), ['rate']);
      assert.ok((await ask('contract.options', { use: 'inert' })).options.every((o) => o.use === 'inert'));
      assert.equal((await ask('contract.operations')).operations.length, tools.length);
    });
    assert.deepEqual(done.sort(), tools.map((o) => o.route.id).sort());
  });
}

test('every resource of the agent\'s protocol is read, on both of its transports', { skip }, async () => {
  for (const client of [open.client, open.child]) {
    const { resources } = await client.listResources();
    assert.ok(resources.length > 0);
    for (const { uri } of resources) {
      const { contents } = await client.readResource({ uri });
      assert.ok(!JSON.parse(contents[0].text).error, uri);
    }
  }
});

test('every address of the server that is no operation answers', { skip }, async () => {
  const get = async (path) => { const r = await fetch(server.url + path); return [r.status, await r.text()]; };
  const expected = { '/healthz': /ok/, '/openapi.json': /"openapi":/, '/webmcp.json': /masscan_scan_run/, '/schema.graphql': /type Query/, '/swagger': /swagger/i, '/graphiql': /graphiql/i, '/': /<html/ };
  for (const [path, word] of Object.entries(expected)) {
    const [status, text] = await get(path);
    assert.equal(status, 200, path);
    assert.match(text, word, path);
  }
});

test('no tool, endpoint or parameter the server shows was left out', { skip }, async () => {
  const { paths, components } = await (await fetch(`${server.url}/openapi.json`)).json();
  const follow = (s) => (s?.$ref ? components.schemas[s.$ref.split('/').pop()] : s);
  const shown = Object.values(paths).flatMap((path) => Object.values(path)).map((call) => {
    const body = follow(call.requestBody?.content['application/json'].schema);
    return [call.operationId, [...(call.parameters ?? []).map((p) => p.name), ...Object.keys(body?.properties ?? {})]];
  });
  // What has to be called is what this server offers, each surface asked for its own list.
  const ids = shown.map(([id]) => id).sort();
  const named = (names) => names.map((name) => tools.find((t) => t.name === name)?.route.id ?? name).sort();
  const offers = {
    mcp: (await open.client.listTools()).tools.map((t) => t.name),
    stdio: (await open.child.listTools()).tools.map((t) => t.name),
    webmcp: await open.page.evaluate(async () => (await document.modelContext.getTools()).map((t) => t.name)),
  };
  for (const [surface, names] of Object.entries(offers)) assert.deepEqual(named(names), ids, surface);
  save('endpoints.json', {
    operations: Object.fromEntries(shown.map(([id, names]) => [id, { parameters: names.length, surfaces: Object.fromEntries(journeys.map((s) => [s, open.used[s]?.[id] ? names.filter((n) => open.used[s][id].has(n)).length : null])) }])),
    effects: Object.fromEntries(Object.keys(shows).map((name) => [name, { surfaces: unique(effects[name] ?? []), ...(drivers[name] ? { only: `accepted: it ${drivers[name]}` } : {}) }])),
  });
  assert.deepEqual(left(shown, open.used, journeys, main), []);
});
