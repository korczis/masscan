// masscan-capture on a real interface. It runs only when CAPTURE_IF names one, and belongs to a job
// that runs in a network namespace (tests/net/namespaces.sh): nothing here chooses an interface.
//
//   CAPTURE_IF=scan0 CAPTURE_PEER=192.0.2.2 node --test tests/capture/live.test.mjs
//
// CAPTURE_BIN is the program (rust/target/debug/masscan-capture by default). When CAPTURE_PEER is
// set, the test sends UDP datagrams to its port 9 so that there is something to capture; without
// it, it sends nothing and checks only the header, the loss records and the end.
import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';

const IF = process.env.CAPTURE_IF;
const PEER = process.env.CAPTURE_PEER;
const BIN = process.env.CAPTURE_BIN ??
  fileURLToPath(new URL('../../rust/target/debug/masscan-capture', import.meta.url));
const skip = IF ? false : 'CAPTURE_IF names no interface';
const UNKNOWN = 0xffffffffffffffffn;

/** The header and records of masscan.capture/v1, read as rust/capture/src/frames.rs writes them. */
export function decode(bytes) {
  const line = bytes.indexOf(10);
  assert.ok(line > 0, 'a header line');
  const header = JSON.parse(bytes.subarray(0, line).toString('utf8'));
  const records = [];
  const pad = (n) => (n + 7) & ~7;
  for (let at = line + 1; at < bytes.length;) {
    const type = bytes[at];
    assert.ok(bytes.subarray(at + 1, at + 8).every((b) => b === 0), 'reserved bytes are zero');
    if (type === 1) {
      const captured = bytes.readUInt32LE(at + 16);
      const wire = bytes.readUInt32LE(at + 20);
      const data = bytes.subarray(at + 24, at + 24 + captured);
      records.push({ type: 'packet', time: bytes.readBigUInt64LE(at + 8), captured, wire, data });
      at += 24 + pad(captured);
    } else if (type === 2) {
      const [received, kernel, iface] = [8, 16, 24].map((o) => bytes.readBigUInt64LE(at + o));
      records.push({ type: 'loss', received, kernel, iface });
      at += 32;
    } else {
      assert.equal(type, 3, `record type ${type}`);
      const length = bytes.readUInt32LE(at + 16);
      const text = bytes.subarray(at + 20, at + 20 + length).toString('utf8');
      records.push({ type: 'end', reason: bytes[at + 8], text });
      at += 16 + pad(4 + length);
    }
  }
  return { header, records };
}

/** Runs the program; `during` gets the child once its header is out. */
function capture(args, during = () => {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(BIN, ['--interface', IF, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    let started = false;
    child.stdout.on('data', (chunk) => {
      out.push(chunk);
      if (!started && Buffer.concat(out).includes(10)) {
        started = true;
        during(child);
      }
    });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, err, ...decode(Buffer.concat(out)) }));
  });
}

/** Sends a datagram to the peer's port 9 every 200 ms until `stop` is called. */
function datagrams() {
  if (!PEER) return () => {};
  const socket = createSocket(PEER.includes(':') ? 'udp6' : 'udp4');
  const timer = setInterval(() => socket.send(Buffer.from('masscan-capture'), 9, PEER), 200);
  return () => { clearInterval(timer); socket.close(); };
}

test('the header says what was opened, and seconds end it well', { skip }, async () => {
  const stop = datagrams();
  const run = await capture(['--seconds', '3', '--filter', 'udp port 9', '--latency', '50']);
  stop();
  assert.equal(run.code, 0, run.err);
  const { header, records } = run;
  assert.equal(header.schema, 'masscan.capture/v1');
  assert.equal(header.interface, IF);
  assert.equal(header.filter, 'udp port 9');
  assert.ok(header.instructions > 0);
  assert.ok(header.link.name.length > 0);
  assert.deepEqual(header.latency, { immediate: false, ms: 50 });
  const end = records.at(-1);
  assert.deepEqual([end.type, end.reason], ['end', 2]);
  const losses = records.filter((r) => r.type === 'loss');
  // One a second, and one at the end.
  assert.ok(losses.length >= 3, `${losses.length} loss records`);
  for (const loss of losses) assert.notEqual(loss.received, UNKNOWN);
  const packets = records.filter((r) => r.type === 'packet');
  if (PEER) assert.ok(packets.length > 0, 'the datagrams were captured');
  for (const packet of packets) {
    assert.ok(packet.captured <= packet.wire && packet.captured <= header.snaplen.effective);
    assert.ok(packet.data.includes(Buffer.from('masscan-capture')));
  }
});

test('SIGTERM ends a capture that waits for packets', { skip }, async () => {
  const started = Date.now();
  const run = await capture(['--filter', 'udp port 9 and udp port 10'], (child) => {
    setTimeout(() => child.kill('SIGTERM'), 300);
  });
  assert.equal(run.code, 0, run.err);
  assert.deepEqual([run.records.at(-1).type, run.records.at(-1).reason], ['end', 1]);
  assert.ok(Date.now() - started < 3000, 'it stops within its latency');
});

test('immediate mode and a small snaplen are honoured or named', { skip }, async () => {
  const stop = datagrams();
  const run = await capture(['--seconds', '2', '--immediate', '--snaplen', '64', '--filter', 'udp']);
  stop();
  assert.equal(run.code, 0, run.err);
  const named = run.header.unsupported.map((u) => u.setting);
  assert.ok(run.header.latency.immediate);
  assert.ok(run.header.snaplen.effective <= 64 || named.includes('snaplen'));
  for (const packet of run.records.filter((r) => r.type === 'packet')) {
    assert.ok(packet.captured <= run.header.snaplen.effective);
  }
});
