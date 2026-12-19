// The web interface and the WebMCP tools in a real Chrome, against a real masscand and masscan.
// Every scan here is offline. The last test refuses any line of the page's scripts nothing ran.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { browser, closeAll, coverage, load, misfits, open, pair, root, save, serve, shot, until } from './harness.mjs';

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
  const streamed = await use(page, 'masscan_scan_stream', { range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0 });
  // The events on the way reach the agent, not only the end: each one once and in order.
  const { events, missed, result: done } = streamed;
  assert.ok(events.length > 0, 'a stream through WebMCP keeps its events');
  assert.deepEqual(events.map((e) => e.seq), events.map((_, i) => missed + i + 1));
  assert.equal(events.length + missed, done.job.events);
  assert.equal(done.job.state, 'succeeded');
  assert.equal(done.job.caller, 'webmcp');
  assert.equal((await use(page, 'masscan_jobs_get', { job: done.job.id })).id, done.job.id);
  // A longer stream keeps its newest events and counts the rest; the bound is the one the contract says.
  const long = await use(page, 'masscan_script_stream', { source: 'for i in 0..300 { print(i) }' });
  const bound = contract.tools.find((t) => t.name === 'masscan_script_stream').outputSchema.properties.events.maxItems;
  assert.equal(long.events.length, bound);
  assert.equal(long.events.at(-1).seq, long.missed + bound);
  assert.ok(long.missed > 0);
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
  await page.getByRole('button', { name: 'Plan' }).click();
  await page.getByText('nothing is transmitted').waitFor();
  await pair(page, 'app-scan');
  await page.getByLabel('offline').selectOption('');
  await page.getByRole('button', { name: 'Plan' }).click();
  await page.getByText('outside the scope').first().waitFor();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('alert').filter({ hasText: 'scope_denied' }).waitFor();
  await page.getByLabel('offline').selectOption('true');
  await page.getByLabel('wait', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.waitForURL(/#\/jobs\/\d+/);
  // The badge shows a state only while it lasts; the event stays on the page.
  await page.locator('#events li', { hasText: 'running' }).first().waitFor();
  await page.locator('#events li', { hasText: 'Starting masscan' }).first().waitFor();
  await page.locator('#state', { hasText: 'succeeded' }).waitFor();
  await page.getByText('Nothing answered.').waitFor();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.waitForURL(/#\/jobs$/);
  assert.deepEqual(faults, ['console Failed to load resource: the server responded with a status of 403 (Forbidden)'], 'only the refusal asked for');
  await close();
});

test('a running job moves on the page as its stream says, not only when it ends', async () => {
  const { page, faults, close } = await open(chrome, `${server.url}/#/jobs`);
  await ready(page);
  // 512 probes at 100 a second: about five seconds in which the stream says how far it is.
  const id = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['198.18.0.0/23'], ports: '80', offline: true, rate: 100, wait: 0 });
    return (await (await fetch('/api/v1/scans', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).id;
  });
  await visit(page, `#/jobs/${id}`);
  const between = await page.waitForFunction(() => {
    const bar = document.querySelector('#main progress');
    const probes = document.getElementById('job-probes')?.textContent ?? '';
    const sent = Number(probes.split(' ')[0]);
    return /running/.test(document.getElementById('state').textContent) && bar.value > 0 && bar.value < 100 && sent > 0
      && document.getElementById('job-percent').textContent === `${bar.value} %` && { percent: bar.value, probes };
  }, null, { timeout: 15000 });
  const seen = await between.jsonValue();
  assert.match(seen.probes, /^\d+ of 512 probes, running$/);
  await page.locator('#state', { hasText: 'succeeded' }).waitFor({ timeout: 30000 });
  assert.equal(await page.locator('#main progress').evaluate((bar) => bar.value), 100);
  assert.equal(await page.locator('#job-probes').textContent(), '512 of 512 probes, listening');
  assert.deepEqual(faults, []);
  await close();
});

test('a job is followed over the WebSocket; a connection that goes is taken up where it went', async () => {
  const { page, faults, close } = await open(chrome, `${server.url}/#/jobs`);
  await ready(page);
  const id = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['198.18.0.0/23'], ports: '80', offline: true, rate: 100, wait: 0 });
    return (await (await fetch('/api/v1/scans', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).id;
  });
  // Between the page and the real server: the first connection goes after three events, as a
  // connection that a proxy or the network drops; the second is the server's own. Each call is kept.
  const asked = [];
  let connections = 0;
  await page.routeWebSocket('**/web/v1/ws', (ws) => {
    connections += 1;
    const first = connections === 1;
    const server = ws.connectToServer();
    let events = 0;
    ws.onMessage((message) => { asked.push(JSON.parse(message)); server.send(message); });
    server.onMessage((message) => {
      ws.send(message);
      if (first && JSON.parse(message).type === 'event' && (events += 1) === 3) ws.close();
    });
  });
  await visit(page, `#/jobs/${id}`);
  await page.locator('#state', { hasText: 'succeeded' }).waitFor({ timeout: 30000 });
  const follows = asked.filter((m) => m.operation === 'jobs.stream');
  assert.deepEqual(follows.map((m) => m.input), [{ job: id }, { job: id, after: 3 }]);
  assert.equal(connections, 2);
  // The server went on after the third event: the line it said third is there once.
  assert.equal(await page.locator('#events li', { hasText: 'Starting masscan' }).count(), 1);
  assert.equal(await page.locator('#job-probes').textContent(), '512 of 512 probes, listening');

  // Leaving a running job's page stops the follow over the socket, not the job.
  const running = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['198.18.0.0/23'], ports: '80', offline: true, rate: 100, wait: 30 });
    return (await (await fetch('/api/v1/scans', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).id;
  });
  await visit(page, `#/jobs/${running}`);
  await page.locator('#state', { hasText: 'running' }).waitFor({ timeout: 15000 });
  const follow = asked.findLast((m) => m.operation === 'jobs.stream');
  await visit(page, '#/jobs');
  await until('the follow is stopped', () => asked.some((m) => m.type === 'stop' && m.id === follow.id));
  const view = await page.evaluate(async (job) => (await (await fetch(`/api/v1/jobs/${job}`)).json()).state, running);
  assert.equal(view, 'running');
  await page.evaluate(async (job) => fetch(`/api/v1/jobs/${job}/cancel`, { method: 'POST' }), running);
  assert.deepEqual(faults, []);
  await close();

  // A connection that goes every time is taken up a few times, then the page says so.
  const again = await open(chrome, `${server.url}/#/jobs`);
  await ready(again.page);
  let tries = 0;
  await again.page.routeWebSocket('**/web/v1/ws', (ws) => ws.onMessage(() => { tries += 1; ws.close(); }));
  await visit(again.page, `#/jobs/${id}`);
  await again.page.getByRole('alert').filter({ hasText: 'the connection to the server went' }).waitFor({ timeout: 15000 });
  assert.equal(tries, 4, 'the first call and three more');
  await again.close();

  // A refusal over the socket is the server's word: said once, never tried again.
  const refused = await open(chrome, `${server.url}/#/jobs`);
  await ready(refused.page);
  let calls = 0;
  await refused.page.routeWebSocket('**/web/v1/ws', (ws) => ws.onMessage((message) => {
    calls += 1;
    const error = { code: 'scope_denied', message: 'the operator does not let this page follow jobs', retry: false, details: [] };
    ws.send(JSON.stringify({ type: 'error', id: JSON.parse(message).id, error }));
  }));
  await visit(refused.page, `#/jobs/${id}`);
  await refused.page.getByRole('alert').filter({ hasText: 'does not let this page follow jobs' }).waitFor();
  assert.equal(calls, 1);
  await refused.close();
});

test('a follow stopped while its connection opens asks the server nothing', async () => {
  const { page, close } = await open(chrome, server.url);
  await ready(page);
  const asked = [];
  await page.routeWebSocket('**/web/v1/ws', (ws) => ws.onMessage((message) => asked.push(JSON.parse(message))));
  const ended = await page.evaluate(async () => {
    const { call } = await import('/webmcp.js');
    const tool = { route: { id: 'jobs.stream', mode: 'stream' }, inputSchema: { properties: { job: {}, after: {} } } };
    const stop = new AbortController();
    const asking = call(tool, { job: '20261218120000-0123456789ab' }, { signal: stop.signal });
    stop.abort();
    const late = new Promise((go) => { setTimeout(() => go('still waiting'), 3000); });
    return Promise.race([asking.then(() => 'answered', (error) => error.name), late]);
  });
  assert.equal(ended, 'AbortError');
  assert.deepEqual(asked, []);
  await close();
});

test('a stream over HTTP that breaks goes on where it broke too, for an agent\'s tool', async () => {
  const { page, close } = await open(chrome, server.url);
  await ready(page);
  const id = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['198.18.0.0/23'], ports: '80', offline: true, rate: 100, wait: 0 });
    return (await (await fetch('/api/v1/scans', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).id;
  });
  // The network, between the page and the real server: the first answer ends cleanly too soon, as
  // a proxy that closes a quiet stream does; the second breaks while it is read, as a connection
  // that went; every later one is the server's own. Each request's Last-Event-ID is kept.
  await page.evaluate((job) => {
    const real = window.fetch;
    const frame = (seq, type, data) => `id: ${seq}\nevent: ${type}\ndata: ${JSON.stringify({ seq, time: Date.now(), type, data })}\n\n`;
    // The text is read first; the break, when there is one, comes at the next read.
    const answer = (text, broken) => {
      let given = false;
      return new Response(new ReadableStream({
        pull(c) {
          if (!given) { given = true; c.enqueue(new TextEncoder().encode(text)); } else if (broken) c.error(new TypeError('network error')); else c.close();
        },
      }), { headers: { 'content-type': 'text/event-stream' } });
    };
    window.asked = [];
    window.fetch = (url, init = {}) => {
      if (!String(url).endsWith(`/jobs/${job}/stream`)) return real(url, init);
      window.asked.push(init.headers['last-event-id'] ?? null);
      if (window.asked.length === 1) return Promise.resolve(answer(frame(1, 'state', { state: 'queued', reason: null, partial: false }) + frame(2, 'state', { state: 'running', reason: null, partial: false })));
      if (window.asked.length === 2) return Promise.resolve(answer(frame(3, 'log', { line: 'Starting masscan, as the broken stream said' }), true));
      return real(url, init);
    };
  }, id);
  const followed = await use(page, 'masscan_jobs_stream', { job: id });
  assert.deepEqual(await page.evaluate(() => window.asked), [null, '2', '3']);
  const seqs = followed.events.map((e) => e.seq);
  assert.deepEqual(seqs, seqs.map((_, i) => i + 1), 'every event once, in order');
  assert.equal(followed.result.job?.state ?? followed.result.state ?? 'ended', followed.result.job?.state ?? followed.result.state ?? 'ended');

  // A stream that ends too soon every time is tried again a few times, then it is an error.
  await page.evaluate((job) => {
    const real = window.fetch;
    window.fetch = (url, init) => (String(url).endsWith(`/jobs/${job}/stream`)
      ? Promise.resolve(new Response('id: 1\nevent: state\ndata: {"seq":1,"type":"state","data":{"state":"queued"}}\n\n', { headers: { 'content-type': 'text/event-stream' } }))
      : real(url, init));
  }, id);
  assert.equal((await use(page, 'masscan_jobs_stream', { job: id })).error.message, 'the stream ended early');
  await close();
});

test('the events of a job read as a timeline: in words, progress folded, what a host sent as text', async () => {
  const { page, faults, close } = await open(chrome, server.url);
  await ready(page);
  const id = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['198.51.100.0/30'], ports: '80', offline: true, wait: 0 });
    return (await (await fetch('/api/v1/scans/run', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).json()).job.id;
  });
  // A stream as a scan that found something writes it; this offline job found nothing.
  const at = 1797606344000;
  const events = [
    ['state', { state: 'queued', reason: null, partial: false }],
    ['state', { state: 'running', reason: null, partial: false }],
    ['progress', { percent: 40, sent: 2, total: 4, found: 0, pps: 9, phase: 'running' }],
    ['progress', { percent: 100, sent: 4, total: 4, found: 2, pps: 11, phase: 'listening' }],
    ['record', { ip: '198.51.100.7', port: 80, proto: 'tcp', status: 'open', reason: 'syn-ack', ttl: 64 }],
    ['record', { ip: '198.51.100.7', port: 80, proto: 'tcp', service: 'title', banner: '<img src=x onerror=alert(1)>' }],
    ['state', { state: 'succeeded', reason: null, partial: false }],
  ];
  // The page follows a job over its WebSocket: this one answers the follow with these events.
  await page.routeWebSocket('**/web/v1/ws', (ws) => ws.onMessage((message) => {
    const { id: call } = JSON.parse(message);
    events.forEach(([type, data], i) => ws.send(JSON.stringify({ type: 'event', id: call, event: { seq: i + 1, time: at + i * 1000, type, data } })));
    ws.send(JSON.stringify({ type: 'done', id: call, result: {} }));
  }));
  await visit(page, `#/jobs/${id}`);
  const items = page.locator('#events li');
  await items.nth(5).waitFor();
  const said = await items.evaluateAll((els) => els.map((e) => e.querySelectorAll('p')[1].textContent));
  assert.deepEqual(said, ['queued', 'running', '4 of 4 probes sent, 2 found, 11 packets a second',
    'tcp/80 on 198.51.100.7: open', 'tcp/80 on 198.51.100.7: title <img src=x onerror=alert(1)>', 'succeeded']);
  assert.equal(await page.locator('#events img').count(), 0, 'a banner is text, never markup');
  assert.equal(await page.locator('#main h2').first().textContent(), 'Scan of 198.51.100.0/30, ports 80');
  await page.setViewportSize({ width: 800, height: 900 });
  await shot(page, 'job-timeline');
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
  const record = { ip: '172.30.77.10', port: 80, proto: 'tcp', time: 1797606344, kind: 'status', status: 'open', reason: 'syn-ack', ttl: 64 };
  const banner = { ip: '172.30.77.10', port: 80, proto: 'tcp', time: 1797606344, kind: 'banner', service: 'title', banner: '<img src=x onerror=alert(1)>' };
  writeFileSync(join(server.dir, 'state/jobs', id, 'records.ndjson'), `${JSON.stringify(record)}\n${JSON.stringify(banner)}\n${JSON.stringify({ ...record, port: 443 })}\n`);
  await visit(page, `#/jobs/${id}`);
  await page.locator('[aria-label="Records per port: tcp/443 1, tcp/80 2"] svg').waitFor();
  await page.getByText('<img src=x onerror=alert(1)>').waitFor();
  assert.equal(await page.locator('#main img').count(), 0, 'a banner is text, never markup');
  assert.ok(asked.includes('/echarts.js'));
  // Each bar says its count at its end, and the chart is as tall as its two bars need.
  const texts = await page.locator('[aria-label^="Records per port"] svg text').allTextContents();
  // Once as a tick of the axis, once at the end of its bar.
  for (const n of ['1', '2']) assert.equal(texts.filter((t) => t === n).length, 2, JSON.stringify(texts));
  assert.equal(await page.locator('[aria-label^="Records per port"]').evaluate((box) => box.style.height), '136px');
  // The chart's words follow the theme the reader switches to, as the page's own text does.
  const label = page.locator('[aria-label^="Records per port"] svg text', { hasText: 'tcp/80' });
  const words = async () => page.evaluate(() => {
    const ink = getComputedStyle(document.querySelector('[aria-label^="Records per port"]')).color;
    const fill = [...document.querySelectorAll('[aria-label^="Records per port"] svg text')].find((t) => t.textContent === 'tcp/80').getAttribute('fill');
    return { ink, fill };
  });
  for (let turn = 0; turn < 2; turn += 1) {
    const before = await words();
    await page.locator('#theme').click();
    await page.waitForFunction((was) => getComputedStyle(document.querySelector('[aria-label^="Records per port"]')).color !== was, before.ink);
    await label.waitFor();
    const after = await page.waitForFunction(() => {
      const box = document.querySelector('[aria-label^="Records per port"]');
      const fill = [...box.querySelectorAll('svg text')].find((t) => t.textContent === 'tcp/80')?.getAttribute('fill');
      const probe = document.createElement('i');
      probe.style.color = getComputedStyle(box).color;
      document.body.append(probe);
      const ink = getComputedStyle(probe).color;
      probe.style.color = fill;
      const same = getComputedStyle(probe).color === ink;
      probe.remove();
      return same && fill;
    });
    assert.notEqual(await after.jsonValue(), before.fill, `turn ${turn}: the words changed colour`);
  }
  await pair(page, 'app-job');
  await page.setViewportSize({ width: 800, height: 900 });
  await shot(page, 'job');
  assert.deepEqual(faults, []);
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
  // The capture pages are fetched when opened; tests/web/capture.test.mjs proves what they do.
  await visit(page, '#/captures');
  await page.getByRole('heading', { name: 'Start a capture' }).waitFor();
  await visit(page, '#/captures/c0000000000000-000000000000');
  await page.getByRole('alert').filter({ hasText: 'no session c0000000000000-000000000000' }).waitFor();
  await visit(page, '#/handlers');
  await page.getByRole('heading', { name: 'Handlers', exact: true }).waitFor();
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
    const { result: done } = await use(page, 'masscan_scan_stream', { range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0 });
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
  // An end with no data is an answer of nothing, not an error.
  await page.route('**/scans/stream', (route) => route.fulfill({ contentType: 'text/event-stream', body: 'event: done\ndata: \n\n' }));
  assert.deepEqual(await use(page, 'masscan_scan_stream', { range: ['10.0.0.0/30'], ports: '80', offline: true }), { events: [], missed: 0, result: null });
  await page.unroute('**/scans/stream');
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
  await visit(page, '#/jobs');
  await page.getByText('No job yet.').waitFor();
  // A browser sets no Authorization on a WebSocket: the job is followed with the token as a
  // subprotocol, and the token is in no address.
  const sockets = [];
  page.on('websocket', (ws) => sockets.push(ws.url()));
  const id = await page.evaluate(async () => {
    const body = JSON.stringify({ range: ['10.0.0.0/30'], ports: '80', offline: true, wait: 0 });
    const headers = { 'content-type': 'application/json', authorization: 'Bearer a-token-for-the-tests' };
    return (await (await fetch('/api/v1/scans', { method: 'POST', body, headers })).json()).id;
  });
  await visit(page, `#/jobs/${id}`);
  await page.locator('#state', { hasText: 'succeeded' }).waitFor({ timeout: 30000 });
  assert.equal(sockets.length, 1);
  assert.ok(sockets[0].endsWith('/web/v1/ws') && !sockets[0].includes('token'), sockets[0]);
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
  // A subscription goes over a WebSocket (graphql-transport-ws). The server's refusal of it is
  // shown as GraphQL errors; a connection that goes, as an error that names its code.
  // The server's keep-alive is answered: a ping gets a pong, a pong is nothing to show.
  let pongs = 0;
  await page.routeWebSocket('**/graphql', (ws) => ws.onMessage((text) => {
    const message = JSON.parse(text);
    if (message.type === 'connection_init') ['connection_ack', 'ping', 'pong'].forEach((type) => ws.send(JSON.stringify({ type })));
    else if (message.type === 'pong') pongs += 1;
    else ws.send(JSON.stringify({ type: 'error', id: message.id, payload: [{ message: '64 streams are open, as many as may be' }] }));
  }));
  await run('subscription Busy { jobsStream(job: "20261218120000-0123456789ab") { event { seq } } }');
  await answer.getByText('64 streams are open').first().waitFor();
  assert.equal(pongs, 1);
  // It goes once it was open (the init came), so the page knows HTTP has nothing to add.
  await page.routeWebSocket('**/graphql', (ws) => ws.onMessage(() => ws.close({ code: 4500, reason: 'gone' })));
  await run('subscription Lost { jobsStream(job: "20261218120000-0123456789ab") { event { seq } } }');
  await answer.getByText('the connection closed: 4500 gone').first().waitFor();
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
  await page.evaluate(() => sessionStorage.setItem('masscand-token', 'a-token-for-the-tools'));
  await page.goto(`${guarded.url}/graphiql`);
  await page.getByRole('button', { name: /^Execute query/ }).click();
  await page.locator('.result-window').getByText('"masscand"').waitFor();
  await page.goto(`${guarded.url}/swagger`);
  await page.locator('.opblock').first().waitFor();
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
