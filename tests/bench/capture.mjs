// What the packet runtime costs: each first-party handler over its own recording, replayed until it
// is a sizeable capture, and one recording with more flows than a session's flow table holds. The
// recordings are the real ones of handlers/, the ones the handlers' fixtures check; nothing is
// captured from a network and nothing transmits.
//
//   node tests/bench/capture.mjs [--quick]      prints the figures
//   import { capture } from './capture.mjs'     bench.mjs puts them in benchmarks.json
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

/** The records of a pcap file, each with its 16-byte header. */
export function frames(pcap) {
  const out = [];
  for (let at = 24; at + 16 <= pcap.length;) {
    const length = pcap.readUInt32LE(at + 8);
    out.push(pcap.subarray(at, at + 16 + length));
    at += 16 + length;
  }
  return out;
}

/** A pcap of `count` records: those of `pcap` again and again, their times running on. */
export function replayed(pcap, count) {
  const records = frames(pcap);
  const out = [pcap.subarray(0, 24)];
  for (let i = 0; i < count; i += 1) {
    const record = Buffer.from(records[i % records.length]);
    record.writeUInt32LE(Math.floor(i / 1e6), 0);
    record.writeUInt32LE(i % 1e6, 4);
    out.push(record);
  }
  return Buffer.concat(out);
}

/**
 * `count` UDP datagrams of the DNS recording, each from its own host and port: as many flows. A
 * microsecond apart, so none goes idle; past the table's room, the quietest are evicted.
 */
export function flows(count) {
  const pcap = readFileSync(join(root, 'handlers/dns-observer/lookups.pcap'));
  const udp = frames(pcap).find((r) => r.readUInt16BE(16 + 12) === 0x0800 && r[16 + 23] === 17);
  const out = [pcap.subarray(0, 24)];
  for (let i = 0; i < count; i += 1) {
    const record = Buffer.from(udp);
    record.writeUInt32LE(0, 0);
    record.writeUInt32LE(i % 1e6, 4);
    record.writeUInt32BE(0xc6120000 + (i >>> 14), 16 + 26); // 198.18.0.0/15, for benchmarks
    record.writeUInt16BE(1024 + (i & 0x3fff), 16 + 34);
    record.writeUInt16BE(0, 16 + 40); // no UDP checksum, as IPv4 allows
    out.push(record);
  }
  return Buffer.concat(out);
}

const round = (n) => Number(n.toPrecision(3));

/** The cases: a handler, the recording it reads, and how many records of it a run replays. */
export function cases(quick) {
  const scale = quick ? 0.05 : 1;
  const own = (handler, file) => readFileSync(join(root, 'handlers', handler, file));
  return [
    { name: 'null', handler: 'null', note: 'WebAssembly, says nothing', data: replayed(own('packet-meta', 'mixed.pcap'), 100_000 * scale) },
    { name: 'packet-meta', handler: 'packet-meta', note: 'Rhai, one observation per packet', data: replayed(own('packet-meta', 'mixed.pcap'), 20_000 * scale) },
    { name: 'talkers', handler: 'talkers', note: 'Rhai, state per capture', data: replayed(own('talkers', 'scan.pcap'), 50_000 * scale) },
    { name: 'dns-observer', handler: 'dns-observer', note: 'Rhai over decoded DNS', data: replayed(own('dns-observer', 'lookups.pcap'), 20_000 * scale) },
    { name: 'http-observer', handler: 'http-observer', note: 'Rhai over reassembled HTTP', data: replayed(own('http-observer', 'exchange.pcap'), 20_000 * scale) },
    { name: 'flow eviction', handler: 'http-observer', note: 'more flows than the table holds', data: flows(quick ? 70_000 : 120_000) },
  ];
}

/**
 * Runs each case `times` times through capture.start on a server at `url`, and answers what a run
 * took, frames and bytes per second, and the counters of the last run.
 */
export async function capture(url, { quick = false, times = quick ? 1 : 5 } = {}) {
  const ask = async (path, body) => {
    const response = await fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const answer = await response.json();
    if (!response.ok) throw new Error(`${path}: ${JSON.stringify(answer)}`);
    return answer;
  };
  const out = {};
  for (const { name, handler, note, data } of cases(quick)) {
    const encoded = data.toString('base64');
    const ms = [];
    let view;
    for (let i = 0; i < times; i += 1) {
      const begun = performance.now();
      const { session } = await ask('/api/v1/captures', { data: encoded, handler });
      const end = performance.now() + 120_000;
      for (;;) {
        if (performance.now() > end) throw new Error(`${name}: the capture did not end in 120 s`);
        view = await (await fetch(`${url}/api/v1/captures/${session}`)).json();
        if (view.state === 'ended') break;
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
      ms.push(performance.now() - begun);
    }
    ms.sort((a, b) => a - b);
    const p50 = ms[Math.floor(ms.length / 2)];
    const { frames: count, flows: begun, evicted, records } = view.counters;
    out[name] = {
      handler, note, frames: count, bytes: data.length, flows: begun, evicted, records,
      dropped: view.rules.reduce((sum, r) => sum + r.dropped, 0), faults: view.rules.reduce((sum, r) => sum + r.faults, 0),
      ms: { n: ms.length, p50: round(p50), max: round(ms.at(-1)) },
      'frames-per-second': Math.round(count / (p50 / 1000)), 'megabytes-per-second': round(data.length / 1e6 / (p50 / 1000)),
    };
  }
  return out;
}

/** The figures that fall short of the floors in tests/bench/floors.json, in words. */
export function short(measured, floors = JSON.parse(readFileSync(join(root, 'tests/bench/floors.json'), 'utf8'))) {
  const said = [];
  for (const [name, floor] of Object.entries(floors.capture)) {
    const got = measured[name];
    if (!got) { said.push(`${name}: not measured`); continue; }
    for (const [figure, bound] of Object.entries(floor)) {
      const most = figure.startsWith('at-most-');
      const key = most ? figure.slice('at-most-'.length) : figure;
      const value = got[key];
      if (!(most ? value <= bound : value >= bound)) said.push(`${name}: ${key} is ${value}, and the floor allows ${most ? 'at most' : 'at least'} ${bound}`);
    }
  }
  return said;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { serve } = await import('../web/harness.mjs');
  const quick = process.argv.includes('--quick');
  const server = await serve('--handlers', join(root, 'handlers'));
  try {
    const measured = await capture(server.url, { quick });
    console.log(JSON.stringify(measured, null, 2));
    const below = quick ? [] : short(measured);
    for (const line of below) console.error(`bench: ${line}`);
    process.exitCode = below.length ? 1 : 0;
  } finally {
    await server.stop();
  }
}
