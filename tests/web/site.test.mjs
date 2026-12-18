// The public site: built from the generated documents, served under the path it has on GitHub
// Pages, and used in a real Chrome by mouse, keyboard and phone. SITE=DIR tests a site already
// built, which the deployment does with the files it is about to publish, and with SITE_URL as well
// the browser reads that address, which is how production is tested.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { TraceMap, originalPositionFor } from '../../web/node_modules/@jridgewell/trace-mapping/dist/trace-mapping.mjs';
import { gaps, naming, operations } from '../../web/existence.mjs';
import { build, old, read } from '../../web/site/build.mjs';
import { leaks } from '../../web/site/leaks.mjs';
import { judge as audited } from '../../web/site/audit.mjs';
import { judge, pages, wired } from '../../web/site/published.mjs';
import { serve } from '../../web/site/serve.mjs';
import { browser, load, root, save, shot } from './harness.mjs';

const own = !process.env.SITE;
const dir = process.env.SITE ? resolve(root, process.env.SITE) : mkdtempSync(join(tmpdir(), 'masscan-site-'));
const loads = [];
let data;
let chrome;
let server;
let base;

before(async () => {
  data = read();
  if (own) await build({ out: dir, data });
  server = await serve(dir);
  base = process.env.SITE_URL ?? server.url;
  chrome = await browser({ webmcp: false });
});
after(async () => {
  await chrome?.close();
  server?.stop();
  if (own) rmSync(dir, { recursive: true, force: true });
});

/** Opens a page of the site, counts what its scripts run, and collects what it complains about. */
async function visit(route, options = {}) {
  const context = await chrome.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], ...options });
  const page = await context.newPage();
  const faults = [];
  const asked = [];
  page.on('pageerror', (e) => faults.push(`pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') faults.push(`console ${m.text()}`); });
  page.on('request', (r) => asked.push(r.url()));
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  await page.goto(base + route);
  return { page, faults, asked, close: async () => { loads.push(await page.coverage.stopJSCoverage()); await context.close(); } };
}
const ready = (page, id) => page.locator(`#${id}[data-ready]`).waitFor();

test('every entity of the contract has its page, and every page its entity', () => {
  const routes = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('index.html')).map((f) => f.slice(0, -10));
  const { matrix } = data;
  for (const [kind, all] of [['operations', matrix.operations.map((o) => o.id)], ['options', matrix.options.map((o) => o.name)], ['switches', matrix.switches.map((s) => s.name)], ['examples', data.samples.map((s) => s.name)], ['docs', data.documents.map((d) => d.name)], ['tests', data.suites.map((s) => s.id)]]) {
    assert.deepEqual(routes.filter((r) => r.startsWith(`${kind}/`) && r !== `${kind}/`).sort(), all.map((id) => `${kind}/${id}/`).sort(), kind);
  }
  assert.equal(data.samples.length, 7);
});

test('a page of each kind is drawn without an error, in light and dark, and axe finds nothing', async () => {
  const axe = readFileSync(load.resolve('axe-core/axe.min.js'), 'utf8');
  const kinds = ['', 'operations/', 'operations/scan.run/', 'operations/system.adapter_check/', 'options/', 'options/rate/', 'options/regress/', 'switches/', 'switches/allow/', 'examples/', 'examples/05-stream/', 'docs/', 'docs/fork/', 'docs/verification/', 'graph/', 'order/', 'tests/', 'tests/rust/', 'coverage/', 'matrix/', 'data/', 'search/'].filter((r) => existsSync(join(dir, r, 'index.html')));
  const found = [];
  for (const colorScheme of ['light', 'dark']) {
    for (const route of kinds) {
      const { page, faults, asked, close } = await visit(route, { colorScheme, reducedMotion: 'reduce' });
      await page.waitForFunction(() => globalThis.Alpine);
      await page.waitForLoadState('networkidle');
      await page.evaluate(axe);
      const { violations } = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
      found.push(...asked.filter((url) => !url.startsWith(base) && !/^(data|blob):/.test(url)).map((url) => `${route} asks ${url}`));
      found.push(...violations.map((v) => `${colorScheme} ${route} ${v.id}: ${v.nodes[0].html.slice(0, 200)}`), ...faults.map((f) => `${colorScheme} ${route} ${f}`));
      await close();
    }
  }
  assert.deepEqual([...new Set(found)], []);
});

test('on a phone nothing is wider than the screen and the menu opens', async () => {
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  for (const route of ['', 'operations/', 'operations/scan.run/', 'options/rate/', 'docs/fork/', 'docs/verification/', 'graph/', 'order/', 'tests/', 'coverage/', 'matrix/', 'swagger/']) {
    const { page, close } = await visit(route, phone);
    await page.waitForLoadState('networkidle');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, route);
    const covered = await page.evaluate(() => [...document.querySelectorAll('[x-data=copy]')].filter((box) => {
      const [button, text] = ['button', 'code'].map((name) => box.querySelector(name).getBoundingClientRect());
      return button.height && text.height && button.bottom > text.top;
    }).length);
    assert.equal(covered, 0, `${route}: buttons that lie on the code they copy`);
    if (!route) {
      await page.getByRole('button', { name: 'Open the main menu' }).click();
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Operations' }).waitFor();
      await shot(page, 'site-phone');
    }
    await close();
  }
});

test('charts are live, follow the theme and the width, fill the screen and close on Escape', async () => {
  const { page, faults, close } = await visit('docs/verification/');
  await page.locator('#chart-latency').scrollIntoViewIfNeeded();
  await ready(page, 'chart-latency');
  const chart = page.locator('#chart-latency');
  await chart.locator('svg').first().waitFor();
  await chart.getByRole('button', { name: 'Full screen' }).click();
  await page.waitForURL(/full=chart-latency/);
  await page.keyboard.press('Escape');
  assert.ok(!page.url().includes('full='));
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await page.waitForFunction(() => document.querySelector('#chart-latency svg').innerHTML.toLowerCase().includes('338ced') || document.querySelector('#chart-latency svg').innerHTML.includes('rgb(51,140,237)'));
  await page.setViewportSize({ width: 500, height: 900 });
  await page.waitForFunction(() => document.querySelector('#chart-latency svg').getBoundingClientRect().width < 500);
  assert.deepEqual(faults, []);
  await close();
  const linked = await visit('docs/verification/?full=chart-latency');
  await linked.page.locator('#chart-latency').scrollIntoViewIfNeeded();
  await linked.page.locator('#chart-latency.fixed').waitFor();
  await linked.close();
});

test('a diagram of the documents is drawn, and its text stays', async () => {
  const { page, asked, close } = await visit('docs/fork/');
  const diagram = page.locator('figure[id^=diagram]');
  await diagram.scrollIntoViewIfNeeded();
  await diagram.locator('svg').waitFor();
  await diagram.getByText('Text version').click();
  await diagram.getByText('flowchart TB').waitFor();
  assert.deepEqual(asked.filter((url) => !url.startsWith(base) && !url.startsWith('data:')), [], 'nothing comes from another host');
  await shot(page, 'site-diagram');
  await close();
});

test('the graph is laid out, filtered, followed, zoomed and moved', async () => {
  const { page, faults, close } = await visit('graph/');
  await ready(page, 'contract');
  const box = page.locator('#contract [role=application]');
  const zoom = () => box.evaluate((el) => el.graph.zoom());
  const pan = () => box.evaluate((el) => ({ ...el.graph.pan() }));
  assert.equal(await box.getAttribute('data-group'), 'scan');
  assert.equal(await box.evaluate((el) => el.graph.nodes().length), Number(await box.getAttribute('data-nodes')));
  // A card in place, found by its own position and clicked with the mouse.
  const at = (id) => box.evaluate((el, name) => { const p = el.graph.$id(name).renderedPosition(); const r = el.getBoundingClientRect(); return { x: r.x + p.x, y: r.y + p.y }; }, id);
  await box.scrollIntoViewIfNeeded();
  const { x, y } = await at('scan.run');
  await page.mouse.click(x, y);
  await page.locator('#contract', { hasText: 'Runs one scan and answers with its records' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Open its page' }).getAttribute('href'), '../operations/scan.run/');
  await shot(page, 'site-graph');
  const still = await zoom();
  await page.mouse.wheel(0, 40);
  assert.equal(await zoom(), still, 'a plain wheel scrolls the page');
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.waitForFunction((was) => document.querySelector('#contract [role=application]').graph.zoom() > was, still);
  await page.keyboard.up('Control');
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom out' }).click();
  const before = await pan();
  const r = await box.boundingBox();
  await page.mouse.move(r.x + 20, r.y + 20);
  await page.mouse.down();
  await page.mouse.move(r.x + 80, r.y + 50, { steps: 3 });
  await page.mouse.up();
  assert.notDeepEqual(await pan(), before);
  await box.focus();
  for (const key of ['+', '-', '0', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'x']) await page.keyboard.press(key);
  await page.mouse.click(r.x + 4, r.y + 4);
  await page.getByLabel('Operations').selectOption('jobs');
  await page.waitForFunction(() => document.querySelector('#contract [role=application]').dataset.group === 'jobs');
  assert.match(page.url(), /group=jobs/);
  // Two layouts at once: the later choice stays.
  await page.evaluate(() => { const s = document.querySelector('#contract select'); for (const g of ['config', 'system']) { s.value = g; s.dispatchEvent(new Event('change', { bubbles: true })); } });
  await page.waitForFunction(() => document.querySelector('#contract [role=application]').dataset.group === 'system');
  await page.getByRole('button', { name: 'Full screen' }).click();
  await page.locator('#contract.fixed').waitFor();
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, -60);
  await page.keyboard.press('Escape');
  assert.deepEqual(faults, []);
  await close();
});

test('the graph on a phone is readable, scrolls with one finger and zooms with two', async () => {
  const { page, close } = await visit('graph/?group=jobs', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ready(page, 'contract');
  const box = page.locator('#contract [role=application]');
  assert.ok(await box.evaluate((el) => el.graph.zoom()) * 13 > 9, 'its words are smaller than 9 pixels');
  const touch = async (full) => {
    const client = await page.context().newCDPSession(page);
    const { x, y } = await box.boundingBox();
    const send = (type, ...points) => client.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([dx, dy], id) => ({ x: x + dx, y: y + dy, id })) });
    const top = Math.max(0, -y) + 120;
    await send('touchStart', [100, top]);
    await send('touchMove', [100, top - 40]);
    await send('touchEnd');
    const was = await box.evaluate((el) => el.graph.zoom());
    await send('touchStart', [100, top], [200, top]);
    await send('touchMove', [80, top], [240, top]);
    await send('touchMove', [60, top], [280, top]);
    await send('touchEnd');
    assert.ok(await box.evaluate((el) => el.graph.zoom()) > was, `two fingers zoom${full ? ' in full screen' : ''}`);
  };
  await touch(false);
  await page.getByRole('button', { name: 'Full screen' }).click();
  await page.locator('#contract.fixed').waitFor();
  await page.waitForFunction(() => document.documentElement.classList.contains('overflow-hidden'));
  await touch(true);
  await close();
});

test("the order of probes is masscan's own, for small, odd and large ranges", async () => {
  globalThis.SBOX = data.table;
  globalThis.ROUNDS = data.rounds;
  const { shuffle } = await import('../../web/site/client/order.mjs');
  for (const [bits, ports, seed] of [[1, 1, 3], [2, 2, 7], [5, 16, 1], [6, 3, 0], [8, 5, 123456789], [8, 32, 999999999]]) {
    const ips = 2 ** bits;
    const order = shuffle(ips * ports, seed);
    const said = execFileSync(join(root, 'bin/masscan'), ['-sL', `10.0.0.0/${32 - bits}`, `-p1-${ports}`, '--seed', String(seed)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n');
    const here = said.map((_, i) => { const at = order(i); return `10.0.0.${at % ips}${ports > 1 ? `:${1 + Math.floor(at / ips)}` : ''}`; });
    // A seed of 0 means a random one to masscan, so only the set of probes can agree.
    if (seed) assert.deepEqual(here, said, `/${32 - bits} with ${ports} ports and seed ${seed}`);
    assert.equal(new Set(here).size, ips * ports);
  }
});

test('the simulation plays, stops, steps, restarts and keeps its settings in the address', async () => {
  const { page, faults, close } = await visit('order/?addresses=3&ports=4&seed=1');
  await ready(page, 'probes');
  const says = page.locator('#probes p', { hasText: 'of 32' });
  await says.waitFor();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Start again' }).click();
  await page.locator('#probes', { hasText: '32 probes to send.' }).waitFor();
  await page.getByRole('button', { name: 'One probe' }).click();
  const [first] = execFileSync(join(root, 'bin/masscan'), ['-sL', '10.0.0.0/29', '-p1-4', '--seed', '1'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n');
  await page.locator('#probes', { hasText: `Probe 1 of 32: ${first.replace(':', ', port ')}` }).waitFor();
  await page.getByLabel('In plain order instead').check();
  await page.getByRole('button', { name: 'One probe' }).click();
  await page.locator('#probes', { hasText: 'Probe 1 of 32: 10.0.0.0, port 1' }).waitFor();
  await page.getByLabel('Seed').fill('42');
  await page.waitForURL(/seed=42/);
  await page.getByLabel(/^Probes per second/).fill('400');
  await page.getByRole('button', { name: 'Play' }).click();
  await page.locator('#probes', { hasText: 'Probe 32 of 32' }).waitFor();
  await page.getByRole('button', { name: 'Play' }).waitFor();
  await page.getByRole('button', { name: 'Full screen' }).click();
  await page.setViewportSize({ width: 800, height: 700 });
  await page.waitForFunction(() => document.querySelector('#probes canvas.p5Canvas, #probes canvas[id^=default]').clientWidth < 800);
  await page.keyboard.press('Escape');
  await shot(page, 'site-order');
  assert.deepEqual(faults, []);
  await close();
});

test('search finds what was meant, tables are filtered, code is copied', async () => {
  const { page, close } = await visit('search/');
  await page.getByText('pages to search').waitFor();
  await page.getByRole('searchbox').fill('cancel job');
  await page.getByRole('link', { name: 'Cancel', exact: false }).first().waitFor();
  assert.match(page.url(), /q=cancel/);
  await page.goto(`${base}options/?filter=`);
  const rows = page.locator('tbody tr:visible');
  await page.getByRole('searchbox').fill('banner');
  await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].filter((r) => r.offsetParent).length < 60);
  assert.ok(await rows.count() > 3);
  await page.goto(base);
  await page.getByRole('button', { name: 'Copy' }).first().click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^git clone/);
  await page.getByRole('button', { name: 'Copy' }).first().waitFor();
  await close();
});

test('Swagger UI and GraphiQL show the published contract and send nothing', async () => {
  const { page, asked, close } = await visit('swagger/#/default/scan.run');
  await page.locator('#tool[data-ready] .opblock').first().waitFor();
  assert.equal(await page.locator('.opblock').count(), data.matrix.operations.length);
  assert.equal(await page.getByRole('button', { name: 'Try it out' }).count(), 0);
  await page.getByRole('button', { name: 'Dark mode' }).click();
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('dark-mode') === document.documentElement.classList.contains('dark')));
  await shot(page, 'site-swagger');
  await page.goto(`${base}graphiql/`);
  await page.locator('#tool[data-ready]').waitFor();
  await page.getByRole('button', { name: /^Execute query/ }).click();
  await page.locator('.result-window').getByText('This page has no server').waitFor();
  await page.getByRole('button', { name: 'Show Documentation Explorer' }).click();
  await page.getByRole('link', { name: 'Subscription', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await shot(page, 'site-graphiql');
  assert.deepEqual(asked.filter((url) => !url.startsWith(base) && !url.startsWith('data:') && !url.startsWith('blob:')), []);
  await close();
});

test('a gap, a failed test, old figures and a private word each stop the build', async () => {
  const facts = { ...data, graphql: data.schema, reference: readFileSync(join(root, 'docs/generated/operations.md'), 'utf8'), pages: new Set(data.matrix.operations.map((o) => `operations/${o.id}/`)) };
  assert.deepEqual(gaps(operations(facts)), []);
  const without = (change) => gaps(operations({ ...facts, ...change }));
  const [op] = data.matrix.operations;
  assert.deepEqual(without({ mcp: { tools: data.mcp.tools.slice(1) } }), [`${op.id} has no MCP tool`]);
  assert.deepEqual(without({ graphql: data.schema.replaceAll(`\t${op.graphql.split(' ')[1]}(`, '\tgone(') }), [`${op.id} has no GraphQL field`]);
  assert.deepEqual(without({ bench: { ...data.bench, operations: { ...data.bench.operations, [op.id]: {} } } }), [`${op.id} has no Benchmark on every surface`]);
  assert.deepEqual(without({ verified: { ...data.verified, 'by-operation': { ...data.verified['by-operation'], [op.id]: { surfaces: ['http'] } } } }), [`${op.id} has no Called by a test on every surface`]);
  assert.deepEqual(without({ named: { ...data.named, [op.id]: [] } }), [`${op.id} has no Tests of its own`]);
  assert.deepEqual(naming({ 'a.test.mjs': "test('one', () => {\n  call('scan.run');\n});\ntest('two', () => {});\n" }, data.matrix)['scan.run'], [{ file: 'a.test.mjs', line: 1, name: 'one' }]);
  const refuses = (change, says) => assert.rejects(build({ out: join(dir, '../never-written'), data: { ...data, ...change } }), says);
  await refuses({ bench: { ...data.bench, measured: '2020-01-01' } }, /the benchmarks are from 2020-01-01/);
  await refuses({ verified: { ...data.verified, contract: 'x' } }, /belong to another contract/);
  await refuses({ suites: [{ id: 'rust', tests: [{ name: 'broken', state: 'failed' }] }] }, /rust: broken/);
  await refuses({ suites: [{ id: 'rust' }] }, /has no results/);
  assert.deepEqual(old({ bench: { measured: '2020-01-01' }, verified: { date: new Date().toISOString() } }, { 'benchmarks-older-than-days': 1, 'tests-older-than-days': 1 }).length, 1);
  for (const word of ['172.16.9.9', '02:42:ac:11:00:02', '/Users/somebody', 'box.ts.net', 'printer.local']) {
    const [said] = leaks('a.html', `see ${word} here`);
    assert.ok(said && !said.includes(word), `${word} is found and not repeated`);
  }
  assert.deepEqual(leaks('a.html', '10.0.0.0/30 127.0.0.1 172.30.77.10 version 1.2.3 300.1.1.1'), []);
  // masscan's help may be shown as it is; the same address anywhere else may be somebody's.
  const help = '  Ex: 10.0.0.0/8, 192.168.0.1, 10.0.0.1-10.0.0.254';
  assert.deepEqual([leaks('a.html', `<pre>${help}\n</pre>`).length, leaks('a.html', `${help} and 192.168.0.1`).length], [0, 1]);
  assert.throws(() => save('never-kept.json', { seen: '192.168.0.1' }), /never-kept.json holds something private, 11 characters long/);
});

test('this fork publishes its site, and each part it would need to stop is noticed', async () => {
  assert.deepEqual(wired(), []);
  const read = (path) => readFileSync(path, 'utf8');
  for (const [file, from, to, lacks] of [
    ['.github/workflows/surfaces.yml', 'push:\n    branches: [master]', 'push:\n    branches: [other]', /push to master/],
    ['.github/workflows/surfaces.yml', 'needs: [rust, surfaces, network, bench]', 'needs: [rust, surfaces, bench]', /waits for the real scan/],
    ['.github/workflows/surfaces.yml', 'sh web/site/deploy.sh web/public', 'true', /on the branch gh-pages/],
    ['.github/workflows/surfaces.yml', 'node web/site/audit.mjs web/public', 'true', /the audited one/],
    ['.github/workflows/surfaces.yml', 'node web/site/audit.mjs "$SITE_URL"', 'true', /tests and audits production/],
    ['.github/workflows/surfaces.yml', 'needs: deploy\n', 'needs: deploy\n    continue-on-error: true\n', /fail unnoticed/],
    ['.github/workflows/production.yml', 'schedule:', 'release:', /every day/],
    ['.ai/repo/ci/gates.yaml', 'at-finish: true', 'at-finish: false', /at finish/],
    ['.ai/repo/policy.yaml', '    - publication_current', '    - scope_respected', /publication_current/],
    ['README.md', 'https://korczis.github.io/masscan/', 'https://example.com/', /README/],
  ]) {
    assert.ok(read(file).includes(from), `${file} has no ${from}`);
    const found = wired((path) => (path === file ? read(path).replaceAll(from, to) : read(path)));
    assert.equal(found.length, 1, `${from}: ${found.join('; ')}`);
    assert.match(found[0], lacks);
  }
  const play = ({ ok = true, on = true, location = 'https://x/', fails = false, branch = 'a' } = {}) => pages({
    ask: async (url) => {
      if (fails) throw new Error('no network');
      if (url.startsWith('https://api.github.com')) return { ok, status: 403, json: async () => ({ has_pages: on }) };
      return { headers: new Headers(location ? { location } : {}), text: async () => (url.includes('raw.githubusercontent.com') ? branch : 'a') };
    },
  });
  for (const [change, code] of [[{}, 0], [{ on: false }, 10], [{ location: '' }, 10], [{ branch: 'b' }, 10], [{ ok: false }, 12], [{ fails: true }, 12]]) assert.equal((await play(change))[0], code);
});

test('a map of a script names files of web/ and no folder of the machine that built it', () => {
  const maps = readdirSync(join(dir, 'assets'), { recursive: true }).filter((f) => f.endsWith('.map'));
  assert.ok(maps.length > 1);
  for (const file of maps) {
    const { sources } = JSON.parse(readFileSync(join(dir, 'assets', file), 'utf8'));
    assert.deepEqual(sources.filter((s) => /^(\.\.|\/)/.test(s)), [], file);
    for (const source of sources.filter((s) => s.startsWith('site/'))) assert.ok(existsSync(join(root, 'web', source)), `${file}: ${source}`);
  }
});

test('a publication is a commit on top of the last one, and only a built site is one', () => {
  const temporary = mkdtempSync(join(tmpdir(), 'masscan-deploy-'));
  const git = (where, ...args) => execFileSync('git', ['-C', where, '-c', 'user.name=x', '-c', 'user.email=x@example.com', '-c', 'init.defaultBranch=gh-pages', ...args], { encoding: 'utf8' }).trim();
  try {
    const [origin, clone, site] = ['origin', 'clone', 'site'].map((name) => join(temporary, name));
    for (const path of [origin, join(clone, 'web/site'), site]) mkdirSync(path, { recursive: true });
    git(origin, 'init', '--quiet');
    writeFileSync(join(origin, 'old.html'), 'from 2013');
    git(origin, 'add', 'old.html');
    git(origin, 'commit', '--quiet', '-m', 'old');
    git(origin, 'checkout', '--quiet', '--detach');
    git(clone, 'init', '--quiet');
    git(clone, 'remote', 'add', 'origin', origin);
    writeFileSync(join(clone, '.gitignore'), '*.txt\n');
    cpSync(join(root, 'web/site/deploy.sh'), join(clone, 'web/site/deploy.sh'));
    const who = Object.fromEntries(['AUTHOR', 'COMMITTER'].flatMap((role) => [[`GIT_${role}_NAME`, 'x'], [`GIT_${role}_EMAIL`, 'x@example.com']]));
    const deploy = () => spawnSync('sh', [join(clone, 'web/site/deploy.sh'), site], { encoding: 'utf8', env: { ...process.env, ...who } });
    writeFileSync(join(site, 'revision.txt'), 'one\n');
    assert.match(deploy().stderr, /is no built site/);
    for (const name of ['index.html', '404.html', '.nojekyll']) writeFileSync(join(site, name), name);
    assert.match(deploy().stdout, /deploy: one is \w{40} on gh-pages/);
    assert.equal(git(origin, 'ls-tree', '-r', '--name-only', 'gh-pages'), '.nojekyll\n404.html\nindex.html\nrevision.txt');
    assert.equal(git(origin, 'log', '--format=%s', 'gh-pages'), 'site: one\nold');
    assert.match(deploy().stdout, /holds this site already/);
    assert.equal(git(origin, 'rev-list', '--count', 'gh-pages'), '2');
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});

test('the audit refuses a finding nobody allowed, an allowance nobody needs, and a cut report', () => {
  const allowed = [{ check: 'a11y.axe-light', page: '/swagger/', rule: 'nested-interactive', reason: 'its own markup' }];
  const line = '/swagger/: nested-interactive (serious, 29 node(s)) .x';
  const report = (checks, budgetCut = []) => ({ checks, summary: { budgetCut } });
  const known = { id: 'a11y.axe-light', status: 'FAIL', evidence: [line], evidenceTotal: 1 };
  assert.deepEqual(audited(report([known, { id: 'seo.title', status: 'PASS' }]), allowed), []);
  assert.deepEqual(audited(report([known]), []), [`a11y.axe-light ${line}`]);
  assert.match(audited(report([]), allowed).join(), /passes now, so take it off the list/);
  assert.deepEqual(audited(report([{ id: 'runtime.console', status: 'ERROR', summary: 'no answer' }]), []), ['runtime.console no answer']);
  assert.deepEqual(audited(report([], ['axe: stopped']), []), ['not finished: axe: stopped']);
  assert.deepEqual(audited(report([{ ...known, evidenceTotal: 9 }]), allowed), ['a11y.axe-light has more findings than it lists']);
});

test('a commit is published only on master, served, and tested on production', async () => {
  const [head, later] = ['a'.repeat(40), 'b'.repeat(40)];
  const no = (status) => { throw Object.assign(new Error('git'), { status }); };
  const play = ({ trunk = true, within = true, fetched = true, revision = later, ok = true, runs = [{ conclusion: 'success', html_url: 'the run' }], api = true } = {}) => judge('HEAD', {
    git: (what, ...args) => {
      if (what === 'rev-parse') return head;
      if (what === 'fetch') return fetched || no(128);
      return (args.at(-1) === 'origin/master' ? trunk : within) || no(1);
    },
    ask: async (url) => (url.startsWith('https://api.github.com') ? { ok: api, status: 403, json: async () => ({ workflow_runs: runs }) } : { ok, status: 404, text: async () => `${revision}\n` }),
  });
  for (const [change, code, says] of [
    [{}, 0, /passed its tests there: the run/], [{ trunk: false }, 10, /not on master/], [{ ok: false }, 10, /answers 404/], [{ within: false }, 10, /does not hold/],
    [{ runs: [{ conclusion: 'failure' }] }, 10, /is failure/], [{ runs: [{ status: 'in_progress' }] }, 10, /is in_progress/], [{ runs: [] }, 10, /is missing/], [{ api: false }, 12, /GitHub answers 403/], [{ fetched: false }, 12, /git/],
  ]) {
    const [got, text] = await play(change);
    assert.equal(got, code, text);
    assert.match(text, says);
  }
});

/** Lines of the site's own scripts that no visit ran, through the source maps of the bundle. */
test('every line of the site’s scripts was run by a visit above', () => {
  const names = readdirSync(join(root, 'web/site/client')).filter((f) => f.endsWith('.mjs'));
  const ran = new Map(names.map((name) => [name, new Map()]));
  for (const { url, source, functions } of loads.flat()) {
    const file = join(dir, new URL(url).pathname.replace(/^\/masscan\//, ''));
    if (!source || !existsSync(`${file}.map`)) continue;
    const map = JSON.parse(readFileSync(`${file}.map`, 'utf8'));
    if (!map.sources.some((s) => s.includes('site/client/'))) continue;
    const trace = new TraceMap(map);
    const bytes = new Uint8Array(source.length);
    for (const r of functions.flatMap((f) => f.ranges).sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset))) bytes.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
    let offset = 0;
    source.split('\n').forEach((text, line) => {
      for (let column = 0; column < text.length; column += 1) {
        if (!/[\w$]/.test(text[column])) continue;
        const from = originalPositionFor(trace, { line: line + 1, column });
        const name = names.find((n) => from.source?.endsWith(`site/client/${n}`));
        if (name) { const lines = ran.get(name); lines.set(from.line, Math.max(lines.get(from.line) ?? 0, bytes[offset + column])); }
      }
      offset += text.length + 1;
    });
  }
  const missed = [];
  const files = names.map((name) => {
    const text = readFileSync(join(root, 'web/site/client', name), 'utf8').split('\n');
    const lines = [...ran.get(name)];
    missed.push(...lines.filter(([, count]) => !count).map(([line]) => `${name}:${line}: ${text[line - 1].trim()}`));
    return { file: `web/site/client/${name}`, lines: lines.length, covered: lines.filter(([, count]) => count).length };
  });
  save('coverage-site.json', files);
  assert.deepEqual(missed, []);
  assert.ok(files.every((f) => f.lines), 'a script nothing loaded');
});
