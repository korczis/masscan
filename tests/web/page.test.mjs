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
const axe = readFileSync(load.resolve('axe-core/axe.min.js'), 'utf8');
const violations = (page) => page.evaluate(async () => (await globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`));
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
  await visit(page, '#/status');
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
  await visit(page, '#/scan');
  await shot(page, 'scan');
  // The plan follows the form by itself.
  await page.getByText('nothing is transmitted').waitFor();
  await page.getByLabel('offline').selectOption('');
  await page.getByText('outside the scope').first().waitFor();
  assert.equal(await page.getByRole('button', { name: 'Start' }).isDisabled(), true, 'what is refused cannot be started');
  await page.getByText(/^rate \(/).click();
  await page.getByLabel('retries').fill('1');
  await page.getByText(/^rate \(\d+\), 1 set$/).waitFor();
  await page.getByLabel('offline').selectOption('true');
  await page.getByLabel('wait', { exact: true }).fill('2');
  await page.locator('button:enabled', { hasText: 'Start' }).click();
  await page.waitForURL(/#\/jobs\/\d+/);
  // The badge shows a state only while it lasts; the event stays on the page.
  await page.getByRole('tab', { name: /^Events \(/ }).click();
  await page.getByText('"state":"running"').first().waitFor();
  await page.getByText('"line":').first().waitFor();
  await page.locator('#state', { hasText: 'succeeded' }).waitFor();
  await page.keyboard.press('ArrowLeft');
  await page.getByText('A rehearsal: nothing was sent').waitFor();
  await page.getByRole('link', { name: 'Plan it again' }).click();
  await page.getByText('Addresses, ports and rate are those of').waitFor();
  await page.getByRole('link', { name: 'this job' }).click();
  // One press asks, and forgets the question; only the second one deletes.
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).waitFor({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete for good?' }).click();
  await page.waitForURL(/#\/jobs$/);
  assert.deepEqual(faults, []);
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
  await page.getByRole('tab', { name: 'Files (' }).click();
  await page.getByRole('button', { name: 'paused.conf' }).click();
  await page.getByText('seed = ').waitFor();
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.waitForFunction((old) => location.hash.startsWith('#/jobs/') && !location.hash.endsWith(old), id);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#state', { hasText: 'cancelled' }).waitFor();
  await visit(page, '#/jobs');
  await page.locator('tr[data-kind=scan]', { hasText: 'long' }).first().waitFor();
  await close();
});

test('what a scan found is a table of addresses by port, to be filtered, sorted, read and copied', async () => {
  const { page, faults, close } = await open(chrome, server.url, { permissions: ['clipboard-read', 'clipboard-write'] });
  await ready(page);
  const asked = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  const run = (ports) => page.evaluate(async (p) => {
    const body = JSON.stringify({ range: ['10.0.0.0/30'], ports: p, offline: true, wait: 0 });
    return (await (await fetch('/api/v1/scans/run', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).job.id;
  }, ports);
  const id = await run('22,53,80,443,445,5432,6379,8080');
  // Records as an earlier, real scan wrote them, put where this offline job keeps its own.
  const at = 1797606344;
  const seen = (host, port, more = {}) => ({ ip: `10.0.0.${host}`, port, proto: 'tcp', time: at, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64, ...more });
  const said = (host, port, service, banner) => ({ ip: `10.0.0.${host}`, port, proto: 'tcp', time: at, kind: 'banner', service, banner });
  const keep = (records, job = id) => writeFileSync(join(server.dir, 'state/jobs', job, 'records.ndjson'), records.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const again = async (hash) => { await visit(page, '#/jobs'); await visit(page, hash); };
  const lab = [[1, 53, 80], [10, 22, 80, 443], [11, 22, 80, 443], [20, 22, 5432], [21, 22, 6379], [40, 22, 445], [41, 445], [90, 80], [200, 22]].flatMap(([host, ...ports]) => ports.map((port) => seen(host, port)));
  // The answer to a repeated probe is the same open port.
  keep([...lab, ...lab, seen(20, 80, { status: 'closed', reason: 'rst-ack', ttl: 63 }), seen(90, 80, { time: at - 5 }), said(10, 80, 'title', '<img src=x onerror=alert(1)>'), said(20, 22, 'ssh', 'SSH-2.0-OpenSSH_9.6')]);
  await visit(page, `#/jobs/${id}`);
  const row = (ip) => page.locator('tbody tr[data-kind=address]').filter({ has: page.getByRole('button', { name: `Ports of ${ip}`, exact: true }) });
  await row('10.0.0.20').waitFor();
  const fact = (name) => page.locator('dl div', { hasText: name }).locator('dd').first().textContent();
  assert.deepEqual([await fact('Addresses'), await fact('Open ports')], ['9', '17'], 'a repeated answer counts once, a closed port is not open');
  const heads = () => page.locator('.matrix th').allTextContents();
  assert.deepEqual(await heads(), ['Address', '22', '53', '80', '443', '445', '5432', '6379', '8080', 'Open', 'Says', 'First seen'], 'every port of the plan, also the silent one');
  assert.deepEqual(await row('10.0.0.20').locator('.port').evaluateAll((cells) => cells.map((c) => `${c.dataset.label} ${c.textContent}`.trim())), ['22 open', '53', '80 closed', '443', '445', '5432 open', '6379', '8080']);
  await page.getByText('<img src=x onerror=alert(1)>').waitFor();
  assert.equal(await page.locator('#main img').count(), 0, 'a banner is text, never markup');
  // The whole plan is one small block: four addresses were asked, so four have a square.
  assert.equal(await page.locator('.addresses .planned').count() + await page.locator('.addresses .found').count(), 4 + 9 - 1);

  // Dense, and measured: what the reader came for stands high, and its rows are low.
  const box = (selector) => page.locator(selector).first().evaluate((el) => { const { top, height } = el.getBoundingClientRect(); return { top, height }; });
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.ok((await box('.matrix tbody tr')).top <= 220, `the first row stands at ${(await box('.matrix tbody tr')).top}`);
  assert.ok((await box('.matrix tbody tr')).height <= 28, `a row is ${(await box('.matrix tbody tr')).height} high`);
  assert.ok((await box('#main > section')).height <= 96, `the head is ${(await box('#main > section')).height} high`);

  const facet = (name) => page.getByRole('button', { name: new RegExp(`^${name} \\d`) });
  await page.getByRole('button', { name: 'tcp/8080 0 addresses', exact: true }).waitFor();
  await facet('tcp/443').click();
  await page.getByText('2 of 9 addresses').waitFor();
  await facet('tcp/5432').click();
  await page.getByText('3 of 9 addresses').waitFor();
  await page.getByRole('button', { name: 'Copy ip:port' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  assert.deepEqual((await copied()).split('\n'), ['10.0.0.10:22', '10.0.0.10:80', '10.0.0.10:443', '10.0.0.11:22', '10.0.0.11:80', '10.0.0.11:443', '10.0.0.20:22', '10.0.0.20:5432']);
  // What is chosen stands in the address, so it can be sent to somebody.
  assert.match(page.url(), /port=tcp%2F443%2Ctcp%2F5432/);
  await again(`#/jobs/${id}?port=tcp%2F443&q=10.0.0.11&view=results&ip=10.0.0.11`);
  await page.getByText('1 of 9 addresses').waitFor();
  assert.equal(await row('10.0.0.11').getByRole('button').getAttribute('aria-expanded'), 'true', 'the address of the page opens the row it names');
  await row('10.0.0.11').getByRole('button').click();
  assert.ok(!page.url().includes('ip='));
  await facet('tcp/443').click();
  await page.getByLabel('Filter the addresses').fill('openssh');
  await page.getByRole('button', { name: 'Ports of 10.0.0.20', exact: true }).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 1);
  await row('10.0.0.20').getByRole('button').click();
  assert.match(page.url(), /ip=10\.0\.0\.20/);
  assert.deepEqual((await page.locator('tr[data-kind=port]').allTextContents()).map((t) => t.replace(/\d\d:\d\d:\d\d/, 'then')),
    ['tcp/22opensyn-ack, TTL 64, thenssh: SSH-2.0-OpenSSH_9.6', 'tcp/80closedrst-ack, TTL 63, then', 'tcp/5432opensyn-ack, TTL 64, then', 'Plan a scan of this address']);
  assert.match(await page.getByRole('link', { name: 'Plan a scan of this address' }).getAttribute('href'), /range=10\.0\.0\.20&/);
  // By keyboard as by mouse, and the button that closed the row keeps the focus.
  await row('10.0.0.20').getByRole('button').press('Enter');
  assert.equal(await page.locator('tr[data-kind=port]').count(), 0);
  assert.equal(await row('10.0.0.20').getByRole('button').evaluate((el) => el === document.activeElement), true);
  await page.getByLabel('Filter the addresses').fill('nobody');
  await page.getByText('0 of 9 addresses').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Copy addresses' }).isDisabled(), true);
  await page.getByLabel('Filter the addresses').fill('');
  const firstRow = () => page.locator('tbody tr td').first().textContent();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  assert.equal(await firstRow(), '10.0.0.10');
  await page.getByRole('button', { name: 'First seen' }).click();
  assert.equal(await firstRow(), '10.0.0.90', 'the earliest answer of an address counts');
  assert.equal(await page.locator('.matrix [aria-sort=ascending]').textContent(), 'First seen');

  assert.deepEqual(await misfits(page), []);
  await page.evaluate(axe);
  for (const _ of ['light', 'dark']) {
    assert.deepEqual(await violations(page), []);
    await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot(page, 'job');
  await page.getByRole('tab', { name: 'Same call' }).click();
  await page.locator('pre', { hasText: `/jobs/${id}/results` }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Results' }).click();
  assert.ok((await box('.matrix tbody tr')).top < (await box('.ui-facets')).top, 'on a phone the addresses come first');
  assert.equal(await page.locator('.matrix .open').first().evaluate((el) => getComputedStyle(el, '::before').content), '"80"', 'without heads a mark says its port');
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.ok(!asked.includes('/echarts.js'), 'nine addresses need no chart');

  // A large network: every address is counted, reached and copied, a page of them is drawn.
  const big = await run('1-1000');
  keep([...Array.from({ length: 250 }, (_, i) => seen(i, 1 + (i % 20), { time: at + (i % 40) })), seen(0, 53, { ip: 'fd00::1', proto: 'udp' }), seen(0, 0, { ip: '10.0.7.1', proto: 'arp', status: 'up' })], big);
  await visit(page, `#/jobs/${big}?q=`);
  await page.getByText('252 of 252 addresses').waitFor();
  // Answers from three blocks: each is a row of its own, closed while there are many, with its sums.
  const blocks = page.locator('tr[data-kind=block]');
  assert.deepEqual(await blocks.locator('td:first-child').allTextContents(), ['10.0.0.0/24250 addresses', '10.0.7.0/241 address', 'IPv61 address']);
  assert.equal(await blocks.first().locator('.sum').first().textContent(), '13');
  assert.equal(await page.locator('tr[data-kind=address]').count(), 0);
  await blocks.first().getByRole('button').click();
  await page.getByText('1 to 100 of 253 rows').waitFor();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByText('201 to 253 of 253 rows').waitFor();
  assert.match(await page.locator('tbody tr').first().textContent(), /^10\.0\.0\.0\/24/, 'a page that starts inside a block says which');
  assert.equal(await page.getByRole('button', { name: 'Next' }).isDisabled(), true);
  await page.getByRole('button', { name: 'Previous' }).click();
  await page.getByText('101 to 200 of 253 rows').waitFor();
  assert.deepEqual(await misfits(page), []);
  assert.deepEqual(await violations(page), []);
  await again(`#/jobs/${big}?ip=10.0.0.180`);
  await row('10.0.0.180').waitFor();
  assert.ok((await heads()).includes('Other ports'), 'a port without a column is still written down');
  await page.getByRole('button', { name: /^Show all \d+$/ }).click();
  await facet('udp/53').click();
  await page.getByText('1 of 252 addresses').waitFor();
  await page.getByRole('button', { name: 'Copy ip:port' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();
  assert.equal(await copied(), '[fd00::1]:53');
  await facet('udp/53').click();
  await page.getByRole('button', { name: 'Copy addresses' }).click();
  await until('all addresses are copied', async () => (await copied()).split('\n').length === 252, 10);
  const chart = page.getByRole('img', { name: /^New addresses every 1 s/ });
  await chart.locator('svg path').first().waitFor();
  assert.ok(asked.includes('/echarts.js'), 'the chart is fetched when there is something to draw');
  const ink = () => chart.locator('svg path').first().evaluate((el) => [getComputedStyle(el).fill, getComputedStyle(el.closest('[role=img]')).color]);
  const light = await ink();
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  const dark = await ink();
  assert.notEqual(dark[0], light[0], 'the chart follows the theme');
  assert.equal(dark[0], dark[1]);
  await chart.scrollIntoViewIfNeeded();
  const bar = await chart.locator('svg').boundingBox();
  await page.mouse.move(bar.x + 20, bar.y + bar.height - 4);
  await chart.getByText(/^\d\d:\d\d:\d\d: \d+$/).waitFor();
  // A page that came without a secure connection has no clipboard, and says so.
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('refused by this test')); });
  await page.getByRole('button', { name: 'Copy addresses' }).click();
  await page.getByRole('button', { name: 'Not copied' }).waitFor();
  assert.deepEqual(faults, []);
  await close();
});

test('a plan of many blocks lists them; ten thousand addresses stay quick', async () => {
  const { page, close } = await open(chrome, server.url);
  await ready(page);
  const id = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['10.0.0.0-10.0.39.255', '10.9.0.1'], ports: 'U:53,80', offline: true, wait: 0, rate: 1000000 });
    return (await (await fetch('/api/v1/scans/run', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).job.id;
  });
  writeFileSync(join(server.dir, 'state/jobs', id, 'records.ndjson'), Array.from({ length: 10_000 }, (_, i) => `${JSON.stringify({ ip: `10.0.${i >> 8}.${i & 255}`, port: 80, proto: 'tcp', time: 1797606344 + (i % 4000), kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64 })}\n`).join(''));
  await visit(page, `#/jobs/${id}`);
  await page.getByText('10,000 of 10,000 addresses').waitFor();
  assert.equal(await page.locator('.addresses').count(), 0);
  assert.equal(await page.locator('tr[data-kind=block]').count(), 40);
  const { elements, spent } = await page.evaluate(() => {
    const box = document.querySelector('[aria-label="Filter the addresses"]');
    const from = performance.now();
    box.value = '10.0.7.';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return { spent: performance.now() - from, elements: document.querySelectorAll('main *').length };
  });
  await page.getByText('256 of 10,000 addresses').waitFor();
  assert.ok(elements <= 3000, `${elements} elements`);
  save('page-speed.json', { addresses: 10_000, elements, filterMs: Math.round(spent) });
  assert.ok(spent < 1000, `a letter in the filter took ${spent} ms`);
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
  const sent = async () => Number((await page.locator('dl div', { hasText: 'Probes' }).locator('dd').first().textContent()).split(' of ')[0].replaceAll(',', ''));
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
  await page.unrouteAll();
  await close();
});

test('a row, its focus and the text chosen in it stay while answers arrive', async () => {
  const { page, close } = await open(chrome, server.url);
  await ready(page);
  const kept = await page.evaluate(async () => {
    const { ui, h } = await import('/app.js');
    const body = h('tbody');
    document.getElementById('main').replaceChildren(h('table', {}, body));
    const draw = (items) => ui.keep(body, items, (x) => x.ip, (x) => x.n, (x) => h('td', {}, h('button', { type: 'button' }, x.ip)), (x) => [h('td', {}, String(x.n))]);
    draw([{ ip: 'b', n: 1 }, { ip: 'd', n: 1 }]);
    const button = body.querySelector('button');
    button.focus();
    getSelection().selectAllChildren(button);
    draw([{ ip: 'a', n: 1 }, { ip: 'b', n: 2 }, { ip: 'c', n: 1 }]);
    return { same: body.rows[1].querySelector('button') === button, focus: document.activeElement === button, chosen: String(getSelection()), text: [...body.rows].map((r) => r.textContent) };
  });
  assert.deepEqual(kept, { same: true, focus: true, chosen: 'b', text: ['a1', 'b2', 'c1'] });
  await close();
});

/** A server told to have looked at a network three times; what it kept is given here, nothing is sent. */
async function looked() {
  const at = Date.parse('2026-12-30T10:00:00Z');
  const job = (n, more) => ({ id: `2026123010000${n}-00000000000${n}`, operation: 'scan.start', state: 'succeeded', partial: false, reason: null, label: null, caller: 'web', created: at + n * 60_000, started: at + n * 60_000, finished: at + n * 60_000 + 5000, records: 3,
    progress: { percent: 100, sent: 512, total: 512, found: 0, pps: 0, phase: 'listening' }, artifacts: [], events: 3, resumable: false, ...more, plan: { ranges: ['10.0.0.0/24'], ports: '22,80', rate: 300, transmits: true, ...more?.plan } });
  const is = (ip, port, status = 'open') => ({ ip, port, proto: 'tcp', time: at / 1000, kind: 'status', status, reason: status === 'open' ? 'syn-ack' : 'rst', ttl: 64 });
  const says = { ip: '10.0.0.5', port: 22, proto: 'tcp', time: at / 1000, kind: 'banner', service: 'ssh', banner: 'SSH-2.0-OpenSSH_9.6 <b>' };
  const jobs = [job(4, { plan: { ranges: ['fd00::/120'], ports: '22' } }), job(3, { label: 'the last' }), job(2), job(1, { state: 'cancelled', plan: { ports: '22-24' } }), job(0, { records: 0, plan: { ranges: ['10.0.9.0/30'], ports: '1-100' } })];
  const kept = { [jobs[0].id]: [is('fd00::1', 22)], [jobs[1].id]: [is('10.0.0.5', 22), is('10.0.0.5', 80), is('10.0.0.7', 80, 'closed'), says], [jobs[2].id]: [is('10.0.0.5', 22), is('10.0.0.6', 22)], [jobs[3].id]: [is('10.0.0.5', 24)] };
  const { page, faults, close } = await open(chrome, server.url);
  await ready(page);
  const over = { jobs, kept, next: null };
  await page.route(/\/web\/v1\/jobs(\?.*)?$/, (route) => route.fulfill({ json: { jobs: over.jobs, next: null } }));
  await page.route('**/web/v1/jobs/*/results*', (route) => route.fulfill({ json: { records: over.kept[route.request().url().match(/jobs\/([^/]+)/)[1]] ?? [], next: over.next } }));
  // The menu may still tell of the jobs of this server; from here on there are only the given ones.
  await visit(page, '#/status');
  await page.locator('#recent a', { hasText: 'fd00::/120' }).waitFor();
  return { page, faults, close, over, jobs };
}

test('a job in the tree says once how it ended, and why when that is more', async () => {
  const { page, faults, close, over, jobs } = await looked();
  const why = 'the server stopped while the job was under way';
  over.jobs = [{ ...jobs[1], state: 'interrupted', reason: why }, { ...jobs[3], reason: 'cancelled' }];
  await visit(page, '#/jobs');
  // The line of the network tells of its last scan, so that one stands there as well.
  await page.getByTitle(why).nth(1).waitFor();
  const states = await page.locator('.jobs td[data-label=State]').allTextContents();
  assert.deepEqual(states.filter(Boolean).sort(), ['cancelled', `interrupted${why}`, `interrupted${why}`]);
  assert.deepEqual(await misfits(page), []);
  await shot(page, 'why');
  assert.deepEqual(faults, []);
  await close();
});

test('a network, an address and a port have a page each, and every line leads to one', async () => {
  const { page, faults, close, over, jobs } = await looked();
  const text = (selector) => page.locator(selector).allTextContents();
  const fits = async () => {
    await page.evaluate(axe);
    for (const width of [390, 1280]) { await page.setViewportSize({ width, height: 900 }); assert.deepEqual(await misfits(page), []); assert.deepEqual(await violations(page), []); }
  };
  await visit(page, '#/networks/10.0.0.0%2F24');
  await page.getByRole('heading', { name: '10.0.0.0/24' }).waitFor();
  assert.equal(await page.title(), '10.0.0.0/24 - masscand');
  assert.deepEqual(await text('.matrix tbody td:first-child'), ['10.0.0.5', '10.0.0.6', '10.0.0.7']);
  assert.deepEqual(await text('.matrix tbody tr:first-child td.port'), ['2', '1', '1']);
  assert.deepEqual(await page.locator('section', { hasText: 'What the last scan changed' }).last().locator('li').allTextContents(), ['10.0.0.5 80now open', '10.0.0.6 22no open answer now'], 'a cancelled scan is not compared');
  await page.locator('#recent a[aria-current=page]', { hasText: '10.0.0.0/24' }).waitFor();
  assert.deepEqual(await page.locator('.ui-leads a.much').evaluateAll((all) => all.map((a) => [a.lastChild.textContent, a.style.getPropertyValue('--much')]).slice(0, 1)), [[await page.locator('.ui-leads a.much').first().locator('span').last().textContent(), '100%']], 'the largest number is the whole line');
  assert.equal(await page.locator('#menu a > svg').count(), await page.locator('#menu a').count(), 'every page of the menu has its picture');
  await fits();
  // A line is as good as its name: a click beside the name goes there, a click that selects text does not.
  await page.locator('.matrix tbody tr').first().locator('td').last().click();
  await page.waitForURL(/#\/addresses\/10\.0\.0\.5$/);
  await page.getByRole('heading', { name: '10.0.0.5' }).waitFor();
  assert.deepEqual(await text('.matrix tbody td:first-child'), ['tcp/22', 'tcp/24', 'tcp/80']);
  assert.deepEqual(await page.locator('.matrix tbody td.port').evaluateAll((all) => all.map((td) => td.title)),
    ['open', 'open', 'not known to be asked', 'not known to be asked', 'not known to be asked', 'open', 'open', 'asked, no answer recorded', 'not known to be asked']);
  await page.getByText('SSH-2.0-OpenSSH_9.6 <b>').first().waitFor();
  await fits();
  await page.getByRole('button', { name: 'Copy address' }).click();
  assert.match(await page.getByRole('link', { name: 'Plan a scan of this address' }).getAttribute('href'), /range=10\.0\.0\.5&/);
  await page.locator('.matrix').getByRole('link', { name: 'tcp/22' }).click();
  await page.getByRole('heading', { name: 'tcp/22' }).waitFor();
  assert.deepEqual(await text('tbody td:first-child'), ['fd00::1', '10.0.0.5'], 'the last complete scan of each network');
  await fits();
  await page.getByRole('link', { name: 'fd00::1' }).click();
  await page.getByRole('heading', { name: 'fd00::1' }).waitFor();
  assert.deepEqual(await text('.matrix tbody td:first-child'), ['tcp/22']);
  assert.equal(await page.getByText('What it said').count(), 0);
  // What was asked and is open nowhere, and what is not known at all.
  await visit(page, '#/ports/tcp%2F50');
  await page.getByText('Asked, and open nowhere.').waitFor();
  await visit(page, '#/networks/10.0.9.0%2F30');
  await page.getByText('It takes two complete scans that asked a port in common and are read here to their end.').waitFor();
  await page.getByText('No answer was recorded.').waitFor();
  for (const [hash, says] of [['#/networks/10.9.9.0%2F24', 'looked at 10.9.9.0/24'], ['#/addresses/10.0.0.200', 'heard from 10.0.0.200'], ['#/ports/udp%2F53', 'asked udp/53 to the end or found it open']]) {
    await visit(page, hash);
    await page.getByRole('alert').getByText(`no scan that ended and is kept here ${says}`).waitFor();
  }
  // Two scans that agree, more addresses than one page shows, and more records than are read.
  const many = Array.from({ length: 600 }, (_, i) => ({ ip: `10.0.${i >> 8}.${i & 255}`, port: 22, proto: 'tcp', time: 1, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64 }));
  over.jobs = [1, 2].map((n) => ({ ...jobs[1], id: `2026123011000${n}-00000000000${n}`, label: null, plan: { ...jobs[1].plan, ranges: ['10.0.0.0/22'] } }));
  over.kept = Object.fromEntries(over.jobs.map((j) => [j.id, many]));
  over.next = 1;
  await visit(page, '#/networks/10.0.0.0%2F22');
  await page.getByText('The first 500 of 600 addresses.').waitFor();
  await page.getByText('are read here to their end').waitFor();
  await page.getByText('only the first of them are read here').waitFor();
  await visit(page, '#/ports/tcp%2F22');
  await page.getByText('The first 500 of them.').waitFor();
  assert.deepEqual(faults, []);
  await close();
});

test('every line of the server\'s page leads somewhere, and every link arrives', async () => {
  const { page, faults, close, jobs } = await looked();
  await page.route(/\/web\/v1\/jobs\/[^/?]+(\?.*)?$/, (route) => route.fulfill({ json: jobs.find((j) => route.request().url().includes(j.id)) }));
  await page.route('**/web/v1/jobs/*/stream*', (route) => route.fulfill({ contentType: 'text/event-stream', body: 'event: done\ndata: {}\n\n' }));
  // The walk begins at the menu and follows what it finds; no page is named here. What is no thing of its
  // own has no page: the steps of a filter's program, and the one function that is no operation.
  const alone = ['#/ide/filter', 'sleep(ms)'];
  const seen = new Map();
  const next = ['#/jobs'];
  while (next.length) {
    const hash = next.pop();
    const [kind] = hash.slice(2).split(/[/?]/);
    if (seen.has(hash)) continue;
    await visit(page, hash);
    await page.locator('#main section').first().waitFor().catch(async (e) => assert.fail(`${hash}: ${e.message}: ${await page.locator('#main').innerText()}`));
    if (kind === 'jobs') await until('what the scan found, or that it found nothing', () => page.locator('#main tbody tr:visible, #main section p:visible').count());
    const { alerts, dead, links, title } = await page.evaluate(() => ({
      alerts: document.querySelectorAll('#main [role=alert]').length, title: document.title,
      // A line that names nothing with a page of its own says so by having no first cell to follow.
      dead: [...document.querySelectorAll('#main tbody tr')].filter((tr) => !tr.cells[0].querySelector('a, button') && tr.cells[0].textContent.trim()).map((tr) => tr.textContent.slice(0, 80)),
      links: [...document.querySelectorAll('a[href^="#/"]')].map((a) => a.getAttribute('href')),
    }));
    assert.deepEqual([hash, alerts, hash === alone[0] ? [] : dead.filter((line) => !line.startsWith(alone[1]))], [hash, 0, []]);
    seen.set(hash, title);
    // A plan in the address is the one form filled in; one of them stands for all.
    for (const link of links) if (!link.startsWith('#/scan?') || ![...seen.keys(), ...next].some((k) => k.startsWith('#/scan?'))) next.push(link);
  }
  const of = (kind) => [...seen].filter(([hash]) => hash.startsWith(`#/${kind}/`));
  assert.deepEqual(['networks', 'addresses', 'ports', 'jobs'].map((kind) => of(kind).length), [3, 4, 3, 5]);
  assert.ok(of('options').length > 100 && of('operations').length === await page.evaluate(async () => (await (await fetch('/webmcp.json')).json()).tools.length), 'every option and operation is reached');
  for (const kind of ['networks', 'addresses', 'ports', 'options', 'operations']) assert.equal(new Set(of(kind).map(([, title]) => title)).size, of(kind).length, `two pages of ${kind} have one title`);
  assert.deepEqual(faults, []);
  await close();
});

test('what one scan did not see is looked for in the others, and a part of a network speaks for none', async () => {
  const { page, faults, close, over, jobs } = await looked();
  const answer = (host, port) => ({ ip: `10.0.0.${host}`, port, proto: 'tcp', time: 1797606344, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64 });
  const scan = (n, more, plan) => ({ ...jobs[1], id: `202612300900${10 + n}-0000000000${10 + n}`, label: null, created: jobs[1].created - n * 60_000, ...more, plan: { ...jobs[1].plan, ...plan } });
  // The newest is the rest of a resumed scan; nine more asked another port; the last alone heard from one address.
  over.jobs = [scan(0, { operation: 'scan.resume' }, { whole: false }), ...Array.from({ length: 9 }, (_, i) => scan(i + 1, {}, { ports: '80', whole: true })), scan(10, { state: 'cancelled' }, { ports: '1-65535' })];
  over.kept = Object.fromEntries(over.jobs.map((j) => [j.id, [answer(1, 80)]]));
  over.kept[over.jobs[0].id] = [];
  over.kept[over.jobs[10].id] = [answer(1, 80), answer(9, 443)];
  await visit(page, '#/networks/10.0.0.0%2F24');
  await page.getByText('Nothing: every port both asked says the same.').waitFor();
  await visit(page, '#/addresses/10.0.0.1');
  await page.getByText('7 of 8 scans').waitFor();
  await visit(page, '#/jobs');
  await page.locator('tr[data-kind=network]').getByText(/^found .* ago$/).waitFor();
  // Closed, all of it, and the address says so.
  await page.locator('tr[data-kind=network]').getByRole('button').click();
  await page.waitForURL(/open=/);
  for (const button of await page.locator('tr[data-kind=network] button[aria-expanded=true]').all()) await button.click();
  await visit(page, '#/networks/10.0.0.0%2F24');
  await page.getByText('Nothing: every port both asked says the same.').waitFor();
  assert.match(await page.locator('#main .ui-figures').innerText(), /Addresses\s+1\s/, 'the figures of the last scan of all of it');
  await visit(page, '#/addresses/10.0.0.9');
  await page.locator('.matrix').getByRole('link', { name: 'tcp/443' }).click();
  await page.getByRole('heading', { name: 'tcp/443' }).waitFor();
  assert.deepEqual(await page.locator('tbody td:first-child').allTextContents(), ['10.0.0.9'], 'heard of by a cancelled scan alone, and still found');
  // More networks than are searched is said.
  over.jobs = Array.from({ length: 21 }, (_, i) => scan(i, { records: 0 }, { ranges: [`10.0.${i}.0/24`] }));
  over.kept = {};
  await visit(page, '#/ports/tcp%2F80');
  await page.getByText('Of the 20 networks scanned last; there are 21.').waitFor();
  await visit(page, '#/jobs');
  await page.getByText('21 networks, 21 of 21 scans').waitFor();
  assert.equal(await page.locator('tr[data-kind=network] button[aria-expanded=true]').count(), 1, 'of many networks one is open');
  await page.locator('tr[data-kind=network] button[aria-expanded=true]').click();
  await page.waitForURL(/open=none/);
  assert.deepEqual(faults, []);
  await close();
});

test('a scan of days with thousands of events is drawn while it runs', async () => {
  const { page, faults, close, over, jobs } = await looked();
  const time = jobs[1].created;
  const job = { ...jobs[1], id: '20261230070000-000000000007', state: 'running', finished: null, records: 0, plan: { ...jobs[1].plan, ranges: ['10.0.0.0/20'], ports: '1-1000' } };
  const record = (i) => ({ ip: `10.0.${i >> 8}.${i & 255}`, port: 1 + (i % 30), proto: 'tcp', time: time / 1000 + i * 900, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64 });
  const events = [...Array.from({ length: 700 }, (_, i) => ['record', record(i)]), ['record', { ...record(3), kind: 'banner', status: undefined, service: 'ssh', banner: 'SSH-2.0' }]];
  // Most of it was found before the page was opened, so it is large from the first event on.
  over.kept = { ...over.kept, [job.id]: Array.from({ length: 600 }, (_, i) => record(i)) };
  let state = job;
  await page.route(`**/jobs/${job.id}`, (route) => route.fulfill({ json: state }));
  await page.route(`**/jobs/${job.id}/stream`, (route) => route.fulfill({ contentType: 'text/event-stream', body: events.map(([type, data], seq) => `id: ${seq + 1}\nevent: ${type}\ndata: ${JSON.stringify({ seq: seq + 1, time, type, data })}\n\n`).join('') }));
  await visit(page, `#/jobs/${job.id}`);
  await page.getByText('700 of 700 addresses').waitFor();
  await page.getByText(/^New addresses every \d{5} s, from/).waitFor();
  const first = page.locator('tr[data-kind=block]').first();
  assert.match(await first.textContent(), /^10\.0\.0\.0\/24/);
  // A click anywhere on a line that has no page opens it in place.
  await first.locator('td').last().click();
  await page.locator('tr[data-kind=address]').first().waitFor();
  assert.deepEqual(await misfits(page), []);
  await page.getByRole('tab', { name: /^Events/ }).click();
  assert.equal((await page.getByRole('tabpanel').locator('pre').innerText()).trim().split('\n').length, 200, 'the last of them');
  // Sixteen names of four figures have no room beside each other, so they stand upright and none meets the next.
  over.kept[job.id] = Array.from({ length: 600 }, (_, i) => ({ ...record(i), port: 8001 + (i % 30) }));
  events.length = 1;
  await visit(page, '#/status');
  await visit(page, `#/jobs/${job.id}`);
  await page.locator('tr.crowded').waitFor({ state: 'attached' });
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.equal(await page.locator('th.port', { hasText: '8001' }).evaluate((e) => getComputedStyle(e).writingMode), 'vertical-rl');
  assert.deepEqual(await misfits(page), []);
  // A port that answers now takes the place of one of the first; that one is under the button, not behind it.
  await page.getByRole('button', { name: 'Show all 31' }).waitFor();
  assert.deepEqual(await page.locator('.ui-facets > *').evaluateAll((all) => [all.length, all.at(-1).textContent]), [17, 'Show all 31']);
  await shot(page, 'many-ports');
  // Nothing has happened yet, and it says so.
  events.length = 0;
  state = { ...job, state: 'queued', started: null };
  await visit(page, '#/status');
  await visit(page, `#/jobs/${job.id}?view=events`);
  await page.getByText('No events.').waitFor();
  assert.deepEqual(faults, []);
  await close();
});

test('the tree follows a long queue, and a job that is gone leaves it', async () => {
  const { page, faults, close, over, jobs } = await looked();
  const [, gone, kept] = jobs;
  const running = (percent) => ({ ...kept, id: '20261230080000-000000000000', label: 'the oldest', state: 'running', finished: null, created: 1, progress: { ...kept.progress, percent }, plan: { ...kept.plan, ranges: ['10.0.3.0/24'] } });
  const pruned = { ...running(0), id: '20261230080001-000000000001', label: 'pruned', plan: { ...kept.plan, ranges: ['10.0.5.0/24'] } };
  let refused = 0;
  await page.route(`**/web/v1/jobs/${gone.id}/results*`, (route) => { refused += 1; return route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'no such job', retry: false, details: [] } } }); });
  await page.route(`**/web/v1/jobs/${kept.id}/results*`, (route) => { refused += 1; return refused < 4 ? route.fulfill({ status: 500, json: { error: { code: 'internal', message: 'broken by this test', retry: true, details: [] } } }) : route.fulfill({ json: { records: over.kept[kept.id], next: null } }); });
  await page.route(/\/web\/v1\/jobs\/20261230080000-000000000000$/, (route) => route.fulfill({ json: running(77) }));
  await page.route(/\/web\/v1\/jobs\/20261230080001-000000000001$/, (route) => route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'no such job', retry: false, details: [] } } }));
  over.jobs = [gone, kept, running(1), pruned];
  await visit(page, '#/jobs');
  await page.locator('tbody tr', { hasText: '10.0.3.0/24' }).first().waitFor();
  over.jobs = [kept];
  await page.locator('tbody tr', { hasText: '10.0.3.0/24' }).getByText('77 %').first().waitFor();
  assert.equal(await page.locator('tbody').getByText('10.0.5.0/24').count(), 0, 'a job that is gone is not shown as running');
  await page.locator('tr[data-kind=network]', { hasText: '10.0.0.0/24' }).getByText('1 scan', { exact: true }).waitFor();
  await page.locator('tr[data-kind=network]', { hasText: '10.0.0.0/24' }).locator('.chips').waitFor();
  assert.deepEqual(faults.filter((fault) => !/404|500/.test(fault)), []);
  await close();
});

test('a plan that comes late says nothing of the form as it is now', async () => {
  const { page, faults, close } = await open(chrome, server.url);
  await ready(page);
  let held;
  await page.route('**/scans/plan', (route) => { if (!held && route.request().postDataJSON().retries === 1) held = route; else route.continue(); });
  await visit(page, '#/scan?range=10.0.0.0/30&ports=80&offline=true&retries=1');
  await until('the first plan is on the way', () => held);
  await page.getByText(/^rate \(/).click();
  await page.getByLabel('retries').fill('4');
  await page.locator('dl div', { hasText: 'Probes' }).getByText('20', { exact: true }).waitFor();
  const answered = page.waitForResponse((r) => r.request().postDataJSON()?.retries === 1);
  await held.continue();
  await answered;
  await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  assert.equal(await page.locator('dl div', { hasText: 'Probes' }).locator('dd').innerText(), '20');
  assert.deepEqual(faults, []);
  await close();
});

test('scans that cannot be compared say nothing about what changed', async () => {
  const { page, faults, close, over, jobs } = await looked();
  const answer = { ip: '10.0.0.1', port: 80, proto: 'tcp', time: 1797606344, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64 };
  const scan = (n, range, more, plan) => ({ ...jobs[1], id: `2026123009000${n}-00000000000${n}`, label: null, ...more, plan: { ...jobs[1].plan, ranges: [range], ...plan } });
  // One network whose only scan was stopped, one whose scans asked what is no port range.
  over.jobs = [scan(1, '10.0.0.0/24', { state: 'cancelled' }), scan(2, '10.0.4.0/24', {}, { ports: 'I:0' }), scan(3, '10.0.4.0/24', {}, { ports: 'I:0' })];
  over.kept = { [over.jobs[0].id]: [answer], [over.jobs[1].id]: [{ ...answer, ip: '10.0.4.1' }], [over.jobs[2].id]: [] };
  for (const [range, ip] of [['10.0.0.0/24', '10.0.0.1'], ['10.0.4.0/24', '10.0.4.1']]) {
    await visit(page, `#/networks/${encodeURIComponent(range)}`);
    await page.locator('#main tbody tr', { hasText: ip }).waitFor();
    assert.equal(await page.locator('#main').getByText(/now open|no open answer now/).count(), 0);
  }
  assert.deepEqual(faults, []);
  await close();
});

test('the pictures of the documents are the pages themselves, light and dark', async () => {
  const { page, faults, close, over, jobs } = await looked();
  // An hour after the last scan, whenever this runs. No network has these addresses in a document of ours.
  await page.clock.setFixedTime(jobs[1].created + 3_600_000);
  const ports = { 1: [53, 80, 443], 10: [22], 12: [22, 80, 443], 20: [22, 5432], 21: [22, 5432], 30: [22, 80, 443, 8080], 31: [22, 80, 443, 8080], 44: [80, 631], 77: [22, 3389] };
  const scan = (n, { left = [], label = null, range = '10.0.0.0/24', net = '10.0.0' } = {}) => {
    const records = Object.entries(ports).filter(([host]) => !left.includes(Number(host))).flatMap(([host, open]) => open.map((port, i) => ({ ip: `${net}.${host}`, port, proto: 'tcp', time: jobs[1].created / 1000 + Number(host) / 10 + i, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64 })));
    const id = `2026123008000${n}-00000000000${n}`;
    const at = jobs[1].created - n * 21_600_000;
    return [{ ...jobs[1], id, label, created: at, started: at, finished: at + 7800 + n * 100, records: records.length, plan: { ...jobs[1].plan, ranges: [range], ports: '22,53,80,443,631,3389,5432,8080' } }, records];
  };
  const all = [scan(0, { label: 'after the update' }), scan(1, { left: [44, 77] }), scan(2, { left: [31, 44] }), scan(3, { left: [31, 77], label: 'before' }), scan(4, { range: '10.0.8.0/24', net: '10.0.8', left: [30, 31, 77] })];
  over.jobs = all.map(([j]) => j);
  over.kept = Object.fromEntries(all.map(([j, records]) => [j.id, records]));
  await page.setViewportSize({ width: 1280, height: 640 });
  for (const mode of ['light', 'dark']) {
    for (const [name, hash, last] of [['jobs', '#/jobs', '10.0.0.77'], ['network', '#/networks/10.0.0.0%2F24', '10.0.0.77'], ['port', '#/ports/tcp%2F22', '10.0.0.77']]) {
      await visit(page, '#/status');
      await visit(page, hash);
      await page.locator('#main tbody tr', { hasText: last }).first().waitFor();
      await shot(page, `page-${name}-${mode}`);
      if (mode === 'light') { await page.setViewportSize({ width: 390, height: 844 }); assert.deepEqual(await misfits(page), []); await shot(page, `phone-${name}`); await page.setViewportSize({ width: 1280, height: 640 }); }
    }
    await page.getByRole('button', { name: 'Switch between light and dark' }).click();
    // The picture is of the page, not of the button that was pressed for it.
    await page.mouse.move(640, 639);
    await page.evaluate(() => document.activeElement.blur());
  }
  assert.deepEqual(faults, []);
  await close();
});

test('an option has a page: what it means, what it takes, and who has it', async () => {
  const { page, faults, close } = await open(chrome, `${server.url}/#/options`);
  await ready(page);
  await page.getByLabel('Search').fill('max-rate');
  await page.locator('tbody tr').filter({ has: page.getByRole('link', { name: 'rate', exact: true }) }).locator('td').nth(1).click();
  await page.getByRole('heading', { name: 'rate' }).waitFor();
  assert.equal(await page.title(), 'rate - masscand');
  assert.ok(await page.locator('.ui-leads a').count() > 3);
  // Each kind of use has a page that says where the option went.
  const names = await page.evaluate(async () => Object.values(Object.groupBy((await (await fetch('/api/v1/contract/options')).json()).options, (o) => o.use)).map((some) => some[0].name));
  for (const name of names) { await visit(page, `#/options/${name}`); await page.getByRole('heading', { name, exact: true }).waitFor(); assert.deepEqual(await misfits(page), []); }
  await visit(page, '#/options/nothing-of-the-kind');
  await page.getByRole('alert').getByText('no option nothing-of-the-kind').waitFor();
  assert.deepEqual(faults, []);
  await close();
});

test('the jobs are a tree: a network, its scans, what they found', async () => {
  const own = await serve();
  const { page, faults, close } = await open(chrome, own.url);
  await ready(page);
  await page.waitForURL(/#\/scan$/);
  const start = (more, path = '/scans') => page.evaluate(async ([m, p]) => {
    const body = JSON.stringify({ range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0, ...m });
    const answer = await (await fetch(`/api/v1${p}`, { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json();
    return (answer.job ?? answer).id;
  }, [more, path]);
  const first = await start({ label: 'the first look' }, '/scans/run');
  const second = await start({ label: 'the second look' }, '/scans/run');
  const elsewhere = await start({ range: ['10.0.8.0/30'] }, '/scans/run');
  const long = await start({ label: 'the long one', range: ['10.0.4.0/22'], ports: '1-200', rate: 1000 });
  // A real scan is one that was sent; here an offline one is told as if it had been, with what it found.
  const records = Array.from({ length: 12 }, (_, i) => ({ ip: `10.0.0.${i + 1}`, port: i % 2 ? 80 : 22, proto: 'tcp', time: 1797606344, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64 }));
  const banner = { ip: '10.0.0.1', port: 22, proto: 'tcp', time: 1797606344, kind: 'banner', service: 'ssh', banner: 'SSH-2.0-OpenSSH_9.6' };
  let more = null;
  await page.route(/\/web\/v1\/jobs(\?.*)?$/, async (route) => {
    const answer = await (await route.fetch()).json();
    const jobs = answer.jobs.map((j) => ([first, second].includes(j.id) ? { ...j, records: 13, plan: { ...j.plan, transmits: true } } : j));
    const old = route.request().url().includes('after=');
    await route.fulfill({ json: { jobs: old ? [{ ...jobs[0], id: '20251230100010-000000000000', label: 'long ago', created: 1, plan: { ...jobs[0].plan, ranges: ['10.0.12.0/30'] } }] : jobs, next: old ? null : more } });
  });
  await page.route('**/jobs/*/results*', (route) => route.fulfill({ json: { records: [...records, banner], next: null } }));
  await page.evaluate(() => { location.href = location.pathname; });
  await page.waitForURL(/#\/jobs$/);
  const line = (text) => page.locator('tbody tr', { hasText: text }).first();
  await line('10.0.0.0/30').locator('.chips', { hasText: '22 6' }).waitFor();
  assert.deepEqual(await page.locator('tr[data-kind=network] td:first-child').allTextContents(), ['10.0.4.0/221 scan', '10.0.8.0/301 scan', '10.0.0.0/302 scans']);
  assert.deepEqual(await line('10.0.0.0/30').locator('.n').allTextContents().then((c) => c.slice(0, 2)), ['12', '12'], 'the figures of one look, not the sum of two');
  await line('10.0.4.0/22').getByText(/\d+ %/).waitFor();
  // The newest look is open, ten addresses of it, and the way to the rest.
  assert.equal(await page.locator('tr[data-kind=address]').count(), 11);
  await page.getByText('ssh: SSH-2.0-OpenSSH_9.6').waitFor();
  assert.match(await page.getByRole('link', { name: 'All 12 addresses' }).getAttribute('href'), new RegExp(second));
  await line('the first look').locator('.chips', { hasText: '22 6' }).waitFor();
  await line('the first look').getByRole('button').click();
  await until('the older look opens in place', async () => await page.locator('tr[data-kind=address]').count() === 22, 10);
  assert.match(page.url(), new RegExp(`open=${first}`));
  await line('the first look').getByRole('button').click();
  await line('10.0.0.0/30').getByRole('button').click();
  assert.equal(await page.locator('tbody').getByText('the second look').count(), 0, 'a closed network keeps its scans to itself');
  await page.evaluate(axe);
  assert.deepEqual(await violations(page), []);
  // A search opens the way to what it finds and says how much it left out.
  await page.getByLabel('Search').fill('second');
  await page.getByText('1 network, 1 of 4 scans').waitFor();
  await line('10.0.0.0/30').getByText('1 of 2 scans').waitFor();
  assert.deepEqual(await misfits(page), []);
  await page.getByLabel('Search').fill('');
  // It goes on by itself, and what was closed stays closed.
  await page.evaluate((job) => fetch(`/api/v1/jobs/${job}/cancel`, { method: 'POST' }), long);
  await page.getByRole('button', { name: /^cancelled 1$/ }).click();
  await page.getByText('1 network, 1 of 4 scans').waitFor();
  await page.getByRole('button', { name: /^all / }).click();
  assert.equal(await line('10.0.0.0/30').getByRole('button').getAttribute('aria-expanded'), 'false');
  for (const name of ['10.0.4.0/22', '10.0.8.0/30']) await line(name).getByRole('button').click();
  assert.match(page.url(), /open=/);
  assert.equal(await page.locator('tr[data-kind=scan]').count(), 0);
  // A server that holds more than it told says so, and tells the rest when asked.
  more = elsewhere;
  await visit(page, '#/status');
  await visit(page, '#/jobs?open=none');
  await page.getByText('4+ scans').waitFor();
  assert.equal(await page.locator('tr[data-kind=scan]').count(), 0, 'an address that closes everything is kept');
  await page.getByRole('button', { name: 'Older' }).click();
  await line('10.0.12.0/30').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Older' }).count(), 0);
  // The menu holds the networks; the one being read shows its scans, and the focus stays in it.
  await page.locator('#recent a', { hasText: '10.0.0.0/30' }).press('Enter');
  await page.locator('#recent a[aria-current=page]', { hasText: '10.0.0.0/30' }).waitFor();
  assert.equal(await page.evaluate(() => document.getElementById('recent').contains(document.activeElement)), true);
  await page.locator('#recent a', { hasText: 'the second look' }).click();
  await page.locator('#recent a[aria-current=page]', { hasText: 'the second look' }).waitFor();
  assert.deepEqual(faults, []);
  await close();
  await own.stop();
});

const ways = { HTTP: 'curl', 'Command line': 'masscand', GraphQL: /query|mutation|subscription/, 'GraphQL variables': '{', MCP: 'tools/call', WebMCP: 'modelContext' };

test('every operation has a page whose form runs it and shows it on each surface', async () => {
  const { page, faults, close } = await open(chrome, `${server.url}/#/operations`);
  await ready(page);
  assert.equal(await page.locator('tbody tr').count(), contract.tools.length);
  await page.getByRole('combobox', { name: 'Names for' }).selectOption('GraphQL');
  await page.locator('tbody tr', { hasText: 'targetsCidr' }).waitFor();
  await page.getByRole('combobox', { name: 'Names for' }).selectOption('HTTP');
  await page.locator('tbody tr', { hasText: '/api/v1/targets/cidr' }).waitFor();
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
  await page.getByLabel('Search').fill('');
  const some = page.getByRole('group', { name: 'Kinds of options' }).getByRole('button').nth(1);
  const [, many] = (await some.innerText()).match(/(\d+)\s*$/);
  await some.click();
  await page.getByRole('status').filter({ hasText: new RegExp(`^${many} of \\d+ options$`) }).waitFor();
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

test('a form shows its button without scrolling, and the server says its limits in words', async () => {
  const { page, faults, close } = await open(chrome, server.url);
  await ready(page);
  await visit(page, '#/operations/scan.start');
  const end = () => page.getByRole('button', { name: 'Run', exact: true }).evaluate((el) => el.getBoundingClientRect().bottom + scrollY);
  for (const [width, height, most] of [[1280, 640, 600], [390, 844, 950]]) {
    await page.setViewportSize({ width, height });
    assert.ok(await end() <= most, `at ${width} the button ends at ${await end()}`);
  }
  await shot(page, 'phone-form');
  await visit(page, '#/status');
  // The words are the contract's own, with the unit in them; the name of the switch stands beside.
  const { policy } = contract.tools.find((t) => t.name === 'masscan_system_status').outputSchema.properties;
  const said = await page.locator('main dt').allTextContents();
  for (const [name, { description }] of Object.entries(policy.properties)) {
    assert.equal(said.includes(`${description.replace(/\.$/, '')} ${name}`), name !== 'fingerprint', name);
  }
  assert.equal(await page.locator('main dd', { hasText: /^(true|false)$/ }).count(), 0);
  assert.deepEqual(await misfits(page), []);
  await shot(page, 'phone-status');
  assert.deepEqual(faults, []);
  await close();
});

test('every page fits every window, and what is copied is what is shown', async () => {
  const { page, close } = await open(chrome, server.url, { permissions: ['clipboard-read', 'clipboard-write'] });
  await ready(page);
  const found = [];
  for (const hash of ['#/scan?rate=50', '#/jobs', '#/operations', '#/operations/scan.start', '#/operations/bpf.run', '#/options', '#/ide', '#/ide/filter', '#/ide/nothing', '#/status']) {
    await visit(page, hash);
    found.push(...(await misfits(page)).map((fault) => `${hash} ${fault}`));
    // On a phone a line of a list is a few lines of text, not a form.
    await page.setViewportSize({ width: 390, height: 844 });
    const high = await page.locator('main tbody tr').evaluateAll((rows) => rows.reduce((sum, row) => sum + row.offsetHeight, 0) / (rows.length || 1));
    if (!hash.startsWith('#/ide') && high > 90) found.push(`${hash} 390: a row is ${Math.round(high)} high`);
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
  const found = [];
  for (const colorScheme of ['light', 'dark']) {
    const { page, close } = await open(chrome, server.url, { colorScheme, reducedMotion: 'reduce' });
    await ready(page);
    for (const hash of ['#/scan?rate=50', '#/jobs', '#/operations', '#/operations/targets.list', '#/options', '#/status']) {
      await visit(page, hash);
      await page.evaluate(axe);
      found.push(...(await violations(page)).map((v) => `${colorScheme} ${hash} ${v}`));
    }
    await close();
  }
  assert.deepEqual(found, []);
});

test('every line of the page was run by a test above', () => {
  const c = coverage(['app.js', 'job.js', 'tree.js', 'found.js', 'webmcp.js', 'theme.js', 'swagger.js', 'graphiql.js']);
  save('coverage-page.json', c.files);
  assert.deepEqual(c.missed, []);
});
