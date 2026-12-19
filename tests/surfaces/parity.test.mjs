// One operation, five ways to ask for it, one answer. Every operation, and then every option of a
// scan, is sent over HTTP, MCP (the official SDK), native WebMCP, GraphQL and the command line of a
// running server; the answers must agree. Nothing here transmits: scans are offline, options are echoed.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { graph } from '../../web/src/webmcp.js';
import { root, save, serve } from '../web/harness.mjs';
import { agent, doors, left, program, tool as named, tools } from './doors.mjs';

let server;
let open;
let surfaces;
let options;

/** What GraphQL should answer when HTTP answers this: its spelling, and null for what is absent. */
const spelled = (answer, { outputSchema }) => (answer.error ? answer : graph(answer, outputSchema));
const present = (value) => {
  if (Array.isArray(value)) return value.map(present);
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, present(v)])) : value;
};

/** An answer fit to be shown: long lists cut, nothing of the machine it was measured on. */
const shorter = (value) => {
  if (Array.isArray(value)) return value.slice(0, 3).map(shorter);
  if (typeof value === 'string' && value.length > 600) return `${value.slice(0, 600)} ...`;
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shorter(v)])) : value;
};
const shown = (id, answer) => {
  const text = JSON.stringify(answer).replaceAll(root.replace(/\/$/, ''), '/opt/masscan').replaceAll(server.dir, '/var/lib/masscand');
  const ownMachine = id.startsWith('system.adapter') || /\/(Users|home|private)\//.test(text);
  const cut = JSON.stringify(shorter(JSON.parse(text)));
  return ownMachine ? {} : { answer: JSON.parse(cut), cut: cut.length < text.length };
};

/** An answer without what differs between two equal requests. */
const masks = new Set(['id', 'caller', 'created', 'started', 'finished', 'time', 'label', 'deleted', 'jobs', 'events', 'cursor', 'fingerprint', 'progress', 'adapter-port', 'adapterPort', 'next', 'ms', 'session', 'captures']);
const plain = (value, key) => {
  if (masks.has(key)) return typeof value;
  if (Array.isArray(value)) return value.map((v) => plain(v));
  // Sorted, because the order of keys says nothing and not every surface keeps the same one.
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((k) => [k, plain(value[k], k)]));
  return typeof value === 'string' ? value.replace(/(adapter-port|seed|adapter-ip) = .*/g, '$1 = x') : value;
};

before(async () => {
  server = await serve('--allow-scripts', '--handlers', join(root, 'handlers'));
  open = await doors(server);
  ({ surfaces } = open);
  ({ options } = await surfaces.http(named('contract.options'), {}));
});
after(async () => { await open?.close(); await server?.stop(); });

const offline = { range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0, seed: 1 };
async function finished(input) {
  const { job } = await surfaces.http(named('scan.run'), input);
  return job.id;
}

/** A capture session that replayed its example to the end, so that every surface reads the same. */
async function replayed() {
  const start = named('capture.start');
  const { session } = await surfaces.http(start, start.inputSchema.examples[0]);
  // A replay ends by itself; stopping it could cut it short, so its end is waited for, 10 s at most.
  for (let tries = 0; tries < 200; tries += 1) {
    if ((await surfaces.http(named('capture.status'), { session })).state === 'ended') return session;
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
  throw new Error(`capture ${session} did not end`);
}

test('every operation answers the same on every surface', async (t) => {
  const seen = {};
  for (const tool of tools) {
    const { id } = tool.route;
    await t.test(id, async () => {
      const answers = {};
      let first;
      for (const [surface, ask] of Object.entries(surfaces)) {
        const input = { ...(tool.inputSchema.examples?.[0] ?? {}) };
        if (tool.inputSchema.required?.includes('job')) input.job = await finished({ ...offline, 'output-format': 'binary' });
        if (id === 'jobs.artifact') input.name = 'scan.binary';
        if (tool.inputSchema.required?.includes('session')) input.session = await replayed();
        const answer = await ask(tool, input);
        first ??= answer;
        answers[surface] = plain(answer);
      }
      // What a machine measures or lists is not the same twice; that it answers is the point.
      const loose = ['system.benchmark', 'system.selftest'].includes(id);
      for (const [surface, answer] of Object.entries(answers)) {
        const [got, want] = surface === 'graphql' ? [present(answer), present(spelled(answers.http, tool))] : [answer, answers.http];
        if (loose) assert.deepEqual(Object.keys(got), Object.keys(want), surface);
        else assert.deepEqual(got, want, surface);
      }
      seen[id] = { surfaces: Object.keys(answers), refused: answers.http.error?.code ?? null, ...shown(id, first) };
    });
  }
  assert.equal(Object.keys(seen).length, tools.length);
  save('parity-operations.json', seen);
});

/** The option as a person would type it. */
function typed(option, value) {
  const name = `--${option.name}`;
  const file = (data) => {
    const path = join(server.dir, `given-${option.name}`);
    writeFileSync(path, option.content ? Buffer.from(data, 'base64') : data);
    return path;
  };
  if (value === true) return option.schema.anyOf ? [name, 'true'] : [name];
  if (option.encode === 'indexed-port') return value.flatMap(({ port, data }) => [`${name}[${port}]`, option.use === 'content' ? file(data) : data]);
  if (option.use === 'content') return [name, file(value)];
  return [value].flat().flatMap((v) => [name, String(v)]);
}

test('every option of a scan arrives the same from every surface', async () => {
  const echo = named('config.echo');
  const inputs = options.filter((o) => ['input', 'content', 'artifact'].includes(o.use));
  const declared = Object.keys(echo.inputSchema.properties).filter((name) => name !== 'all');
  assert.deepEqual(inputs.map((o) => o.name).sort(), declared.sort());
  const wrong = [];
  const understood = {};
  for (const option of inputs) {
    const value = typeof option.example === 'boolean' ? true : option.example;
    const input = { range: ['10.0.0.0/30'], [option.name]: value };
    const answers = await Promise.all([surfaces.http(echo, input), surfaces.mcp(echo, input), surfaces.webmcp(echo, input), surfaces.graphql(echo, input),
      program('config', 'echo', '--server', server.url, ...(option.name === 'range' ? [] : ['10.0.0.0/30']), ...typed(option, value)).then(JSON.parse)]);
    const [http, ...others] = answers.map((a) => JSON.stringify(plain(a)).replaceAll(/\/tmp\/[0-9a-f]{16}\//g, '/tmp/x/'));
    // A masscan that finds no Lua library cannot be asked about a script; CI has one.
    const blocked = option.name === 'script' && answers[0].error?.code === 'prerequisite_missing';
    if (others.some((o) => o !== http) || (answers[0].error && !blocked)) wrong.push({ option: option.name, value, answers: [http, ...others] });
    understood[option.name] = blocked ? 'blocked: no Lua 5.3 library on this host' : answers.filter((a) => !a.error).length;
  }
  save('parity-options.json', understood);
  assert.deepEqual(wrong, []);
});

test('a tool nobody called and a parameter nobody sent are both found', () => {
  const shown = [['system.version', []], ['jobs.get', ['job']]];
  const used = { http: { 'system.version': new Set(), 'jobs.get': new Set(['job']) }, mcp: { 'jobs.get': new Set() } };
  assert.deepEqual(left(shown, used, ['http']), []);
  assert.deepEqual(left(shown, used, ['http', 'mcp', 'cli'], ['http', 'mcp']), [
    'system.version was not called over mcp', 'jobs.get job over mcp', 'system.version was not called over cli', 'jobs.get was not called over cli',
  ]);
});

test('the official client works over standard streams too', async () => {
  const child = await agent(null, ['--masscan', join(root, 'bin/masscan'), '--state-dir', join(server.dir, 'stdio')]);
  const listed = await child.listTools();
  assert.deepEqual(listed.tools.map((t) => t.name), tools.map((t) => t.name));
  const steps = [];
  const result = await child.callTool({ name: 'masscan_scan_stream', arguments: offline }, undefined, { onprogress: (p) => steps.push(p.progress) });
  assert.equal(result.structuredContent.job.state, 'succeeded');
  assert.ok(steps.length > 3);
  const { contents } = await child.readResource({ uri: 'masscan://system/status' });
  assert.equal(JSON.parse(contents[0].text).name, 'masscand');
  await child.close();
});
