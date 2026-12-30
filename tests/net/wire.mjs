// What really went over a network interface: tcpdump's capture, decoded as far as a scan's probes
// and their answers need it.
import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';

const hex = (b) => [...b].map((v) => v.toString(16).padStart(2, '0')).join('-');
const four = (b) => [...b].join('.');
const six = (b) => Array.from({ length: 8 }, (_, i) => b.readUInt16BE(i * 2).toString(16)).join(':');

/** The ones' complement sum of `parts`; 0xffff when the checksum in them is right. */
function sum(...parts) {
  let total = 0;
  for (const part of parts) for (let i = 0; i < part.length; i += 1) total += i % 2 ? part[i] : part[i] << 8;
  while (total > 0xffff) total = (total & 0xffff) + (total >>> 16);
  return total;
}

function tcp(b) {
  const header = (b[12] >> 4) * 4;
  const options = {};
  for (let at = 20; at < header && b[at] !== 0;) {
    if (b[at] === 1) { at += 1; continue; }
    const size = b[at + 1];
    if (!size) break;
    if (b[at] === 2) options.mss = b.readUInt16BE(at + 2);
    if (b[at] === 3) options.wscale = b[at + 2];
    if (b[at] === 4) options.sackok = true;
    if (b[at] === 8) options.tsecho = true;
    at += size;
  }
  return { sport: b.readUInt16BE(0), dport: b.readUInt16BE(2), flags: [...'FSRPA'].filter((_, i) => (b[13] >> i) & 1).join(''), options, payload: b.subarray(header) };
}

/** One frame, or null for what no test here looks at. */
export function decode(frame, time) {
  const out = { time, to: hex(frame.subarray(0, 6)), from: hex(frame.subarray(6, 12)), length: frame.length };
  let [at, type] = [14, frame.readUInt16BE(12)];
  if (type === 0x8100) [out.vlan, at, type] = [frame.readUInt16BE(14) & 0xfff, 18, frame.readUInt16BE(16)];
  const ip = frame.subarray(at);
  if (type === 0x0806) return { ...out, kind: 'arp', asks: ip.readUInt16BE(6) === 1, src: four(ip.subarray(14, 18)), dst: four(ip.subarray(24, 28)) };
  let [body, proto, addresses] = [];
  if (type === 0x0800) {
    const header = (ip[0] & 15) * 4;
    [body, proto, addresses] = [ip.subarray(header, ip.readUInt16BE(2)), ip[9], ip.subarray(12, 20)];
    Object.assign(out, { src: four(ip.subarray(12, 16)), dst: four(ip.subarray(16, 20)), ttl: ip[8] });
  } else if (type === 0x86dd) {
    [body, proto, addresses] = [ip.subarray(40, 40 + ip.readUInt16BE(4)), ip[6], ip.subarray(8, 40)];
    Object.assign(out, { src: six(ip.subarray(8, 24)), dst: six(ip.subarray(24, 40)), ttl: ip[7] });
  } else return null;
  const name = { 1: 'icmp', 6: 'tcp', 17: 'udp' }[proto] ?? `proto ${proto}`;
  Object.assign(out, { kind: name, body });
  if (name === 'tcp' || name === 'udp') out.right = sum(addresses, Buffer.from([0, proto, body.length >> 8, body.length & 255]), body) === 0xffff;
  if (name === 'tcp') Object.assign(out, tcp(body));
  if (name === 'udp') Object.assign(out, { sport: body.readUInt16BE(0), dport: body.readUInt16BE(2), payload: body.subarray(8) });
  if (name === 'icmp') out.type = body[0];
  return out;
}

/** The packets of a pcap file as far as it goes, and how many of its bytes they took. */
export function packets(file) {
  const little = file.readUInt32LE(0) === 0xa1b2c3d4;
  const number = (at) => (little ? file.readUInt32LE(at) : file.readUInt32BE(at));
  const out = [];
  let at = 24;
  while (at + 16 <= file.length && at + 16 + number(at + 8) <= file.length) {
    out.push({ time: number(at) * 1000 + number(at + 4) / 1000, frame: file.subarray(at + 16, at + 16 + number(at + 8)) });
    at += 16 + number(at + 8);
  }
  return { packets: out, read: at };
}

/** A pcap file of these Ethernet frames. */
export function pcap(frames) {
  const head = Buffer.alloc(24);
  [[0xa1b2c3d4, 0], [0x00040002, 4], [65535, 16], [1, 20]].forEach(([v, at]) => head.writeUInt32LE(v, at));
  return Buffer.concat([head, ...frames.flatMap((f) => {
    const h = Buffer.alloc(16);
    h.writeUInt32LE(f.length, 8);
    h.writeUInt32LE(f.length, 12);
    return [h, f];
  })]);
}

/** Listens on `adapter` until `stop`. `host` takes the markers that say how far the capture is. */
export async function listen(adapter, host) {
  // Without a buffer of its own size, tcpdump on Linux has room for 32 packets, fewer than a burst.
  const room = process.platform === 'linux' ? ['-B', '32768'] : [];
  const child = spawn('tcpdump', ['-i', adapter, '-n', '-U', '--immediate-mode', ...room, '-s', '0', '-w', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const seen = [];
  let [left, started, said] = [Buffer.alloc(0), false, ''];
  child.stdout.on('data', (chunk) => {
    left = Buffer.concat([left, chunk]);
    if (left.length < 24) return;
    const { packets: whole, read } = packets(left);
    for (const { frame, time } of whole) {
      const packet = frame.length > 14 && decode(frame, time);
      if (packet) seen.push(packet);
    }
    left = Buffer.concat([left.subarray(0, 24), left.subarray(read)]);
  });
  await new Promise((resolve, reject) => {
    child.stderr.on('data', (text) => { said += text; if (!started && /listening on/.test(said)) { started = true; resolve(); } });
    child.once('exit', (code) => reject(new Error(`tcpdump ended with ${code}: ${said}`)));
  });
  let marks = 0;
  /** Returns once everything sent before this call is in `seen`: a datagram of ours came after it. */
  async function caughtUp() {
    const mark = Buffer.from(`mark ${process.pid} ${marks += 1}`);
    const socket = createSocket('udp4');
    const end = performance.now() + 10_000;
    try {
      while (!seen.some((p) => p.payload?.equals(mark))) {
        if (performance.now() > end) throw new Error('the capture does not see this host\'s own datagrams');
        await new Promise((resolve, reject) => { socket.send(mark, 9, host, (e) => (e ? reject(e) : resolve())); });
        await new Promise((resolve) => { setTimeout(resolve, 25); });
      }
    } finally { socket.close(); }
  }
  /** Ends the capture and returns how many packets it lost; a check that missed one is no finding. */
  const stop = async () => {
    await new Promise((resolve) => { child.once('close', resolve); child.kill(); });
    return Number(said.match(/(\d+) packets? dropped by kernel/)?.[1] ?? NaN);
  };
  return { seen, caughtUp, stop };
}
