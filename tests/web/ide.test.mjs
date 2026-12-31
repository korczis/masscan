// The editor page in a real Chrome: scripts and filters, written, checked, run and followed,
// against a real masscand. Nothing here transmits. The last test refuses any line nothing ran.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { until, browser, closeAll, coverage, load, misfits, open, root, save, serve, shot } from './harness.mjs';

let server;
let chrome;
before(async () => { [server, chrome] = await Promise.all([serve(), browser()]); });
afterEach(closeAll);
after(async () => { await chrome?.close(); await server?.stop(); });

const editor = (page, label) => page.getByRole('textbox', { name: label, exact: true });
const type = async (page, label, text) => {
  await editor(page, label).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(text);
};
const at = async (view, options) => {
  const opened = await open(chrome, `${server.url}/#/ide/${view}`, options);
  await editor(opened.page, view.startsWith('filter') ? 'Filter' : 'Script').waitFor();
  return opened;
};
const compiled = (page, text) => page.getByRole('status').filter({ hasText: text }).waitFor();

test('a script is checked as it is written, run, and shown at work', async () => {
  const { page, faults } = await at('script');
  await page.getByRole('status').filter({ hasText: 'scan.plan (process)' }).waitFor();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.locator('#ended', { hasText: 'succeeded' }).waitFor();
  await page.locator('pre', { hasText: '100 pps' }).waitFor();
  assert.equal(await page.getByRole('region', { name: 'Calls', exact: true }).locator('tbody tr').count(), 3);
  // The calls are drawn over time; a choice there leads to the row.
  const bars = page.getByRole('img', { name: /^3 calls over time, 0 of them refused/ }).locator('path[fill="#2a78d6"]');
  await bars.nth(2).waitFor();
  // A short call is drawn wider than it was, so the next may cover its middle; its beginning is always seen.
  await bars.nth(1).click({ position: { x: 0.5, y: 4 } });
  await page.locator('#main tbody tr:nth-child(2).bg-brand-softer').waitFor();
  await page.getByText('2. scan.plan').waitFor();
  await shot(page, 'ide-script');
  for (const name of ['two-steps', 'follow-a-job', 'filter-for-a-scan', 'block-by-block']) {
    await page.getByLabel("The server's scripts").selectOption(name);
    await page.waitForFunction((n) => location.hash.includes(`name=${n}`), name);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await page.locator('#ended', { hasText: 'succeeded' }).waitFor();
  }
  assert.deepEqual(faults, []);
});

test('a script that fails says where, one that does not parse is not run, one that waits is stopped', async () => {
  const { page } = await at('script');
  await type(page, 'Script', 'let a = 1;\nscan_plan(#{ range: ["10.0.0.0/30"], rats: a })');
  await page.locator('.cm-lintRange-warning').waitFor();
  await page.keyboard.press('ControlOrMeta+Enter');
  await page.locator('#ended', { hasText: 'invalid_input' }).waitFor();
  await page.getByRole('button', { name: 'Go to line 2' }).click();
  assert.equal(await page.evaluate(() => document.activeElement.closest('.cm-editor') !== null), true);
  await type(page, 'Script', 'let = 1;');
  await page.getByRole('status').filter({ hasText: 'does not parse' }).waitFor();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.locator('#ended', { hasText: 'not run' }).waitFor();
  await page.getByRole('alert').filter({ hasText: 'does not parse' }).waitFor();
  await type(page, 'Script', 'print("waiting"); sleep(60000)');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.locator('pre', { hasText: 'waiting' }).waitFor();
  await page.getByRole('button', { name: 'Stop' }).click();
  await page.locator('#ended', { hasText: 'stopped' }).waitFor();
  await page.getByLabel('params').fill('{');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'params is not JSON' }).waitFor();
  await page.getByLabel('params').fill('');
  await type(page, 'Script', '');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByRole('alert').waitFor();
});

test('the editor completes functions, their keys and the words of a filter, and explains them', async () => {
  const { page } = await at('script');
  const options = page.locator('.cm-tooltip-autocomplete li');
  await type(page, 'Script', 'targets_ci');
  await page.keyboard.press('Control+Space');
  await options.filter({ hasText: 'targets_cidr' }).waitFor();
  await page.waitForTimeout(100);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.cm-content').textContent === 'targets_cidr(#{  })');
  await type(page, 'Script', 'let x = [1, "a"]; /* c\n */ `t\n${x}` 0x1f "\\"" scan_plan(#{ range: [(1)], adapter_p');
  await page.keyboard.press('Control+Space');
  await options.filter({ hasText: 'adapter_port' }).waitFor();
  await page.keyboard.press('Escape');
  await type(page, 'Script', '[1, ');
  await page.keyboard.press('Control+Space');
  await options.filter({ hasText: 'while' }).waitFor();
  await page.keyboard.press('Escape');
  await type(page, 'Script', 'scan_plan(#{ })');
  await page.locator('.cm-line span', { hasText: 'scan_plan' }).hover();
  await page.locator('.cm-about', { hasText: 'scan_plan(#{ ... })' }).waitFor();
  await page.getByLabel('Search the functions').fill('targets_cidr');
  assert.equal(await page.getByRole('region', { name: 'Functions' }).locator('tbody tr').count(), 1);

  await page.evaluate(() => { location.hash = '#/ide/filter'; });
  await type(page, 'Filter', 'portr');
  await page.keyboard.press('Control+Space');
  await options.filter({ hasText: 'portrange' }).waitFor();
  await page.keyboard.press('Escape');
  for (const [word, says] of [['tcp-syn', 'number tcp-syn is 2'], ['vlan', 'vlan is not supported here'], ['host', 'keyword host']]) {
    await type(page, 'Filter', word);
    await page.locator('.cm-line span', { hasText: word }).first().hover();
    await page.locator('.cm-about', { hasText: says }).waitFor();
    await page.mouse.move(0, 0);
  }
});

test('a filter becomes a program, a graph and a verdict on packets', async () => {
  const { page, faults } = await at('filter');
  await compiled(page, /compiles.*instructions/);
  const graph = page.getByRole('application', { name: 'The program as a graph' });
  await page.waitForFunction(() => Number(document.querySelector('.ide-graph').dataset.nodes) > 5);
  const rows = page.getByRole('region', { name: 'Program' }).locator('tbody tr');
  assert.equal(await page.evaluate(() => Number(document.querySelector('.ide-graph').dataset.nodes)), await rows.count(), 'the graph and its text version agree');
  await rows.first().getByRole('button').click();
  await page.locator('.cm-marked').first().waitFor();
  // A verdict belongs to the whole filter: its row is chosen, and no words are marked.
  await rows.last().getByRole('button').click();
  await page.waitForFunction(() => document.querySelector('[aria-label=Program] tbody tr:last-child').classList.contains('bg-brand-softer') && !document.querySelector('.cm-marked'));

  await page.getByRole('button', { name: 'Try', exact: true }).click();
  await compiled(page, /of 2 packets pass/);
  await page.getByRole('button', { name: 'Follow 0' }).click();
  await page.locator('output', { hasText: /^step 1 of/ }).waitFor();
  await page.getByLabel('The way of packet 0').press('ArrowRight');
  await page.locator('output', { hasText: /^step 2 of/ }).waitFor();
  await shot(page, 'ide-filter');

  // The graph by mouse, keyboard and wheel; a plain wheel stays with the page.
  const zoom = () => page.evaluate(() => document.querySelector('.ide-graph').graph.zoom());
  await graph.scrollIntoViewIfNeeded();
  const before = await zoom();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  assert.ok(await zoom() > before);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await graph.press('+');
  const large = await zoom();
  await graph.hover();
  await page.mouse.wheel(0, 10);
  assert.equal(await zoom(), large);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -50);
  await page.keyboard.up('Control');
  await page.waitForFunction((z) => document.querySelector('.ide-graph').graph.zoom() > z, large);
  await page.mouse.down();
  await page.mouse.move(400, 400);
  await page.mouse.up();
  await page.evaluate(() => document.querySelector('.ide-graph').graph.getElementById('1').emit('tap'));
  await page.waitForFunction(() => document.querySelector('.ide-graph').dataset.chosen === '1' && document.querySelectorAll('[aria-label=Program] tbody tr')[1].classList.contains('bg-brand-softer'));
  await page.evaluate(() => document.querySelector('.ide-graph').graph.emit('tap'));

  const paper = () => page.evaluate(() => document.querySelector('.ide-graph').graph.nodes()[0].style('background-color'));
  const light = await paper();
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  await page.waitForFunction((was) => document.querySelector('.ide-graph').graph.nodes()[0].style('background-color') !== was, light);
  assert.deepEqual(faults, []);
});

test('a filter is derived from a scan, refused where it is wrong, and taken along to the scan', async () => {
  const { page } = await at('filter');
  await page.getByRole('button', { name: 'Derive the filter' }).click();
  await page.waitForFunction(() => document.querySelector('.cm-content').textContent.startsWith('arp or icmp'));
  await page.getByText('ARP and ICMP always pass').waitFor();
  await type(page, 'Filter', 'tcp prot 80');
  await compiled(page, 'does not compile');
  await page.locator('.cm-lintRange-error').waitFor();
  await page.getByRole('button', { name: 'Try', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '1:5: ' }).waitFor();
  await type(page, 'Filter', '');
  await compiled(page, 'does not compile');
  await type(page, 'Filter', Array.from({ length: 80 }, (_, i) => `host 10.0.0.${i}`).join(' or '));
  await page.getByText('instructions are too many to draw').waitFor();
  await type(page, 'Filter', 'tcp\nand src port 80');
  await page.getByLabel('link').selectOption('raw');
  await page.waitForURL(/link=raw/);
  await compiled(page, /compiles/);
  await page.reload();
  await compiled(page, /compiles/);
  assert.equal(await page.getByLabel('link').inputValue(), 'raw', 'the address keeps the work');
  await page.getByLabel('A pcap file').setInputFiles({ name: 'two.pcap', mimeType: 'application/octet-stream', buffer: Buffer.from(JSON.parse(readFileSync(join(root, 'docs/generated/webmcp.json'), 'utf8')).tools.find((t) => t.route.id === 'bpf.run').inputSchema.examples[0].data, 'base64') });
  await compiled(page, /of 2 packets pass/);
  await page.getByRole('link', { name: 'Scan with it' }).click();
  await page.getByRole('heading', { name: 'New scan' }).waitFor();
  assert.equal(await page.getByLabel('bpf', { exact: true }).inputValue(), 'tcp and src port 80');
  await page.evaluate(() => { location.hash = '#/ide/nothing'; });
  await page.getByRole('alert').filter({ hasText: 'no editor nothing' }).waitFor();
});

test('the editor says what went wrong, whatever it was, and a late answer changes nothing', async () => {
  const { page } = await at('script');
  await type(page, 'Script', 'let a = [1];\na[5]');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.locator('#ended', { hasText: 'failed' }).waitFor();
  await page.getByRole('button', { name: 'Go to line 2' }).waitFor();
  await page.getByText('parses', { exact: true }).waitFor();
  await type(page, 'Script', '');
  await page.getByText('parses', { exact: true }).waitFor({ state: 'detached' });
  await page.route('**/scripts/check', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"internal","message":"broken by this test","retry":false,"details":[]}}' }));
  await type(page, 'Script', '1');
  await page.getByText('not checked: broken by this test').waitFor();
  await page.unroute('**/scripts/check');
  // Left while its check is on the way, the editor complains to nobody.
  let asked;
  await page.route('**/scripts/check', (route) => { asked = route; });
  await type(page, 'Script', '2');
  await until('the check is on the way', () => asked);

  await page.evaluate(() => { location.hash = '#/ide/filter'; });
  await compiled(page, /compiles/);
  // The answer to the first text comes after the answer to the second.
  let held;
  await page.route('**/bpf/compile', async (route) => {
    const { expression } = route.request().postDataJSON();
    if (expression === 'udp' || expression === 'sctp') { held = route; return; }
    if (expression === 'icmp') { await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"internal","message":"broken by this test","retry":false,"details":[]}}' }); return; }
    await route.continue();
  });
  await type(page, 'Filter', 'udp');
  await until('the first check', () => held);
  await type(page, 'Filter', 'tcp prot 80');
  await compiled(page, 'does not compile');
  const answered = page.waitForResponse((r) => r.request().postDataJSON()?.expression === 'udp');
  await held.continue();
  await answered;
  // A refusal that comes late is no refusal of what stands there now.
  held = undefined;
  await type(page, 'Filter', 'sctp');
  await until('another check', () => held);
  await type(page, 'Filter', 'tcp port 81');
  await compiled(page, /^compiles/);
  const refused = page.waitForResponse((r) => r.request().postDataJSON()?.expression === 'sctp');
  await held.fulfill({ status: 400, contentType: 'application/json', body: '{"error":{"code":"invalid_input","message":"late","retry":false,"details":["1:1: late"]}}' });
  await refused;
  await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  await compiled(page, /^compiles/);
  await type(page, 'Filter', 'tcp prot 80');
  await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  await compiled(page, 'does not compile');

  // More packets than the list shows: the same one, many times.
  const [{ data }] = JSON.parse(readFileSync(join(root, 'docs/generated/webmcp.json'), 'utf8')).tools.find((t) => t.route.id === 'bpf.run').inputSchema.examples;
  const bytes = Buffer.from(data, 'base64');
  const first = bytes.subarray(24, 24 + 16 + bytes.readUInt32LE(32));
  await type(page, 'Filter', 'tcp');
  await compiled(page, /compiles/);
  await page.getByLabel('A pcap file').setInputFiles({ name: 'many.pcap', mimeType: 'application/octet-stream', buffer: Buffer.concat([bytes.subarray(0, 24), ...Array(201).fill(first)]) });
  await compiled(page, 'of 201 packets pass; the first 200 are shown');
  await type(page, 'Filter', 'icmp');
  await page.waitForResponse((r) => r.status() === 500);

  // What the page starts with anyway stays out of the address.
  const { expression } = JSON.parse(readFileSync(join(root, 'docs/generated/webmcp.json'), 'utf8')).tools.find((t) => t.route.id === 'bpf.run').inputSchema.examples[0];
  await page.waitForURL(/expression=icmp/);
  await page.getByLabel('link').selectOption('');
  await type(page, 'Filter', expression);
  await page.waitForURL((url) => !/expression=|link=/.test(url.hash));
});

test('a link opens the same work and runs nothing; a card fills the window and gives it back', async () => {
  const source = 'print("from a link")';
  const { page } = await at(`script?source=${encodeURIComponent(source)}&params=${encodeURIComponent('{"a":1}')}&full=editor`);
  assert.equal(await page.locator('.cm-content').textContent(), source);
  assert.equal(await page.getByLabel('params').inputValue(), '{"a":1}');
  assert.equal(await page.locator('#ended').textContent(), '', 'only a person starts a script');
  const tall = () => page.locator('.ide-full').count();
  assert.equal(await tall(), 1);
  await page.getByRole('button', { name: 'Leave full screen' }).focus();
  await page.keyboard.press('Escape');
  assert.equal(await tall(), 0);
  assert.ok(!page.url().includes('full='));
  await page.evaluate(() => { location.hash = '#/ide/filter?full=graph'; });
  await page.waitForFunction(() => Number(document.querySelector('.ide-full .ide-graph')?.dataset.nodes) > 5);
  await page.getByRole('button', { name: 'Leave full screen' }).click();
  assert.equal(await tall(), 0);
});

test('CodeMirror and the graph are fetched only by the page that draws with them', async () => {
  const { page } = await open(chrome, server.url);
  const asked = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await page.locator('#main h2').first().waitFor();
  assert.deepEqual(asked.filter((p) => ['/ide.js', '/editor.js', '/echarts.js', '/flow.js', '/elk-worker.js'].includes(p)), []);
  await page.evaluate(() => { location.hash = '#/ide/script'; });
  await editor(page, 'Script').waitFor();
  assert.ok(asked.includes('/editor.js') && !asked.includes('/flow.js') && !asked.includes('/echarts.js'));
  await page.evaluate(() => { location.hash = '#/ide/filter'; });
  await page.waitForFunction(() => Number(document.querySelector('.ide-graph')?.dataset.nodes) > 5);
  assert.ok(asked.includes('/flow.js') && asked.includes('/elk-worker.js'));
});

test('a phone shows it without overflow, with large targets, and scrolls past the graph', async () => {
  const { page } = await at('filter', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.waitForFunction(() => Number(document.querySelector('.ide-graph').dataset.nodes) > 5);
  for (const hash of ['#/ide/filter', '#/ide/script']) {
    await page.evaluate((h) => { location.hash = h; }, hash);
    await page.locator('.cm-content').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, hash);
    const small = await page.evaluate(() => [...document.querySelectorAll('#main button, #main nav a, #main select')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44).map((e) => e.textContent.trim()));
    assert.deepEqual(small, [], hash);
  }
  await page.evaluate(() => { location.hash = '#/ide/filter'; });
  await page.waitForFunction(() => Number(document.querySelector('.ide-graph')?.dataset.nodes) > 5);
  const held = await page.evaluate(() => {
    const box = document.querySelector('.ide-graph');
    const { left, top } = box.getBoundingClientRect();
    const touch = (type, points) => {
      const touches = points.map(([x, y], identifier) => new Touch({ identifier, target: box, clientX: left + x, clientY: top + y }));
      const event = new TouchEvent(type, { touches, changedTouches: touches, bubbles: true, cancelable: true });
      box.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const was = box.graph.zoom();
    touch('touchstart', [[50, 50]]);
    const one = touch('touchmove', [[50, 90]]);
    touch('touchstart', [[50, 50], [90, 50]]);
    touch('touchmove', [[50, 50], [90, 50]]);
    const two = touch('touchmove', [[40, 50], [140, 50]]);
    touch('touchend', []);
    return { one, two, grew: box.graph.zoom() > was };
  });
  assert.deepEqual(held, { one: false, two: true, grew: true });
  await shot(page, 'ide-phone');
});

test('both views fit every window, with their answers on them', async () => {
  const found = [];
  for (const view of ['script', 'filter']) {
    const { page, close } = await at(view);
    await page.getByRole('button', { name: view === 'script' ? 'Run' : 'Try', exact: true }).click();
    if (view === 'script') await page.locator('#ended', { hasText: 'succeeded' }).waitFor();
    else await page.getByRole('button', { name: 'Follow 0' }).click();
    if (view === 'filter') await page.locator('output', { hasText: 'step 1 of' }).waitFor();
    found.push(...(await misfits(page)).map((fault) => `${view} ${fault}`));
    await close();
  }
  assert.deepEqual(found, []);
});

test('axe finds nothing on either view, light or dark', async () => {
  const axe = readFileSync(load.resolve('axe-core/axe.min.js'), 'utf8');
  const found = [];
  for (const colorScheme of ['light', 'dark']) {
    for (const view of ['script', 'filter']) {
      const { page, close } = await at(view, { colorScheme, reducedMotion: 'reduce' });
      await compiled(page, /parses|compiles/);
      // With an answer on the page, and as the README shows it.
      if (view === 'script') {
        await page.getByRole('button', { name: 'Run', exact: true }).click();
        await page.getByRole('img', { name: /calls over time/ }).locator('path').nth(2).waitFor({ state: 'attached' });
        await page.locator('#ended', { hasText: 'succeeded' }).waitFor();
      } else {
        await page.waitForFunction(() => Number(document.querySelector('.ide-graph').dataset.nodes) > 5);
        await page.getByRole('button', { name: 'Try', exact: true }).click();
        await page.getByRole('button', { name: 'Follow 0' }).click();
        await page.locator('output', { hasText: 'step 1 of' }).waitFor();
      }
      await page.evaluate(() => scrollTo(0, 0));
      await shot(page, `editor-${view}-${colorScheme}`);
      await page.evaluate(axe);
      const { violations } = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
      found.push(...violations.map((v) => `${colorScheme} ${view} ${v.id}: ${v.nodes[0].html.slice(0, 160)}`));
      await close();
    }
  }
  assert.deepEqual(found, []);
});

test('every line of the editor page was run by a test above', () => {
  const c = coverage(['ide.js']);
  save('coverage-ide.json', c.files);
  assert.deepEqual(c.missed, []);
});
