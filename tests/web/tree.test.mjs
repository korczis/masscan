// The tree of what scans found, without a browser: web/src/tree.js against the answers of the model in
// proofs/, of which Lean proves that nothing is lost and nothing counts twice, and at its edges.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { alike, asks, block, changes, complete, covers, findings, largest, lines, mayAsk, network, networks, open, pageOf, perPort, planned, said, spans, to } from '../../web/src/tree.js';

const cases = JSON.parse(readFileSync(join(fileURLToPath(import.meta.url), '../../fixtures/tree.json'), 'utf8'));
const record = ([host, port], more) => ({ ip: `10.0.0.${host}`, port, proto: 'tcp', time: 1, status: 'open', reason: 'syn-ack', ttl: 64, ...more });
const found = (records) => { const { hosts, add } = findings(); records.forEach((r) => add(record(r))); return [...hosts.values()]; };
const pairs = (hosts) => hosts.flatMap((x) => open(x).map((p) => `${x.ip} ${p.name}`)).sort();
const named = (all) => all.map(([host, port]) => `10.0.0.${host} tcp/${port}`).sort();

test('what is found is what the proved model finds: each open port once, none lost', () => {
  assert.equal(cases.length, 60);
  for (const c of cases) {
    const hosts = found(c.records);
    assert.deepEqual(pairs(hosts), named(c.findings));
    assert.equal(perPort(hosts).reduce((n, [, k]) => n + k, 0), c.findings.length, 'the sums of the ports are the open ports');
  }
});

test('two scans differ as the proved model says, and a port one of them never asked is not called gone', () => {
  let some = 0;
  for (const c of cases) {
    const ports = [0, 1, 2, 3, 4].filter((p) => p !== c.never).join(',');
    // Either scan may be the one that never asked.
    for (const [a, b] of [['0-4', ports], [ports, '0-4']]) {
      const all = changes({ hosts: found(c.others), ports: a }, { hosts: found(c.records), ports: b });
      const of = (is) => all.filter((x) => x.is === is).map((x) => `${x.ip} ${x.name}`).sort();
      assert.deepEqual([of('opened'), of('gone')], [named(c.opened), named(c.gone)]);
      some += all.length;
    }
  }
  assert.ok(some > 100, 'the cases differ');
  assert.deepEqual(changes({ hosts: found([[1, 22]]), ports: 'O:1' }, { hosts: [], ports: 'O:1' }), [], 'what cannot be told is not claimed');
});

test('the lines and pages of the tree are those of the proved model', () => {
  for (const c of cases) {
    const all = lines(c.groups.map((some, i) => [i, some]), (name) => name !== c.never);
    assert.deepEqual(all.map((l) => ('x' in l ? { item: l.x } : { group: l.name })), c.lines);
    const rows = Array.from({ length: c.length }, (_, i) => i);
    assert.deepEqual(pageOf(rows, c.at, c.size), { first: c.first, page: c.page });
  }
  assert.deepEqual(pageOf([], -1), { first: 0, page: [] });
});

test('a record changes only what it says, and what a host says stays text', () => {
  const { hosts, add } = findings();
  add(record([1, 22], { time: 5 }));
  add(record([1, 22], { status: undefined, service: 'ssh', banner: 'SSH-2.0 <b>', time: 3 }));
  const one = hosts.get('10.0.0.1');
  assert.deepEqual([one.first, one.version, said(one)], [3, 2, ['22 ssh: SSH-2.0 <b>']]);
  add(record([1, 22]));
  assert.equal(one.version, 2, 'the same answer again redraws nothing');
  add(record([1, 22], { status: 'closed', reason: 'rst' }));
  assert.deepEqual([one.version, open(one).length], [3, 0]);
});

test('a network is its ranges in one order, and only a whole scan that sent speaks for it', () => {
  const job = (created, ranges, more) => ({ created, state: 'succeeded', partial: false, plan: { ranges, transmits: true }, ...more });
  const jobs = [job(1, ['10.0.2.0/24', '10.0.0.0/24']), job(3, ['10.0.0.0/24', '10.0.2.0/24']), job(2, ['10.0.10.0/24'])];
  assert.deepEqual([...networks(jobs)].map(([name, some]) => [name, some.map((j) => j.created)]), [['10.0.0.0/24, 10.0.2.0/24', [3, 1]], ['10.0.10.0/24', [2]]]);
  assert.equal(network(jobs[0]), network(jobs[1]));
  assert.deepEqual([{}, { partial: true }, { state: 'cancelled' }, { plan: { transmits: false } }, { plan: { transmits: true, whole: true } }, { plan: { transmits: true, whole: false } }, { operation: 'scan.resume' }].map((more) => complete(job(1, ['10.0.0.1'], more))),
    [true, false, false, false, true, false, false], 'a shard and the rest of a scan speak for no network');
});

test('ports and ranges are read as masscan writes them', () => {
  assert.deepEqual(planned('80,U:53-54,S:9,T:22'), ['sctp/9', 'tcp/22', 'tcp/80', 'udp/53', 'udp/54']);
  assert.deepEqual([planned('1-17'), planned('1-10,20-30'), planned('O:47'), planned('')], [null, null, null, null]);
  assert.equal(planned('1-16').length, 16);
  assert.deepEqual([asks('80,I:0', 'tcp/80'), asks('I:0,8', 'tcp/8'), asks('I:0,T:22', 'tcp/22'), planned('80,I:0')], [true, false, true, null], 'what has no port hides none that has');
  assert.deepEqual([mayAsk('80', 'tcp/80'), mayAsk('80', 'tcp/81'), mayAsk('80,I:0', 'icmp/0')], [true, false, true]);
  assert.deepEqual([alike('1-10', '10-20'), alike('1-10', '11-20'), alike('53', 'U:53'), alike('80,I:0', '80'), alike('I:0', 'I:0')], [true, false, false, true, false]);
  assert.deepEqual([largest([]), largest([1, 3, 2], 5), largest(Array.from({ length: 300_000 }, (_, i) => i))], [-Infinity, 5, 299_999]);
  assert.deepEqual([asks('22,U:53', 'udp/53'), asks('22,U:53', 'tcp/53'), asks('1-100', 'tcp/9'), asks('10-20', 'tcp/9')], [true, false, true, false]);
  assert.deepEqual(spans(['10.0.0.0/30', '10.0.0.9', '10.0.1.0-10.0.1.4', 'fd00::/64']), [[167772160, 167772163], [167772169, 167772169], [167772416, 167772420]]);
  const plan = (...ranges) => ({ plan: { ranges } });
  assert.deepEqual([covers(plan('10.0.0.0/30'), '10.0.0.3'), covers(plan('10.0.0.0/30'), '10.0.0.4'), covers(plan('fd00::/64'), 'fd00::1'), covers(plan('10.0.0.0/8'), 'fd00::1')], [true, false, true, false]);
  assert.deepEqual([block('10.1.2.3'), block('fd00::1')], ['10.1.2.0/24', 'IPv6']);
});

test('every thing has one address, whatever its name holds', () => {
  for (const name of ['10.0.0.0/24, 10.0.2.0/24', 'tcp/22', 'fd00::1', 'a?b#c%d/e']) {
    const [, kind, id, ...rest] = to('networks', name).split('/');
    assert.deepEqual([kind, decodeURIComponent(id), rest], ['networks', name, []]);
    assert.ok(!/[?#]/.test(to('networks', name).slice(1)));
  }
});
