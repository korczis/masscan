#!/usr/bin/env node
// Writes what the packages under handlers/ are made of that is not typed by hand: the recorded
// packets of their fixtures, what each must answer, the module of `null`, and the sha256 line of every
// manifest. Deterministic, no dependency.
//   node handlers/fixtures.mjs          writes them
//   node handlers/fixtures.mjs --check  writes nothing and fails when a file differs
// Run rust/guest/build.sh first: the sha256 of packet-meta is that of the module it built.
// Addresses are for documentation only: 192.0.2.0/24, 198.51.100.0/24, 2001:db8::/32.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const check = process.argv.includes('--check');
const stale = [];

function put(path, bytes) {
  const file = join(here, path);
  const data = typeof bytes === 'string' ? Buffer.from(bytes) : Buffer.from(bytes);
  if (check) {
    if (!existsSync(file) || !readFileSync(file).equals(data)) stale.push(path);
  } else {
    writeFileSync(file, data);
  }
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

// --- WebAssembly by hand ---------------------------------------------------------------------------

function uleb(n) {
  const out = [];
  do {
    let byte = n & 0x7f;
    n = Math.floor(n / 128);
    if (n) byte |= 0x80;
    out.push(byte);
  } while (n);
  return out;
}

function sleb(n) {
  let v = BigInt(n);
  const out = [];
  for (;;) {
    const byte = Number(v & 0x7fn);
    v >>= 7n;
    const done = (v === 0n && !(byte & 0x40)) || (v === -1n && byte & 0x40);
    out.push(done ? byte : byte | 0x80);
    if (done) return out;
  }
}

const vec = (items) => [...uleb(items.length), ...items.flat()];
const section = (id, body) => [id, ...uleb(body.length), ...body];
const name = (text) => vec([...Buffer.from(text)]);
const body = (locals, code) => vec([...vec(locals), ...code]);

// The handler that says nothing: the cost of the sandbox and nothing else. Its answer, `[]`, is kept
// at address 16; a batch is written from 1024 on, after the memory has grown to hold it.
function nullModule() {
  const I32 = 0x7f;
  const I64 = 0x7e;
  const types = vec([
    [0x60, ...vec([]), ...vec([I32])],
    [0x60, ...vec([I32]), ...vec([I32])],
    [0x60, ...vec([I32, I32]), ...vec([I64])],
  ]);
  const exports = vec([
    [...name('memory'), 0x02, 0],
    [...name('abi'), 0x00, 0],
    [...name('alloc'), 0x00, 1],
    [...name('configure'), 0x00, 2],
    [...name('handle'), 0x00, 3],
  ]);
  const abi = body([], [0x41, ...sleb(1), 0x0b]);
  // pages = (len + 1024 + 65535) >> 16; grow by pages - memory.size when that is positive; a refused
  // growth traps.
  const alloc = body(
    [[1, I32]],
    [
      0x20, 0, 0x41, ...sleb(1024 + 65535), 0x6a, 0x41, ...sleb(16), 0x76, 0x3f, 0, 0x6b, 0x22, 1,
      0x41, 0, 0x4a, 0x04, 0x40, 0x20, 1, 0x40, 0, 0x41, ...sleb(-1), 0x46, 0x04, 0x40, 0x00, 0x0b,
      0x0b, 0x41, ...sleb(1024), 0x0b,
    ],
  );
  const configure = body([], [0x42, ...sleb(0), 0x0b]);
  const handle = body([], [0x42, ...sleb(16 * 2 ** 32 + 2), 0x0b]);
  const data = vec([[0, 0x41, ...sleb(16), 0x0b, ...vec([...Buffer.from('[]')])]]);
  return Uint8Array.from([
    0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, types),
    ...section(3, vec([[0], [1], [2], [2]])),
    ...section(5, vec([[0, 1]])),
    ...section(7, exports),
    ...section(10, vec([abi, alloc, configure, handle])),
    ...section(11, data),
  ]);
}

// --- Packets ---------------------------------------------------------------------------------------

const v4 = (text) => text.split('.').map(Number);
function v6(text) {
  const [head, tail] = text.split('::');
  const words = (s) => (s ? s.split(':').map((w) => parseInt(w, 16)) : []);
  const [h, t] = [words(head), words(tail)];
  const all = [...h, ...Array(8 - h.length - t.length).fill(0), ...t];
  return all.flatMap((w) => [w >> 8, w & 0xff]);
}

const u16 = (n) => [(n >> 8) & 0xff, n & 0xff];
const u32 = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

function sum(bytes) {
  let s = 0;
  for (let i = 0; i < bytes.length; i += 2) s += (bytes[i] << 8) | (bytes[i + 1] ?? 0);
  while (s > 0xffff) s = (s & 0xffff) + (s >>> 16);
  return ~s & 0xffff;
}

const TCP = 6;
const UDP = 17;
const ICMP = 1;
const FLAG = { F: 1, S: 2, R: 4, P: 8, A: 16 };

// One Ethernet frame: { src, dst, proto, sport, dport, flags, payload }.
function frame(p) {
  const six = p.src.includes(':');
  const [src, dst] = six ? [v6(p.src), v6(p.dst)] : [v4(p.src), v4(p.dst)];
  const payload = [...(p.payload ?? [])];
  let l4;
  if (p.proto === TCP) {
    const flags = [...p.flags].reduce((f, c) => f | FLAG[c], 0);
    l4 = [...u16(p.sport), ...u16(p.dport), ...u32(p.seq ?? 1000), ...u32(p.ack ?? 0), 0x50, flags,
      ...u16(64240), 0, 0, 0, 0, ...payload];
  } else if (p.proto === UDP) {
    l4 = [...u16(p.sport), ...u16(p.dport), ...u16(8 + payload.length), 0, 0, ...payload];
  } else {
    l4 = [8, 0, 0, 0, ...u16(1), ...u16(1), ...payload];
  }
  const pseudo = six
    ? [...src, ...dst, ...u32(l4.length), 0, 0, 0, p.proto]
    : [...src, ...dst, 0, p.proto, ...u16(l4.length)];
  const at = { [TCP]: 16, [UDP]: 6, [ICMP]: 2 }[p.proto];
  const check = sum(p.proto === ICMP && !six ? l4 : [...pseudo, ...l4]);
  l4.splice(at, 2, ...u16(p.proto === UDP && check === 0 ? 0xffff : check));
  let ip;
  if (six) {
    ip = [0x60, 0, 0, 0, ...u16(l4.length), p.proto, 64, ...src, ...dst];
  } else {
    ip = [0x45, 0, ...u16(20 + l4.length), ...u16(p.id ?? 1), 0x40, 0, 64, p.proto, 0, 0, ...src, ...dst];
    ip.splice(10, 2, ...u16(sum(ip)));
  }
  const ether = [2, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 1, ...u16(six ? 0x86dd : 0x0800)];
  return [...ether, ...ip, ...l4];
}

// A pcap of Ethernet frames, one second apart from 2023-11-14 22:13:20 UTC.
function pcap(packets) {
  const le32 = (n) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
  const out = [...le32(0xa1b2c3d4), 2, 0, 4, 0, ...le32(0), ...le32(0), ...le32(65535), ...le32(1)];
  packets.forEach((p, i) => {
    const bytes = frame(p);
    out.push(...le32(1700000000 + i), ...le32(0), ...le32(bytes.length), ...le32(bytes.length), ...bytes);
  });
  return Uint8Array.from(out);
}

// --- DNS -------------------------------------------------------------------------------------------

const TYPES = { A: 1, AAAA: 28 };
const CODES = { NOERROR: 0, NXDOMAIN: 3 };
const labels = (n) => [...n.split('.').flatMap((l) => [l.length, ...Buffer.from(l)]), 0];

// A message with one question; answers point back to it, as servers write them.
function dns({ id, answer, name, type, code = 'NOERROR', answers = [] }) {
  const flags = (answer ? 0x8000 : 0) | 0x0100 | (answer ? 0x0080 : 0) | CODES[code];
  const out = [...u16(id), ...u16(flags), ...u16(1), ...u16(answers.length), 0, 0, 0, 0];
  out.push(...labels(name), ...u16(TYPES[type]), ...u16(1));
  for (const a of answers) out.push(0xc0, 12, ...u16(TYPES[a.type]), ...u16(1), ...u32(a.ttl), ...u16(4), ...v4(a.data));
  return out;
}

// --- The packages ----------------------------------------------------------------------------------

const client = '192.0.2.10';
const server = '198.51.100.20';

const mixed = [
  { src: client, dst: server, proto: TCP, sport: 40000, dport: 80, flags: 'S' },
  { src: server, dst: client, proto: TCP, sport: 80, dport: 40000, flags: 'SA' },
  { src: client, dst: server, proto: TCP, sport: 40000, dport: 80, flags: 'A', payload: Buffer.from('GET / HTTP/1.1\r\n\r\n') },
  { src: client, dst: '198.51.100.53', proto: UDP, sport: 50000, dport: 53, payload: dns({ id: 1, name: 'www.example.com', type: 'A' }) },
  { src: '2001:db8::10', dst: '2001:db8::53', proto: UDP, sport: 50001, dport: 53, payload: dns({ id: 2, name: 'www.example.com', type: 'AAAA' }) },
  { src: client, dst: server, proto: ICMP },
];

put('null/handler.wasm', nullModule());
put('null/quiet.pcap', pcap(mixed));
put('null/quiet.json', json([]));

// packet-meta counts what it is given; the expectation is counted here from the frames themselves.
{
  const frames = mixed.map(frame);
  const count = (proto) => mixed.filter((p) => p.proto === proto).length;
  put('packet-meta/mixed.pcap', pcap(mixed));
  put('packet-meta/mixed.json', json([{
    kind: 'batch',
    severity: 'info',
    fields: {
      records: mixed.length,
      bytes: frames.reduce((n, f) => n + f.length, 0),
      tcp: count(TCP),
      udp: count(UDP),
      icmp: count(ICMP),
      other: 0,
    },
  }]));
}

// talkers: 192.0.2.10 tries 12 ports, one of them twice; 192.0.2.11 tries 3; the server answers.
{
  const packets = [];
  for (let port = 20; port < 32; port += 1) {
    packets.push({ src: client, dst: server, proto: TCP, sport: 41000, dport: port, flags: 'S' });
    if (port === 22) packets.push({ src: client, dst: server, proto: TCP, sport: 41001, dport: 22, flags: 'S' });
    if (port % 4 === 0) packets.push({ src: server, dst: client, proto: TCP, sport: port, dport: 41000, flags: 'RA' });
    if (port < 23) packets.push({ src: '192.0.2.11', dst: server, proto: TCP, sport: 42000, dport: 443 + port, flags: 'S' });
  }
  // What the rule says, worked out here: a source is told once, when its distinct ports pass `most`.
  const expect = (most) => {
    const ports = new Map();
    const told = [];
    packets.forEach((p, record) => {
      if (p.flags !== 'S') return;
      const seen = ports.get(p.src) ?? new Set();
      if (seen.size > most) return;
      seen.add(p.dport);
      ports.set(p.src, seen);
      if (seen.size === most + 1) {
        told.push({ kind: 'syn-scan', severity: 'notice', record, fields: { source: p.src, ports: most + 1 } });
      }
    });
    return told;
  };
  put('talkers/scan.pcap', pcap(packets));
  put('talkers/scan.json', json(expect(10)));
  put('talkers/scan-two-ports.json', json(expect(2)));
}

// dns-observer: one name that resolves and one that does not.
{
  const dnsServer = '198.51.100.53';
  const ask = (id, name, type) => ({ src: client, dst: dnsServer, proto: UDP, sport: 50000 + id, dport: 53, payload: dns({ id, name, type }) });
  const tell = (id, name, type, code, answers) => ({
    src: dnsServer, dst: client, proto: UDP, sport: 53, dport: 50000 + id,
    payload: dns({ id, answer: true, name, type, code, answers }),
  });
  const packets = [
    ask(4660, 'www.example.com', 'A'),
    tell(4660, 'www.example.com', 'A', 'NOERROR', [{ type: 'A', ttl: 60, data: '192.0.2.7' }]),
    ask(4661, 'missing.example.com', 'AAAA'),
    tell(4661, 'missing.example.com', 'AAAA', 'NXDOMAIN', []),
  ];
  put('dns-observer/lookups.pcap', pcap(packets));
  put('dns-observer/lookups.json', json([
    { kind: 'dns-query', severity: 'info', record: 0, fields: { name: 'www.example.com', type: 'A' } },
    { kind: 'dns-answer', severity: 'info', record: 1, fields: { name: 'www.example.com', code: 'NOERROR', answers: 1 } },
    { kind: 'dns-query', severity: 'info', record: 2, fields: { name: 'missing.example.com', type: 'AAAA' } },
    { kind: 'dns-answer', severity: 'info', record: 3, fields: { name: 'missing.example.com', code: 'NXDOMAIN', answers: 0 } },
    { kind: 'nxdomain', severity: 'notice', record: 3, fields: { name: 'missing.example.com' } },
  ]));
}

// http-observer: two connections to a web server. The first request comes in two segments and is
// answered whole; the second answer loses four bytes of its body on the way, which the reassembly
// says as a gap, so that answer is incomplete. What each message is, is written here from the bytes.
{
  const web = '198.51.100.80';
  const ask1 = 'POST /form HTTP/1.1\r\nHost: www.example.com\r\nContent-Length: 3\r\n\r\na=1';
  const say1 = 'HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello';
  const ask2 = 'GET /b HTTP/1.1\r\nHost: example.com\r\n\r\n';
  const head2 = 'HTTP/1.1 404 Not Found\r\nContent-Length: 10\r\n\r\n';
  const body2 = 'not-there!';
  const tcp = (from, to, sport, dport, flags, seq, ack, text) => ({
    src: from, dst: to, proto: TCP, sport, dport, flags, seq, ack, payload: text === undefined ? undefined : Buffer.from(text),
  });
  const c1 = (flags, seq, ack, text) => tcp(client, web, 50100, 80, flags, seq, ack, text);
  const s1 = (flags, seq, ack, text) => tcp(web, client, 80, 50100, flags, seq, ack, text);
  const c2 = (flags, seq, ack, text) => tcp(client, web, 50101, 80, flags, seq, ack, text);
  const s2 = (flags, seq, ack, text) => tcp(web, client, 80, 50101, flags, seq, ack, text);
  const cut = 20;
  const packets = [
    c1('S', 1000, 0), s1('SA', 5000, 1001), c1('A', 1001, 5001),
    c1('PA', 1001, 5001, ask1.slice(0, cut)), c1('PA', 1001 + cut, 5001, ask1.slice(cut)),
    s1('PA', 5001, 1001 + ask1.length, say1),
    c1('FA', 1001 + ask1.length, 5001 + say1.length), s1('FA', 5001 + say1.length, 1002 + ask1.length),
    c2('S', 2000, 0), s2('SA', 6000, 2001), c2('PA', 2001, 6001, ask2),
    s2('PA', 6001, 2001 + ask2.length, head2),
    // The first four bytes of the body never arrive.
    s2('PA', 6001 + head2.length + 4, 2001 + ask2.length, body2.slice(4)),
    s2('FA', 6001 + head2.length + body2.length, 2001 + ask2.length),
    c2('FA', 2001 + ask2.length, 6002 + head2.length + body2.length),
  ];
  put('http-observer/exchange.pcap', pcap(packets));
  put('http-observer/exchange.json', json([
    { kind: 'http-request', severity: 'info', record: 0, fields: { method: 'POST', target: '/form', host: 'www.example.com' } },
    { kind: 'http-response', severity: 'info', record: 1, fields: { status: 200, length: 5 } },
    { kind: 'http-request', severity: 'info', record: 2, fields: { method: 'GET', target: '/b', host: 'example.com' } },
    { kind: 'http-response', severity: 'info', record: 3, fields: { status: 404, length: body2.length - 4 } },
    { kind: 'http-incomplete', severity: 'notice', record: 3, fields: { missing: 4 } },
  ]));
}

// always-fails expects the trap it throws, so its trial passes and it can be installed and bound.
put('always-fails/two.pcap', pcap(mixed.slice(0, 2)));
put('always-fails/two.json', json({ fault: 'trap' }));

// The sha256 line of every manifest, from the code it names.
for (const id of ['null', 'packet-meta', 'talkers', 'dns-observer', 'http-observer', 'always-fails']) {
  const path = join(here, id, 'manifest.yaml');
  const text = readFileSync(path, 'utf8');
  const entry = text.match(/^entry: (\S+)$/m)[1];
  const digest = createHash('sha256').update(readFileSync(join(here, id, entry))).digest('hex');
  put(`${id}/manifest.yaml`, text.replace(/^sha256: .*$/m, `sha256: ${digest}`));
}

if (stale.length) {
  console.error(`handlers/fixtures.mjs: differs from what it writes: ${stale.join(', ')}`);
  process.exit(1);
}
