// The recordings the packet benchmark builds, and how its floors judge a run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cases, flows, frames, replayed, short } from './capture.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const mixed = readFileSync(join(root, 'handlers/packet-meta/mixed.pcap'));

test('a replayed recording has the records asked for, in order, with times that run on', () => {
  const out = replayed(mixed, 13);
  const records = frames(out);
  assert.equal(records.length, 13);
  assert.deepEqual(out.subarray(0, 24), mixed.subarray(0, 24));
  assert.deepEqual(records[6].subarray(16), frames(mixed)[0].subarray(16));
  assert.deepEqual(records.map((r) => r.readUInt32LE(4)), [...Array(13).keys()]);
});

test('a flow recording has as many flows as datagrams, all in 198.18.0.0/15', () => {
  const records = frames(flows(40_000));
  const keys = new Set(records.map((r) => `${r.readUInt32BE(16 + 26)}:${r.readUInt16BE(16 + 34)}`));
  assert.equal(keys.size, 40_000);
  assert.ok(records.every((r) => r.readUInt32BE(16 + 26) >>> 17 === 0xc612 >>> 1 && r.readUInt16BE(16 + 40) === 0));
});

test('the cases cover every first-party handler with a recording, and a quick run is smaller', () => {
  const full = cases(false);
  const handlers = JSON.parse(readFileSync(join(root, 'tests/bench/floors.json'), 'utf8')).capture;
  assert.deepEqual(full.map((c) => c.name), Object.keys(handlers));
  for (const [i, c] of cases(true).entries()) assert.ok(c.data.length < full[i].data.length, c.name);
  assert.ok(full.every((c) => c.data.length * 4 / 3 <= 16 << 20), 'each fits one capture.start');
});

test('a figure below its floor, above an at-most bound, or not measured is named', () => {
  const floors = { capture: { a: { 'frames-per-second': 10, 'at-most-dropped': 0 }, b: { evicted: 3 } } };
  assert.deepEqual(short({ a: { 'frames-per-second': 10, dropped: 0 }, b: { evicted: 3 } }, floors), []);
  assert.deepEqual(short({ a: { 'frames-per-second': 9, dropped: 2 } }, floors), [
    'a: frames-per-second is 9, and the floor allows at least 10',
    'a: dropped is 2, and the floor allows at most 0',
    'b: not measured',
  ]);
  assert.deepEqual(short({ a: { dropped: 0 }, b: { evicted: 3 } }, floors), ['a: frames-per-second is undefined, and the floor allows at least 10']);
});
