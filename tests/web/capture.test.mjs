// The packet runtime's pages in a real Chrome, against a real masscand with the shipped handler
// packages: a capture is planned, started and read as it comes, a rule's handler is replaced, the
// handlers and their revisions are browsed, and what a handler says is shown as bounded text, never
// as markup. Nothing here transmits: a capture replays a recording. The last test refuses any line
// of capture.js nothing ran.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { browser, closeAll, coverage, misfits, open, pair, root, save, serve, shot } from './harness.mjs';

let server;
let chrome;
before(async () => {
  // A stored record that was damaged on disk: the server refuses it, keeps the rest, and says so.
  const damaged = (state) => {
    mkdirSync(join(state, 'extensions/ids'), { recursive: true });
    writeFileSync(join(state, 'extensions/ids/damaged'), 'not a record\n');
  };
  [server, chrome] = await Promise.all([serve('--handlers', join(root, 'handlers'), '--allow-handlers', damaged), browser()]);
  await api('/api/v1/extensions', 'POST', { package: hostile('1.0.0') });
  await api('/api/v1/extensions', 'POST', { package: slow });
  await api('/api/v1/extensions', 'POST', { package: slowToo });
});
afterEach(closeAll);
after(async () => { await chrome?.close(); await server?.stop(); });

const recording = (path) => readFileSync(join(root, 'handlers', path));
/** One recording's packets `times` times over, as one recording. */
const repeated = (path, times) => Buffer.concat([recording(path), ...Array.from({ length: times - 1 }, () => recording(path).subarray(24))]).toString('base64');
const api = async (path, method = 'GET', body = undefined) => {
  const answer = await fetch(`${server.url}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const value = await answer.json();
  if (!answer.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value)}`);
  return value;
};
const started = (body) => api('/api/v1/captures', 'POST', body);
const ended = async (session) => {
  for (let i = 0; i < 2400; i += 1) {
    const s = await api(`/api/v1/captures/${session}`);
    if (s.state === 'ended') return s;
    await new Promise((r) => { setTimeout(r, 50); });
  }
  throw new Error(`${session} did not end`);
};

/** A package as extend::package::pack writes it: per file its name's length, name, length, bytes. */
function pack(files) {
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
function rhai(id, code, { version = '1.0.0', batch = 64, queue = 16 } = {}) {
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

/** Says, for every packet, text a page must not take for markup, with a control character, too long. */
const hostile = (version) => rhai('hostile', [
  'fn handle(records) {', '    let long = "";', '    for i in 0..600 { long += "y"; }', '    let said = [];',
  '    for r in records { said.push(#{ kind: "said", record: r.index, fields: #{ name: "<img src=x onerror=globalThis.hacked=1>\\u001b[31m\\u202egnp.exe" + long } }); }',
  '    said', '}', ''].join('\n'), { version });
/** Takes one packet at a time and works on each, so a replay through it runs long enough to act on. */
const slow = rhai('slow', 'fn handle(records) { let n = 0; for i in 0..200000 { n += i; } [] }\n', { batch: 1, queue: 1 });
/** The same work under another name: a generation that replaces slow and still runs long. */
const slowToo = rhai('slow-too', 'fn handle(records) { let n = 0; for i in 1..200001 { n += i; } [] }\n', { batch: 1, queue: 1 });


test('a capture is planned as a graph, started, and read once it ended', async () => {
  const { page, faults } = await open(chrome, `${server.url}/#/captures?handler=packet-meta&filter=tcp`);
  await page.getByRole('heading', { name: 'Start a capture' }).waitFor();
  await page.locator('input[type=file]').first().setInputFiles(join(root, 'handlers/packet-meta/mixed.pcap'));
  // The example's rules would take the place of the one handler asked for.
  await page.locator('#f-rules').fill('');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const graph = page.getByRole('img', { name: 'The stages of the capture and the rules they feed' });
  await graph.locator('canvas').first().waitFor();
  await page.getByText('decode: takes').first().waitFor();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForURL(/#\/captures\/c\d+-/);
  await page.locator('#state', { hasText: 'ended' }).waitFor();
  await page.locator('#events-state', { hasText: /events shown, the newest last\.$/ }).waitFor();
  assert.ok(await page.locator('#events tbody tr', { hasText: 'masscan.session' }).count() >= 2);
  await page.getByRole('link', { name: 'packet-meta r1', exact: true }).waitFor();
  // The counters are a grid of names and values: the six frames of the recording, all matched.
  const counted = await page.locator('#counters > div').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.querySelector('dt').textContent, e.querySelector('dd').textContent])));
  assert.equal(counted.frames, '6');
  assert.equal(counted['dns unparsed'], '0');
  // A recording cannot know what a kernel dropped: the page says unknown, not 0.
  const lost = await page.locator('#loss > div').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.querySelector('dt').textContent, e.querySelector('dd').textContent])));
  assert.deepEqual(lost, { 'received by the system': 'unknown', 'dropped by the kernel': 'unknown', 'dropped by the interface': 'unknown' });
  await shot(page, 'capture-ended');
  await pair(page, 'app-capture');
  // The list leads back to it.
  await page.getByRole('link', { name: 'Captures', exact: true }).click();
  await page.getByRole('region', { name: 'Captures' }).getByRole('link').first().waitFor();
  // A live source says what the system lost, which a recording cannot. No interface is named for a
  // live capture here, so the server's answer is changed on its way to show how numbers read.
  const status = /\/web\/v1\/captures\/c[^/?]+$/;
  await page.route(status, async (route) => {
    const response = await route.fetch();
    const view = await response.json();
    await route.fulfill({ response, json: { ...view, counters: { ...view.counters, broken: 3 }, loss: { received: 1234567, kernel: 12, interface: null } } });
  });
  await page.getByRole('region', { name: 'Captures' }).getByRole('link').first().click();
  await page.locator('#loss dd', { hasText: '1,234,567' }).waitFor();
  const told = await page.locator('#loss > div').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.querySelector('dt').textContent, e.querySelector('dd').textContent])));
  assert.deepEqual(told, { 'received by the system': '1,234,567', 'dropped by the kernel': '12', 'dropped by the interface': 'unknown' });
  // A counter of what went wrong is marked once it is more than 0, the others are not.
  const tones = await page.locator('#counters > div').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.querySelector('dt').textContent, e.dataset.tone])));
  assert.equal(tones.broken, 'warn');
  assert.equal(tones.frames, 'none');
  assert.equal(tones.cut, 'none', 'a counter of what went wrong at 0 is not marked');
  await page.unroute(status);
  assert.deepEqual(faults, []);
});

test('a running rule gets another handler as a new generation; a stale choice is refused and read again', async () => {
  const { session } = await started({ data: repeated('packet-meta/mixed.pcap', 400), handler: 'slow' });
  const { page, faults } = await open(chrome, `${server.url}/#/captures/${session}`);
  await page.locator('#state', { hasText: 'running' }).waitFor();
  await page.getByRole('link', { name: 'slow r1', exact: true }).waitFor();
  // Another caller replaces it first: the page still offers generation 1, and is told.
  const { rules: [{ rule }] } = await api(`/api/v1/captures/${session}`);
  await api(`/api/v1/captures/${session}/rules/${rule}`, 'POST', { handler: 'slow-too', 'expected-generation': 1 });
  const choice = page.getByLabel(/^Handler for /);
  await choice.selectOption('null');
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'conflict' }).waitFor();
  await page.getByRole('link', { name: 'slow-too r1', exact: true }).waitFor();
  await page.getByLabel(/^Handler for /).selectOption('null');
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await page.getByRole('status').filter({ hasText: /runs generation 3/ }).waitFor();
  await page.getByRole('link', { name: 'null r1', exact: true }).waitFor();
  await shot(page, 'capture-replaced');
  // The capture ends on its own once the new handler takes the rest, and the page sees it.
  await page.locator('#state', { hasText: 'ended' }).waitFor({ timeout: 120_000 });
  assert.deepEqual(faults.filter((f) => !/status of 4\d\d/.test(f)), []);
});

test('a running capture is paused, read on, exported and stopped from the page', async () => {
  const { session } = await started({ data: repeated('packet-meta/mixed.pcap', 400), handler: 'slow' });
  const { page, faults } = await open(chrome, `${server.url}/#/captures/${session}`);
  await page.locator('#state', { hasText: 'running' }).waitFor();
  await page.getByRole('button', { name: 'Pause reading' }).click();
  await page.locator('#events-state', { hasText: 'paused' }).waitFor();
  await page.locator('#events-state[data-reading=paused]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: 'Go on reading' }).click();
  await page.locator('#events-state[data-reading=on]').waitFor({ state: 'attached' });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export what is shown' }).click();
  assert.match((await download).suggestedFilename(), /\.ndjson$/);
  await page.getByRole('button', { name: 'Stop the capture' }).click();
  await page.locator('#state', { hasText: 'ended' }).waitFor();
  await page.locator('#events tbody tr', { hasText: 'masscan.session' }).nth(1).waitFor();
  assert.deepEqual(faults, []);
});

test('what a handler says is bounded text marked untrusted, and what the page or server let go is said', async () => {
  const { session } = await started({ data: repeated('packet-meta/mixed.pcap', 120), handler: 'hostile', retention: { events: 600 } });
  await ended(session);
  const { page, faults } = await open(chrome, `${server.url}/#/captures/${session}`);
  const row = page.locator('#events tbody tr', { hasText: 'said' }).first();
  await row.waitFor();
  const text = await row.textContent();
  assert.ok(text.includes('<img src=x onerror=globalThis.hacked=1>'), text);
  assert.ok(text.includes('\\u001b[31m'), 'a control character is shown as its code');
  assert.ok(text.includes('\\u202egnp.exe'), 'a mark that turns the text around is shown as its code');
  assert.match(text, /more\)/, 'a long field is cut');
  assert.ok(text.includes('untrusted'));
  assert.equal(await page.evaluate(() => globalThis.hacked), undefined);
  assert.equal(await row.locator('img').count(), 0);
  await page.locator('#events-state', { hasText: /older left the page; \d+ the server no longer held\./ }).waitFor();
  assert.equal(await page.locator('#events tbody tr').count(), 500);
  assert.deepEqual(faults, []);
});

test('the handlers are listed with what was refused, and one shows its revisions, activations and rollback', async () => {
  const { page, faults } = await open(chrome, `${server.url}/#/handlers`);
  const list = page.getByRole('region', { name: 'Handlers' });
  for (const id of ['null', 'packet-meta', 'talkers', 'dns-observer', 'http-observer', 'always-fails']) await list.getByRole('link', { name: id, exact: true }).waitFor();
  await page.getByRole('alert').filter({ hasText: 'ids/damaged' }).waitFor();
  await list.getByRole('link', { name: 'dns-observer', exact: true }).click();
  await page.getByRole('heading', { name: 'Handler dns-observer' }).waitFor();
  await page.getByRole('region', { name: 'What it is' }).getByText('dns', { exact: true }).waitFor();
  await page.getByText('Activations, oldest first: r1.').waitFor();
  // One revision has nothing to go back to: said, and nothing changes.
  await page.getByRole('button', { name: 'Roll back' }).click();
  await page.getByRole('alert').waitFor();
  // A second revision; rolling back and activating again are new activations.
  await api('/api/v1/extensions', 'POST', { package: hostile('2.0.0') });
  await page.goto(`${server.url}/#/handlers/hostile`);
  await page.getByText('Activations, oldest first: r1 → r2.').waitFor();
  await page.getByRole('button', { name: 'Roll back' }).click();
  await page.getByText('Activations, oldest first: r1 → r2 → r1.').waitFor();
  await page.getByRole('button', { name: 'Activate' }).click();
  await page.getByText('Activations, oldest first: r1 → r2 → r1 → r2.').waitFor();
  await page.goto(`${server.url}/#/handlers/nobody`);
  await page.getByRole('alert').filter({ hasText: 'no handler nobody' }).waitFor();
  assert.deepEqual(faults.filter((f) => !/status of 4\d\d/.test(f)), []);
});

test('the pages fit a phone and a wide screen', async () => {
  const { session } = await started({ data: recording('dns-observer/lookups.pcap').toString('base64'), handler: 'dns-observer' });
  await ended(session);
  for (const hash of [`#/captures/${session}`, '#/handlers', '#/handlers/dns-observer', '#/captures']) {
    const { page, close } = await open(chrome, `${server.url}/${hash}`, { viewport: { width: 390, height: 844 } });
    await page.locator('#main h2').first().waitFor();
    assert.deepEqual(await misfits(page), [], hash);
    if (hash === `#/captures/${session}`) await shot(page, 'capture-phone');
    await close();
  }
});

test('every line of the capture pages was run by a test above', () => {
  const c = coverage(['capture.js']);
  save('coverage-capture.json', c.files);
  assert.deepEqual(c.missed, []);
});
