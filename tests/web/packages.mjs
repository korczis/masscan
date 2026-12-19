// Handler packages for the tests, as extend::package::pack writes them: what the browser tests and
// the journey over every surface install.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './harness.mjs';

/** A recording the shipped handlers carry, by its path under handlers/. */
export const recording = (path) => readFileSync(join(root, 'handlers', path));

/** A package as extend::package::pack writes it: per file its name's length, name, length, bytes. */
export function pack(files) {
  const parts = [];
  for (const [name, content] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const bytes = Buffer.from(content);
    const head = Buffer.alloc(4);
    head.writeUInt32LE(Buffer.byteLength(name));
    const size = Buffer.alloc(8);
    size.writeBigUInt64LE(BigInt(bytes.length));
    parts.push(head, Buffer.from(name), size, bytes);
  }
  return Buffer.concat(parts).toString('base64');
}

/** A Rhai packet handler of the tests, with a fixture of no packets that must say nothing. */
export function rhai(id, code, { version = '1.0.0', batch = 64, queue = 16 } = {}) {
  const manifest = [
    'schema: masscan.extension/v1', 'kind: packet-handler', `id: ${id}`, `version: ${version}`,
    `title: ${id}, a handler of the tests`, `description: The browser tests install ${id}.`,
    'runtime: rhai', 'abi: 1', 'entry: handler.rhai', `sha256: ${createHash('sha256').update(code).digest('hex')}`,
    'input: packet', 'links: [ethernet]', 'prefilter: ""', 'state: none', 'rights: []',
    'config:', '  type: object', '  additionalProperties: false', 'output:', '  type: object',
    'budget:', '  fuel: 2000000000', '  memory-pages: 256', `  batch-records: ${batch}`, '  batch-bytes: 1048576', '  output-bytes: 262144', `  queue-batches: ${queue}`,
    'fixtures:', '  - pcap: none.pcap', '    expect: none.json', 'bench: none.pcap', 'proofs: [generation]', '',
  ].join('\n');
  return pack({ 'manifest.yaml': manifest, 'handler.rhai': code, 'none.pcap': recording('packet-meta/mixed.pcap').subarray(0, 24), 'none.json': '[]' });
}
