// The web interface and the WebMCP tools in a real Chrome, against a real masscand and masscan.
// Every scan here is offline. The last test refuses any line of the page's scripts nothing ran.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { browser, closeAll, coverage, load, misfits, open, root, save, serve, shot, until } from './harness.mjs';

const contract = JSON.parse(readFileSync(join(root, 'docs/generated/webmcp.json'), 'utf8'));
// Options that take a switch or a word, one given each way.
const eitherOr = Object.fromEntries(Object.entries(contract.tools.find((t) => t.name === 'masscan_config_echo').inputSchema.properties)
  .filter(([, s]) => s.anyOf?.some((k) => k.type === 'boolean')).map(([name], i) => [name, i ? 'false' : 'true']));
let server;
let chrome;

before(async () => { [server, chrome] = await Promise.all([serve(), browser()]); });
afterEach(closeAll);
after(async () => { await chrome?.close(); await server?.stop(); });

const ready = (page) => page.waitForFunction(() => document.getElementById('readiness').textContent && document.querySelector('#main h2'));
const visit = async (page, hash) => {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction((h) => location.hash === h && document.querySelector('#main h2, #main [role=alert]'), hash);
};
const use = (page, name, input) => page.evaluate(async ([n, i]) => {
  const tool = (await document.modelContext.getTools()).find((t) => t.name === n);
  return JSON.parse(await document.modelContext.executeTool(tool, i));
}, [name, input]);

test('every tool of the contract is registered natively, and only those', async () => {
  const { page, faults, close } = await open(chrome, server.url);
  await ready(page);
  const tools = await page.evaluate(async () => (await document.modelContext.getTools()).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })));
  assert.deepEqual(tools.map((t) => t.name).sort(), contract.tools.map((t) => t.name).sort());
  const scan = tools.find((t) => t.name === 'masscan_scan_start');
  const schema = typeof scan.inputSchema === 'string' ? JSON.parse(scan.inputSchema) : scan.inputSchema;
  assert.deepEqual(schema.properties, contract.tools.find((t) => t.name === 'masscan_scan_start').inputSchema.properties);
  await visit(page, '#/status');
  assert.match(await page.locator('#webmcp').textContent(), new RegExp(`^${tools.length} tools registered with document.modelContext`));
  save('webmcp.json', { browser: chrome.version(), registered: tools.length, contract: contract.tools.length });
  assert.deepEqual(faults, []);
  await close();
});

test('a native call runs the operation, streams it and reports a refusal as an answer', async () => {
  const { page, close } = await open(chrome, server.url);
  await ready(page);
  assert.deepEqual(await use(page, 'masscan_targets_cidr', { range: ['10.0.0.0/30'] }), { ranges: ['10.0.0.0/30'] });
  const done = await use(page, 'masscan_scan_stream', { range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0 });
  assert.equal(done.job.state, 'succeeded');
  assert.equal(done.job.caller, 'webmcp');
  assert.equal((await use(page, 'masscan_jobs_get', { job: done.job.id })).id, done.job.id);
  const refused = await use(page, 'masscan_scan_start', { range: ['10.0.0.0/30'], ports: '80' });
  assert.equal(refused.error.code, 'scope_denied');
  await close();
});

test('aborting a native call cancels its scan; a server that is gone is an error', async () => {
  const { page, reload, close } = await open(chrome, server.url);
  await ready(page);
  const outcome = await page.evaluate(async () => {
    const tool = (await document.modelContext.getTools()).find((t) => t.name === 'masscan_scan_stream');
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 1500);
    const input = { range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 40, label: 'aborted' };
    return document.modelContext.executeTool(tool, input, { signal: stop.signal }).then(() => 'answered', () => 'aborted');
  });
  assert.equal(outcome, 'aborted');
  // The scan would go on for 40 seconds; the abort has to end it well before.
  const state = await page.evaluate(async () => {
    const end = performance.now() + 15_000;
    for (;;) {
      const { jobs } = await (await fetch('/api/v1/jobs')).json();
      const { state: now } = jobs.find((j) => j.label === 'aborted');
      if (!['queued', 'running'].includes(now) || performance.now() > end) return now;
      await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
  });
  assert.equal(state, 'cancelled');
  await page.route('**/web/v1/jobs*', (route) => route.abort());
  const gone = await page.evaluate(async () => {
    const tool = (await document.modelContext.getTools()).find((t) => t.name === 'masscan_jobs_list');
    return document.modelContext.executeTool(tool, {}).then(() => 'answered', () => 'failed');
  });
  assert.equal(gone, 'failed');
  await visit(page, '#/jobs');
  await page.getByRole('alert').filter({ hasText: 'error: Failed to fetch' }).waitFor();
  await page.route('**/webmcp.json', (route) => route.abort());
  await reload();
  await page.locator('#readiness', { hasText: 'unreachable' }).waitFor();
  await close();
});

test('a form becomes a plan, a job, progress and events', async () => {
  const { page, faults, close } = await open(chrome, server.url);
  await ready(page);
  await shot(page, 'scan');
  // The plan follows the form by itself.
  await page.getByText('nothing is transmitted').waitFor();
  await page.getByLabel('offline').selectOption('');
  await page.getByText('outside the scope').first().waitFor();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('alert').filter({ hasText: 'scope_denied' }).waitFor();
  await page.getByLabel('offline').selectOption('true');
  await page.getByLabel('wait', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.waitForURL(/#\/jobs\/\d+/);
  // The badge shows a state only while it lasts; the event stays on the page.
  await page.getByText(/^Events \(/).click();
  await page.getByText('"state":"running"').first().waitFor();
  await page.getByText('"line":').first().waitFor();
  await page.locator('#state', { hasText: 'succeeded' }).waitFor();
  await page.getByText('Nothing answered.').waitFor();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.waitForURL(/#\/jobs$/);
  assert.deepEqual(faults, ['console Failed to load resource: the server responded with a status of 403 (Forbidden)'], 'only the refusal asked for');
  await close();
});

test('a job is cancelled, read and resumed', async () => {
  const { page, close } = await open(chrome, `${server.url}/#/jobs`);
  await ready(page);
  const id = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['10.0.0.0/22'], ports: '1-200', offline: true, rate: 1000, wait: 0, label: 'long' });
    return (await (await fetch('/api/v1/scans', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).id;
  });
  await page.waitForTimeout(1500);
  await visit(page, `#/jobs/${id}`);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#state', { hasText: 'cancelled' }).waitFor();
  await page.getByRole('button', { name: 'paused.conf' }).click();
  await page.getByText('seed = ').waitFor();
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.waitForFunction((old) => location.hash.startsWith('#/jobs/') && !location.hash.endsWith(old), id);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#state', { hasText: 'cancelled' }).waitFor();
  await visit(page, '#/jobs');
  await page.getByRole('link', { name: 'long' }).first().waitFor();
  await close();
});

test('records are tabled and charted; the chart is fetched only then', async () => {
  const { page, faults, close } = await open(chrome, server.url);
  await ready(page);
  const asked = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  const id = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0 });
    return (await (await fetch('/api/v1/scans/run', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).job.id;
  });
  assert.ok(!asked.includes('/echarts.js'));
  // Records as an earlier, real scan wrote them, put where this offline job keeps its own.
  const seen = (host, port, more = {}) => ({ ip: `172.30.77.${host}`, port, proto: 'tcp', time: 1797606344, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64, ...more });
  const said = (host, port, service, banner) => ({ ip: `172.30.77.${host}`, port, proto: 'tcp', time: 1797606344, kind: 'banner', service, banner });
  const keep = (records) => writeFileSync(join(server.dir, 'state/jobs', id, 'records.ndjson'), records.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const lab = [[1, 53, 80], [10, 22, 80, 443], [11, 22, 80, 443], [20, 22, 5432], [21, 22, 6379], [40, 22, 445], [41, 445], [90, 80], [200, 22]].flatMap(([host, ...ports]) => ports.map((port) => seen(host, port)));
  // The answer to a repeated probe is the same open port.
  keep([...lab, ...lab, seen(20, 80, { status: 'closed', reason: 'rst-ack' }), said(10, 80, 'title', '<img src=x onerror=alert(1)>'), said(20, 22, 'ssh', 'SSH-2.0-OpenSSH_9.6')]);
  await visit(page, `#/jobs/${id}`);
  await page.locator('[aria-label="Addresses per open port: tcp/6379 1, tcp/5432 1, tcp/53 1, tcp/445 2, tcp/443 2, tcp/80 4, tcp/22 6"] svg').waitFor();
  const fact = (name) => page.locator('dl div', { hasText: name }).locator('dd').textContent();
  assert.deepEqual([await fact('Addresses'), await fact('Open ports')], ['9', '17'], 'a repeated answer counts once, a closed port is not open');
  await page.getByText('<img src=x onerror=alert(1)>').waitFor();
  assert.equal(await page.locator('#main img').count(), 0, 'a banner is text, never markup');
  assert.ok(asked.includes('/echarts.js'));
  assert.equal(await page.locator('.addresses .found').count(), 9);
  const ink = () => page.locator('[aria-label^="Addresses per open port"] svg text').first().evaluate((el) => [getComputedStyle(el).fill, getComputedStyle(el.closest('[role=img]')).color]);
  const light = await ink();
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  const dark = await ink();
  assert.notEqual(dark[0], light[0], 'the chart follows the theme');
  assert.equal(dark[0], dark[1]);
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  assert.deepEqual(await page.locator('tbody tr').filter({ has: page.getByText('172.30.77.20', { exact: true }) }).locator('.ports span:not(.none)').allTextContents(), ['22', '80', '5432']);
  await page.getByLabel('Filter the addresses').fill('openssh');
  await page.getByText('1 of 9 addresses').waitFor();
  assert.equal(await page.locator('tbody tr').count(), 1);
  await page.getByLabel('Filter the addresses').fill('');
  assert.deepEqual(await misfits(page), []);
  await page.evaluate(readFileSync(load.resolve('axe-core/axe.min.js'), 'utf8'));
  assert.deepEqual(await page.evaluate(async () => (await globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`)), []);
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot(page, 'job');
  // A large network: the first 200 addresses are drawn, all of them are counted, IPv6 has no map.
  keep([...Array.from({ length: 250 }, (_, i) => seen(i, 80)), seen(0, 53, { ip: 'fd00::1', proto: 'udp' })]);
  await visit(page, '#/jobs');
  await visit(page, `#/jobs/${id}`);
  await page.getByText('200 of 251 addresses').waitFor();
  assert.equal(await page.locator('.addresses').count(), 1);
  assert.deepEqual(faults, []);
  await close();
});

test('the page of a job follows it while it runs', async () => {
  const { page, close } = await open(chrome, server.url);
  await ready(page);
  const id = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['10.0.0.0/22'], ports: '1-200', offline: true, rate: 1000, wait: 0 });
    return (await (await fetch('/api/v1/scans', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).id;
  });
  await visit(page, `#/jobs/${id}`);
  const sent = async () => Number((await page.locator('dl div', { hasText: 'Probes' }).locator('dd').textContent()).split(' of ')[0].replaceAll(',', ''));
  const first = await until('probes are counted while the scan runs', async () => (await sent()) || null, 20);
  await until('the count goes on', async () => (await sent()) > first, 20);
  assert.equal(await page.locator('#state').textContent(), 'running');
  const known = await page.evaluate(async (job) => (await fetch(`/api/v1/jobs/${job}`)).json(), id);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#state', { hasText: 'cancelled' }).waitFor();
  // What a scan finds is on the page before the scan has ended: this stream never says that it has.
  const time = known.started;
  const events = [['state', { state: 'running' }], ['progress', { ...known.progress, sent: 77 }], ['record', { ip: '172.30.77.10', port: 80, proto: 'tcp', time: 1797606344, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64 }]];
  await page.route(`**/jobs/${id}`, (route) => route.fulfill({ json: { ...known, state: 'queued', started: null, finished: null } }));
  await page.route(`**/jobs/${id}/stream`, (route) => route.fulfill({ contentType: 'text/event-stream', body: events.map(([type, data], seq) => `id: ${seq + 1}\nevent: ${type}\ndata: ${JSON.stringify({ seq: seq + 1, time, type, data })}\n\n`).join('') }));
  await visit(page, '#/jobs');
  await visit(page, `#/jobs/${id}`);
  await page.locator('tbody tr', { hasText: '172.30.77.10' }).waitFor();
  assert.deepEqual([await page.locator('#state').textContent(), await sent()], ['running', 77]);
  await close();
});

const ways = { HTTP: 'curl', 'Command line': 'masscand', GraphQL: /query|mutation|subscription/, 'GraphQL variables': '{', MCP: 'tools/call', WebMCP: 'modelContext' };

test('every operation has a page whose form runs it and shows it on each surface', async () => {
  const { page, faults, close } = await open(chrome, `${server.url}/#/operations`);
  await ready(page);
  assert.equal(await page.locator('tbody tr').count(), contract.tools.length);
  for (const { route, title } of contract.tools) {
    await visit(page, `#/operations/${route.id}`);
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    for (const [name, says] of Object.entries(ways)) {
      await page.getByRole('tab', { name, exact: true }).click();
      await page.getByRole('tabpanel').locator('pre', { hasText: says }).waitFor();
    }
  }
  await visit(page, '#/operations/targets.list');
  await page.getByLabel('ports', { exact: true }).fill('443');
  await page.getByLabel('ports', { exact: true }).blur();
  await page.locator('pre', { hasText: '"ports": "443"' }).first().waitFor();
  await page.getByRole('button', { name: 'Run' }).click();
  await page.locator('#answer', { hasText: '"port": 443' }).waitFor();
  await shot(page, 'operation');
  await visit(page, '#/operations/scan.stream');
  await page.getByRole('button', { name: 'Run' }).click();
  await page.locator('#answer', { hasText: '"truncated": false' }).waitFor();
  assert.deepEqual(faults, []);
  await close();
});

test('a form reads files, choices, lists and typed values', async () => {
  const { page, close } = await open(chrome, `${server.url}/#/operations/results.convert`);
  await ready(page);
  await page.getByLabel('data (', { exact: false }).or(page.getByLabel('data', { exact: true })).setInputFiles(join(root, 'tests/fixtures/lab.scan'));
  await page.getByLabel('output-format').selectOption('xml');
  await page.getByRole('button', { name: 'Run' }).click();
  await page.locator('#answer', { hasText: 'lab target a' }).waitFor();
  await visit(page, '#/operations/config.echo');
  for (const group of await page.locator('details').all()) await group.evaluate((d) => { d.open = true; });
  await page.getByLabel('hello-string').fill('{"port": 80, "data": "R0VU"}');
  await page.getByLabel('excludefile').setInputFiles({ name: 'x', mimeType: 'text/plain', buffer: Buffer.from('10.0.0.1\n') });
  await page.getByLabel('rate', { exact: true }).fill('12.5');
  await page.getByLabel('scan-types').selectOption(['udp', 'tcp']);
  for (const [name, text] of Object.entries(eitherOr)) await page.getByLabel(name, { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Run' }).click();
  await page.locator('#answer', { hasText: 'hello-string[80]' }).waitFor();
  await visit(page, '#/operations/system.version');
  await page.getByRole('button', { name: 'Run' }).click();
  await page.locator('#answer', { hasText: 'version' }).waitFor();
  await close();
});

test('names become GraphQL names, and the keys of a map stay data', async () => {
  const { page, close } = await open(chrome, server.url);
  const spelled = await page.evaluate(async () => (await import('/webmcp.js')).graph(
    { 'output-format': 'x-ml', 'by-port': { 'U:53': 1 } },
    { properties: { 'output-format': { enum: ['x-ml'] }, 'by-port': { type: 'object' } } },
  ));
  assert.deepEqual(spelled, { outputFormat: 'x_ml', byPort: { 'U:53': 1 } });
  await close();
});

test('options are searched, the theme is kept, an unknown page says so', async () => {
  const { page, reload, close } = await open(chrome, `${server.url}/#/options`, { colorScheme: 'dark' });
  await ready(page);
  const dark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));
  assert.equal(await dark(), true, 'the system asked for dark');
  await page.getByLabel('Search').fill('max-rate');
  await page.getByRole('status').filter({ hasText: /^1 of \d+ options$/ }).waitFor();
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  assert.equal(await dark(), false);
  await reload();
  await ready(page);
  assert.equal(await dark(), false);
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  assert.equal(await dark(), true);
  await visit(page, '#/nowhere');
  await page.getByRole('alert').filter({ hasText: 'no page nowhere' }).waitFor();
  await close();
});

test('a browser without WebMCP keeps the whole page and is told the truth', async () => {
  const plain = await browser({ webmcp: false });
  const { page, faults, close } = await open(plain, `${server.url}/#/status`);
  await ready(page);
  assert.equal(await page.evaluate(() => 'modelContext' in document), false, 'nothing is put in its place');
  await page.getByText('This browser has no WebMCP.').waitFor();
  assert.deepEqual(faults, []);
  await close();
  await plain.close();
});

test('the page alone is the whole product: no API, and no link to one', async () => {
  const alone = await serve('--webmcp');
  try {
    const { page, faults, close } = await open(chrome, alone.url);
    const asked = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await ready(page);
    const { length } = await page.evaluate(() => document.modelContext.getTools());
    assert.equal(length, contract.tools.length, 'every tool is the browser\'s own');
    assert.equal(await page.getByRole('link', { name: 'Swagger UI' }).count(), 0);
    const done = await use(page, 'masscan_scan_stream', { range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0 });
    assert.deepEqual([done.job.state, done.job.caller], ['succeeded', 'webmcp']);
    await visit(page, `#/jobs/${done.job.id}`);
    await page.locator('#state', { hasText: 'succeeded' }).waitFor();
    await visit(page, '#/operations/targets.cidr');
    await page.getByRole('button', { name: 'Run' }).click();
    await page.locator('#answer', { hasText: 'ranges' }).waitFor();
    const shown = page.locator('section', { hasText: 'The same call elsewhere' });
    assert.deepEqual(await shown.getByRole('tab').allTextContents(), ['WebMCP'], 'only what this service offers');
    assert.deepEqual(asked.filter((path) => path.startsWith('/api/')), []);
    assert.equal(await page.evaluate(() => fetch('/api/v1/jobs').then((r) => r.status)), 404);
    // The browser says that 404 in its console; the page itself complained about nothing.
    assert.deepEqual(faults.filter((f) => !f.includes('404')), []);
    await close();
  } finally {
    await alone.stop();
  }
});

test('registration is closed by its signal, and a failed one is reported', async () => {
  const { page, close } = await open(chrome, server.url);
  await ready(page);
  const { twice, left } = await page.evaluate(async () => {
    const { register } = await import('/webmcp.js');
    const { tools } = await (await fetch('/webmcp.json')).json();
    const again = await register(tools.slice(0, 2), { signal: new AbortController().signal });
    const mine = new AbortController();
    const one = { ...tools[0], name: 'masscan_of_this_test' };
    await register([one], { signal: mine.signal });
    mine.abort();
    return { twice: again, left: (await document.modelContext.getTools()).some((t) => t.name === one.name) };
  });
  assert.equal(twice.registered, 0);
  assert.match(twice.failed[0], /^masscan_/);
  assert.equal(left, false);
  // The page shows what its own registration was refused, too.
  const own = page.locator('section', { hasText: 'WebMCP' }).locator('pre');
  await page.evaluate(async () => {
    const { tools } = await (await fetch('/webmcp.json')).json();
    const { modelContext } = document;
    modelContext.registerTool = () => { throw new Error('refused by this test'); };
    window.refusing = tools.length;
  });
  await visit(page, '#/status');
  await page.getByRole('button', { name: 'Use', exact: true }).click();
  await own.filter({ hasText: 'refused by this test' }).waitFor();
  await close();
});

test('a stream that breaks off or ends in an error is not a result', async () => {
  const { page, close } = await open(chrome, server.url);
  await ready(page);
  const answers = [];
  for (const body of ['id: 1\nevent: state\ndata: {}\n\n', ': still here\n\nevent: error\ndata: {"error":{"code":"internal","message":"x","retry":true,"details":[]}}\n\n']) {
    await page.route('**/scans/stream', (route) => route.fulfill({ contentType: 'text/event-stream', body }));
    answers.push(await use(page, 'masscan_scan_stream', { range: ['10.0.0.0/30'], ports: '80', offline: true }));
    await page.unroute('**/scans/stream');
  }
  assert.deepEqual(answers.map((a) => a.error.code), ['failed', 'internal']);
  await close();
});

test('a server with a token asks for it, uses it and forgets it', async () => {
  const file = join(server.dir, 'token');
  writeFileSync(file, 'a-token-for-the-tests');
  const guarded = await serve('--token-file', file, '--allow', '10.0.0.0/24');
  const { page, close } = await open(chrome, guarded.url);
  await page.locator('#readiness', { hasText: 'unauthorized' }).waitFor();
  await page.waitForURL(/#\/status/);
  await page.getByLabel("The operator's token").fill('a-token-for-the-tests');
  await page.getByRole('button', { name: 'Use' }).click();
  await page.locator('#readiness', { hasText: 'ready' }).waitFor();
  assert.ok(!page.url().includes('token-for'), 'the token is never in an address');
  await visit(page, '#/scan');
  assert.equal(await page.getByLabel('range', { exact: true }).inputValue(), '10.0.0.0/24', 'the form opens with what this server may scan');
  await page.getByLabel('offline').selectOption('');
  await page.getByText('Start sends packets to this network.').waitFor();
  await page.getByLabel('rate', { exact: true }).fill('fast');
  await page.getByLabel('rate', { exact: true }).blur();
  await page.getByRole('alert').waitFor();
  assert.match(await page.locator('#scope').textContent(), /^may scan 10\.0\.0\.0\/24 /);
  await visit(page, '#/jobs');
  await page.getByText('No job yet.').waitFor();
  await visit(page, '#/status');
  await page.getByRole('button', { name: 'Forget' }).click();
  await page.locator('#readiness', { hasText: 'unauthorized' }).waitFor();
  assert.equal(await page.evaluate(async () => (await document.modelContext.getTools()).length), 0, 'the tools leave with the token');
  await close();
  await guarded.stop();
});

test('Swagger UI shows every operation with its example, and sends a real request', async () => {
  const { page, faults, close } = await open(chrome, `${server.url}/swagger`);
  await page.locator('.opblock').first().waitFor();
  assert.equal(await page.locator('.opblock').count(), contract.tools.length);
  const plan = page.locator('.opblock', { hasText: '/api/v1/targets/cidr' });
  await plan.locator('.opblock-summary-control').click();
  await plan.getByRole('button', { name: 'Try it out' }).click();
  await plan.getByRole('button', { name: 'Execute' }).click();
  await plan.locator('.live-responses-table .response-col_description', { hasText: '"ranges"' }).waitFor();
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark-mode') === document.documentElement.classList.contains('dark')), true);
  await shot(page, 'swagger');
  // An address brings a call along: it opens under its group with those values, and a click sends them.
  await page.goto(`${server.url}/swagger?call=targets.cidr&input=${encodeURIComponent('{"range":["10.0.0.4-10.0.0.7"]}')}#/targets/targets.cidr`);
  const brought = page.locator('.opblock.is-open', { hasText: '/api/v1/targets/cidr' });
  await brought.getByRole('button', { name: 'Try it out' }).click();
  await brought.getByRole('button', { name: 'Execute' }).click();
  await brought.locator('.live-responses-table .response-col_description', { hasText: '10.0.0.4/30' }).waitFor();
  // The values of a call without a body are its parameters, and an address that holds no input changes nothing.
  await page.goto(`${server.url}/swagger?call=jobs.results&input=${encodeURIComponent('{"limit":7}')}#/jobs/jobs.results`);
  await page.locator('.opblock.is-open').getByRole('button', { name: 'Try it out' }).click();
  assert.equal(await page.locator('.opblock.is-open tr[data-param-name="limit"] input').inputValue(), '7');
  await page.goto(`${server.url}/swagger?call=targets.cidr&input=nonsense#/targets/targets.cidr`);
  await brought.getByText('10.0.0.0').first().waitFor();
  assert.deepEqual(faults, []);
  await close();
});

test('GraphiQL knows the schema, asks it, and follows and stops a subscription', async () => {
  const ask = encodeURIComponent('{ systemStatus { name } }');
  const { page, faults, close } = await open(chrome, `${server.url}/graphiql#query=${ask}`);
  const answer = page.locator('.result-window');
  const write = (query) => page.evaluate((text) => document.querySelector('.graphiql-query-editor .CodeMirror, .graphiql-editor .CodeMirror').CodeMirror.setValue(text), query);
  const run = async (query) => {
    await write(query);
    await page.getByRole('button', { name: /^Execute query/ }).click();
  };
  await page.getByRole('button', { name: /^Execute query/ }).click();
  await answer.getByText('"masscand"').waitFor();
  await page.getByRole('button', { name: 'Show Documentation Explorer' }).click();
  for (const root of ['Query', 'Mutation', 'Subscription']) await page.getByRole('link', { name: root, exact: true }).waitFor();
  await run('subscription { scanStream(input: {range: "10.0.0.0/30", ports: "80", offline: true, wait: 0}) { event { seq } done { job { state } } } }');
  await answer.getByText('"succeeded"').waitFor();
  await run('subscription { scanStream(input: {range: "10.0.0.0/30", ports: "80", offline: true, wait: 30}) { event { seq type } } }');
  await answer.getByText('"seq"').waitFor();
  await page.getByRole('button', { name: /^Stop query/ }).click();
  const newest = async () => (await (await fetch(`${server.url}/api/v1/jobs?limit=1`)).json()).jobs[0];
  await until('the stopped scan is cancelled', async () => (await newest()).state === 'cancelled', 15);
  assert.equal((await newest()).caller, 'graphql');
  await run('{ systemStatus {');
  await answer.getByText('expected').first().waitFor();
  await page.route('**/graphql', (route) => route.abort());
  await run('subscription Lost { jobsStream(job: "20261218120000-0123456789ab") { event { seq } } }');
  await answer.getByText('Failed to fetch').first().waitFor();
  await page.unroute('**/graphql');
  await write('query Now { systemStatus { version } } subscription Then { jobsStream(job: "20261218120000-0123456789ab") { event { seq } } }');
  // With two operations the button becomes a menu, once GraphiQL has read them.
  await page.locator('button[aria-haspopup=menu][aria-label^="Execute query"]').click();
  await page.getByRole('menuitem', { name: 'Now' }).click();
  await answer.getByText('"version"').waitFor();
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  await shot(page, 'graphiql');
  // The browser names the request this test broke in its console.
  assert.deepEqual(faults.filter((f) => !f.includes('ERR_FAILED')), []);
  await close();
});

test('both tools use the token of the tab, and say so when it is missing', async () => {
  const file = join(server.dir, 'token-of-the-tools');
  writeFileSync(file, 'a-token-for-the-tools');
  const guarded = await serve('--token-file', file);
  const { page, close } = await open(chrome, `${guarded.url}/healthz`);
  await page.goto(`${guarded.url}/graphiql`);
  await page.getByRole('button', { name: /^Execute query/ }).click();
  await page.locator('.result-window').getByText('unauthorized').waitFor();
  await page.goto(`${guarded.url}/swagger`);
  await page.getByText('Failed to load API definition').waitFor();
  await page.evaluate(() => sessionStorage.setItem('masscand-token', 'a-token-for-the-tools'));
  await page.goto(`${guarded.url}/graphiql`);
  await page.getByRole('button', { name: /^Execute query/ }).click();
  await page.locator('.result-window').getByText('"masscand"').waitFor();
  await page.goto(`${guarded.url}/swagger?call=targets.cidr#/targets/targets.cidr`);
  await page.locator('.opblock.is-open').getByRole('button', { name: 'Try it out' }).click();
  await page.locator('.opblock.is-open').getByRole('button', { name: 'Execute' }).click();
  await page.locator('.live-responses-table .response-col_description', { hasText: '"ranges"' }).waitFor();
  await page.goto(`${guarded.url}/graphiql#query=${encodeURIComponent('subscription { jobsStream(job: "20261218120000-0123456789ab") { event { seq } } }')}`);
  await page.reload();
  await page.evaluate(() => sessionStorage.setItem('masscand-token', 'wrong'));
  await page.getByRole('button', { name: /^Execute query/ }).click();
  await page.locator('.result-window').getByText('unauthorized').waitFor();
  await close();
  await guarded.stop();
});

test('on a phone nothing overflows, targets are large and the menu opens', async () => {
  const { page, close } = await open(chrome, server.url, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ready(page);
  for (const hash of ['#/scan?rate=50', '#/jobs', '#/operations', '#/operations/scan.start', '#/options', '#/status']) {
    await visit(page, hash);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, hash);
  }
  await page.getByRole('button', { name: 'Open the menu' }).click();
  await page.getByRole('link', { name: 'Jobs', exact: true }).waitFor();
  const small = await page.evaluate(() => [...document.querySelectorAll('nav button, #menu a, main button')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44).map((e) => e.textContent.trim()));
  assert.deepEqual(small, []);
  // Wider letters than any system font has: the state of the server still stays on one line.
  const badge = await page.locator('#readiness').evaluate((el) => { el.style.letterSpacing = '0.3em'; const { height } = el.getBoundingClientRect(); el.style.letterSpacing = ''; return height; });
  assert.ok(badge < 32, `the badge is ${badge} px high`);
  await shot(page, 'phone');
  await close();
});

test('every page fits every window, and what is copied is what is shown', async () => {
  const { page, close } = await open(chrome, server.url, { permissions: ['clipboard-read', 'clipboard-write'] });
  await ready(page);
  const found = [];
  for (const hash of ['#/scan?rate=50', '#/jobs', '#/operations', '#/operations/scan.start', '#/operations/bpf.run', '#/options', '#/ide', '#/ide/filter', '#/ide/nothing', '#/status']) {
    await visit(page, hash);
    found.push(...(await misfits(page)).map((fault) => `${hash} ${fault}`));
  }
  assert.deepEqual(found, []);
  // The check finds each fault it is there for.
  await page.evaluate(() => {
    document.getElementById('main').innerHTML = '<div style="overflow-x:auto;width:100px;height:20px"><p style="width:300px;height:21px">wide</p></div><div style="position:relative"><button style="position:absolute;left:0">Copy</button><pre>covered text</pre></div><div style="width:3000px">x</div>';
  });
  const faults = (await misfits(page)).filter((fault) => fault.startsWith('390:')).join('\n');
  for (const says of ['the page is', 'scrolls sideways', 'scrolls for nothing', 'lies over text']) assert.ok(faults.includes(says), `${says}: ${faults}`);
  await visit(page, '#/jobs');
  await visit(page, '#/status');
  await page.getByText('All of it, as the API answers').click();
  await page.getByRole('button', { name: 'Copy' }).first().click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();
  assert.equal(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).name, 'masscand');
  await page.getByRole('button', { name: 'Copied' }).waitFor({ state: 'detached' });
  // On a tablet the menu is a drawer, so the content has the whole width.
  await page.setViewportSize({ width: 768, height: 900 });
  assert.equal(await page.evaluate(() => document.getElementById('main').getBoundingClientRect().left), 0);
  await close();
});

test('the way to call an operation is chosen once, by mouse, key or thumb', async () => {
  const { page, close } = await open(chrome, server.url);
  await ready(page);
  await visit(page, '#/operations/scan.plan');
  const shown = (kind) => page.getByRole('tabpanel').locator(`.hljs-${kind}`).first().waitFor();
  const chosen = () => page.getByRole('tab', { selected: true }).textContent();
  await shown('string');
  assert.equal(await page.getByRole('combobox', { name: 'The way to call it' }).count(), 0, 'one way to choose at a time');
  for (const [name, kind] of [['GraphQL', 'keyword'], ['GraphQL variables', 'attr'], ['WebMCP', 'keyword']]) {
    await page.getByRole('tab', { name, exact: true }).click();
    await shown(kind);
  }
  await page.keyboard.press('ArrowRight');
  assert.equal(await chosen(), 'HTTP', 'the last one is followed by the first');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Home');
  assert.equal(await chosen(), 'MCP');
  await visit(page, '#/operations/targets.list');
  assert.equal(await chosen(), 'MCP', 'the choice is kept');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.getByRole('tab').count(), 0, 'a phone has a select instead');
  await page.getByRole('combobox', { name: 'The way to call it' }).selectOption('HTTP');
  await page.getByRole('tabpanel').locator('pre', { hasText: 'curl' }).waitFor();
  await close();
});

test('axe finds nothing on any page, light or dark', async () => {
  const axe = readFileSync(load.resolve('axe-core/axe.min.js'), 'utf8');
  const found = [];
  for (const colorScheme of ['light', 'dark']) {
    const { page, close } = await open(chrome, server.url, { colorScheme, reducedMotion: 'reduce' });
    await ready(page);
    for (const hash of ['#/scan?rate=50', '#/jobs', '#/operations', '#/operations/targets.list', '#/options', '#/status']) {
      await visit(page, hash);
      await page.evaluate(axe);
      const { violations } = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
      found.push(...violations.map((v) => `${colorScheme} ${hash} ${v.id}: ${v.nodes[0].html.slice(0, 160)}`));
    }
    await close();
  }
  assert.deepEqual(found, []);
});

test('every line of the page was run by a test above', () => {
  const c = coverage(['app.js', 'webmcp.js', 'theme.js', 'swagger.js', 'graphiql.js']);
  save('coverage-page.json', c.files);
  assert.deepEqual(c.missed, []);
});
