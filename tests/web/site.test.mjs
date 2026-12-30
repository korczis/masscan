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
import { answers, everywhere, gaps, naming, operations, options } from '../../web/existence.mjs';
import { build, old, read, short } from '../../web/site/build.mjs';
import { languages } from '../../web/site/languages.mjs';
import { leaks } from '../../web/site/leaks.mjs';
import { judge as audited } from '../../web/site/audit.mjs';
import { model } from '../../web/site/client/job.mjs';
import { address, judge as planned, span, time } from '../../web/site/client/judge.mjs';
import { clients, usual } from '../../web/site/clients.mjs';
import { flow } from '../../web/site/flow.mjs';
import { document as described } from '../../web/site/parts.mjs';
import { bars, limits, mastheads, sections, unstated } from '../../web/site/mastheads.mjs';
import { astray, leading, meanings } from '../../web/site/topics.mjs';
import { serialize } from '../../web/site/tree.mjs';
import { feature } from '../../web/site/ui.mjs';
import { filled, named } from '../../web/src/webmcp.js';
import { connections, islands } from '../../web/site/connections.mjs';
import { routes } from '../../web/site/pages.mjs';
import { judge, pages, wired } from '../../web/site/published.mjs';
import { serve } from '../../web/site/serve.mjs';
import { unknown } from '../../web/site/showcase.mjs';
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
  // A page that does not exist passes every look at it, so it is not looked at.
  const open = async (to) => { const answer = await page.goto(base + to); assert.ok(!answer || answer.ok(), `${to} answers ${answer?.status()}`); };
  await open(route);
  // The browser forgets what a page ran when the page is left, so it is asked before.
  const keep = async () => { loads.push(await page.coverage.stopJSCoverage()); await page.coverage.startJSCoverage({ resetOnNavigation: false }); };
  return { page, faults, asked, keep, go: async (to) => { await keep(); await open(to); }, close: async () => { loads.push(await page.coverage.stopJSCoverage()); await context.close(); } };
}
const ready = (page, id) => page.locator(`#${id}[data-ready]`).waitFor();

test('every entity of the contract has its page, and every page its entity', () => {
  const routes = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('index.html')).map((f) => f.slice(0, -10));
  const { matrix } = data;
  for (const [kind, all] of [['operations', matrix.operations.map((o) => o.id)], ['options', matrix.options.map((o) => o.name)], ['switches', matrix.switches.map((s) => s.name)], ['examples', data.samples.map((s) => s.name)], ['docs', data.documents.map((d) => d.name)], ['tests', data.suites.map((s) => s.id)], ['features', data.features.map((f) => f.id)]]) {
    // A part of a document stands one step below it.
    assert.deepEqual(routes.filter((r) => r.startsWith(`${kind}/`) && r.split('/').length === 3).sort(), all.map((id) => `${kind}/${id}/`).sort(), kind);
  }
  assert.equal(data.samples.length, 7);
});

test('a page of each kind is drawn without an error, in light and dark, and axe finds nothing', async () => {
  const axe = readFileSync(load.resolve('axe-core/axe.min.js'), 'utf8');
  const at = new Map(routes({ ...data, existence: [] }).map((p) => [p.route, p]));
  const kinds = ['', 'features/', ...data.features.map((f) => `features/${f.id}/`), 'tutorial/', 'claude/', 'compose/', 'plan/', 'job/', 'operations/', 'operations/scan.run/', 'operations/system.adapter_check/', 'options/', 'options/rate/', 'options/selftest/', 'switches/', 'switches/allow/', 'examples/', 'examples/05-stream/', 'docs/', 'docs/fork/', 'docs/verification/', 'docs/paper/', 'graph/', 'order/', 'tests/', 'tests/rust/', 'coverage/', 'matrix/', 'data/', 'search/'].filter((r) => existsSync(join(dir, r, 'index.html')));
  // One page of each kind at least: a kind that is added is looked at without anybody naming it here.
  for (const kind of Object.keys(mastheads)) if (!kinds.some((route) => at.get(route).kind === kind)) kinds.push([...at.values()].find((p) => p.kind === kind).route);
  // And one of each kind in every other language, whose words are longer or shorter.
  for (const { id, pending } of languages()) kinds.push(...Object.keys(mastheads).filter((kind) => !pending.includes(kind)).map((kind) => `${id}/${[...at.values()].find((p) => p.kind === kind).route}`));
  // What the audit allows, with its reason, is no news here: the markup of Swagger UI and GraphiQL.
  const allowed = JSON.parse(readFileSync(join(root, 'web/site/allowed.json'), 'utf8'));
  const known = (scheme, route, rule) => allowed.some((a) => a.check === `a11y.axe-${scheme}` && a.page === `/${route.replace(/^cs\//, '')}` && a.rule === rule);
  const found = [];
  // Four at a time: no page knows of another, and a language more would double the wait.
  const looks = ['light', 'dark'].flatMap((colorScheme) => kinds.map((route) => ({ colorScheme, route })));
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = looks.shift(); next; next = looks.shift()) {
      const { colorScheme, route } = next;
      const { page, faults, asked, close } = await visit(route, { colorScheme, reducedMotion: 'reduce' });
      await page.waitForFunction(() => globalThis.Alpine);
      await page.waitForLoadState('networkidle');
      await page.evaluate(axe);
      const { violations } = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
      found.push(...asked.filter((url) => !url.startsWith(base) && !/^(data|blob):/.test(url)).map((url) => `${route} asks ${url}`));
      found.push(...violations.filter((v) => !known(colorScheme, route, v.id)).map((v) => `${colorScheme} ${route} ${v.id}: ${v.nodes[0].html.slice(0, 200)}`), ...faults.map((f) => `${colorScheme} ${route} ${f}`));
      await close();
    }
  }));
  assert.deepEqual([...new Set(found)], []);
});

test('every page shows its subject at its top, from its own data', async () => {
  const d = { ...data, existence: operations({ ...data, graphql: data.schema, reference: '', pages: new Set() }) };
  const all = routes(d);
  assert.deepEqual(all.faults(), []);
  for (const p of all.filter(({ route }) => route)) {
    const html = readFileSync(join(dir, p.route, 'index.html'), 'utf8');
    assert.match(html, new RegExp(`<header data-kind="${p.kind}"`), p.route);
    const why = typeof mastheads[p.kind].figure(p.subject, d, '') !== 'string';
    assert.equal(html.includes('<figure data-shape'), !why, `${p.route}: a figure, or a reason for none`);
  }
  const page = { route: 'x/', kind: 'option', subject: data.matrix.options[0] };
  const said = (change, kinds) => unstated([{ ...page, ...change }], data, kinds).filter((fault) => !fault.startsWith('no page is of the kind'));
  assert.deepEqual(said({}), []);
  assert.deepEqual(said({ kind: undefined }), ['the page x/ is of no kind: undefined']);
  const { option } = mastheads;
  assert.deepEqual(said({}, { option: { ...option, icon: 'none' } }), ['the page x/ has no icon none']);
  assert.deepEqual(said({}, { option: { ...option, figure: () => bars('Empty', []) } }), ['the page x/ shows nothing of its subject and gives no reason']);
  assert.deepEqual(said({}, { option: { ...option, figure: () => ({}) } }), ['the page x/ shows nothing of its subject and gives no reason']);
  assert.deepEqual(unstated([page], data, { option, other: option }), ['no page is of the kind other']);
  assert.deepEqual(limits({ type: 'array', maxItems: 4096, uniqueItems: true, items: { type: 'string', maxLength: 9 } }), ['up to 4,096 entries', 'up to 9 characters', 'each entry once']);
  assert.deepEqual(limits(), []);
  assert.deepEqual(sections('Before.\n\n## The `first`\n\nTwo words.\n\n```sh\n## no heading\n```\n').map(({ id, title }) => [id, title]), [['the-first', 'The first']]);
});

test('an option page says what masscan understood, and never more than it said', async () => {
  const { page, go, close } = await visit('options/top-ports/');
  const figure = page.locator('header figure');
  for (const line of data.verified.echo['top-ports']) await figure.getByText(line, { exact: true }).waitFor();
  const silent = Object.entries(data.verified.echo).find(([, heard]) => !heard.length)[0];
  await go(`options/${silent}/`);
  await figure.getByText('reads the same as without it').waitFor();
  await go('options/selftest/');
  await figure.getByRole('link', { name: /^Open / }).click();
  await page.waitForURL(/operations\//);
  await go('options/');
  await page.locator('header figure').getByRole('link').first().click();
  await page.waitForURL(/\?f2=/);
  await page.locator('[data-ready] [role=status]', { hasText: `from ${data.matrix.options.length} in all` }).waitFor();
  await close();
});

test('a heading leads to the page of what it names, and one that leads nowhere stops the build', () => {
  const lookup = { known: new Map([['scope', 'learn/scope/'], ['here', 'a/']]), sections: new Map([['operate#state', 'docs/operate/state/']]) };
  const read = (html, route = 'a/') => { const lost = []; return { html: serialize(leading(`<main>${html}</main>`, { route, root: '../' }, lookup, lost)), lost }; };
  assert.match(read('<h2>Scope</h2>').html, /<h2><a href="..\/learn\/scope\/"[^>]*>Scope<\/a><\/h2>/);
  assert.match(read('<h2 id="state">State</h2>', 'docs/operate/').html, /href="..\/docs\/operate\/state\/"/, 'a part of a document has a page');
  assert.match(read('<h3 id="x">No page</h3>').html, /href="#x"/, 'a heading below another leads to itself');
  assert.match(read('<h2 id="here">Here</h2>').html, /href="#here"/, 'a page does not lead to itself');
  assert.deepEqual(read('<h2>Here</h2>').lost, []);
  assert.deepEqual(read('<h2><a href="b/">Unknown</a></h2><a href="c/"><h2>Unknown</h2></a>').lost, [], 'what is a link already stays one');
  assert.deepEqual(read('<h2 id="y">Unknown</h2>').lost, ['a/: the heading "Unknown" leads to no page']);
  const opens = (inner) => `<h2 id="q"><button>More</button></h2><div aria-labelledby="q">${inner}</div>`;
  assert.deepEqual([read(opens('<a href="b/">b</a>')).lost, read(opens('words')).lost], [[], ['a/: what "More" opens leads nowhere']]);
});

test('a topic that names what does not exist stops the build, and no heading means two pages', () => {
  const paths = new Set(routes({ ...data, existence: [] }).map((p) => p.route));
  assert.deepEqual(astray(data, paths), []);
  const topics = structuredClone(data.topics);
  Object.assign(topics.why.topics[0], { see: ['none/'], figure: 'none', proofs: ['rust: none'] });
  delete topics.why.topics[1].proofs;
  topics.pages['gone/'] = ['Gone'];
  const { id } = topics.why.topics[0];
  assert.deepEqual(astray({ ...data, topics }, paths), [`the topic why/${id} leads to none/, which is no page`, `the topic why/${id} has no figure none`,
    `the topic why/${id} names a test that did not pass or does not exist: rust: none`, `the reason ${topics.why.topics[1].id} names no test`, 'topics.yaml gives names to gone/, which is no page']);
  topics.learn.names = topics.why.names;
  assert.throws(() => meanings({ topics }, []), /two pages are meant by the heading/);
});

test('a page names the pages that speak of it, and none stands alone', async () => {
  const link = (to) => (root) => `<a href="${root}${to}">x</a>`;
  const some = [
    { route: 'options/a/', kind: 'option', title: 'A', html: () => '' }, { route: 'options/b/', kind: 'option', title: 'B', html: () => '' },
    { route: 'docs/c/', kind: 'document', title: 'C', html: link('options/a/') }, { route: 'docs/', kind: 'documents', title: 'D', html: link('options/b/') },
    { route: 'docs/e/', kind: 'document', title: 'E', html: (root) => `<nav>${link('options/b/')(root)}</nav>` },
  ];
  assert.deepEqual(islands(connections(some)).map((fault) => fault.split(' ')[2]), ['options/b/', 'docs/e/']);
  const { page, close } = await visit('switches/allow/');
  const mentioned = page.locator('section', { has: page.locator('#mentions') });
  assert.ok(await mentioned.getByRole('link').count() > 2);
  await mentioned.locator('li').getByRole('link').first().click();
  await page.waitForLoadState();
  assert.ok(await page.locator('main a[href*="switches/allow/"]').count() > 0, 'the page it names does speak of it');
  await close();
});

test('on a phone nothing is wider than the screen and the menu opens', async () => {
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  for (const route of ['', 'features/', 'features/scope/', 'features/jobs/', 'tutorial/', 'claude/', 'compose/', 'plan/', 'job/', 'options/', 'operations/', 'operations/scan.run/', 'options/rate/', 'docs/fork/', 'docs/paper/', 'docs/verification/', 'graph/', 'order/', 'tests/', 'coverage/', 'matrix/', 'swagger/']) {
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

test('the command every page shows fetches the script of this build', async () => {
  const { page, close } = await visit('');
  const [shown] = (await page.locator('main').innerText()).match(/https:\S+install\.sh/);
  const answer = await fetch(shown.replace(data.config.site, base));
  assert.equal(answer.status, 200);
  // The published script installs the commit this site was built from.
  assert.equal((await answer.text()).replace(/(MASSCAN_REF:-)[0-9a-f]{40}/, '$1master'), readFileSync(join(root, 'scripts/install.sh'), 'utf8'));
  await close();
});

test('nothing scrolls sideways and no button lies over a text, on a phone, a tablet and a desk', async () => {
  const { page, go, close } = await visit('');
  const all = [];
  for (const route of ['', 'claude/', 'compose/', 'options/', 'operations/scan.run/', 'features/service/', 'docs/agents/', 'docs/verification/', 'examples/05-stream/', 'tests/']) {
    for (const width of [360, 390, 768, 1024, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await go(route);
      all.push(...(await page.evaluate(() => {
        const shown = (e) => e.checkVisibility() && !e.closest('.sr-only, svg');
        const wide = [...document.querySelectorAll('main *')].filter((e) => shown(e) && /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1);
        const text = document.createRange();
        const covered = [...document.querySelectorAll('main pre')].filter((pre) => shown(pre) && [...pre.parentElement.querySelectorAll('button')].some((button) => {
          text.selectNodeContents(pre);
          const b = button.getBoundingClientRect();
          return [...text.getClientRects()].some((t) => t.right > b.left && t.left < b.right && t.bottom > b.top && t.top < b.bottom);
        }));
        return [...wide, ...covered].map((e) => `${e.tagName} ${e.scrollWidth} in ${e.clientWidth}: ${e.textContent.trim().slice(0, 50)}`);
      })).map((found) => `${route || 'landing'} at ${width}: ${found}`));
    }
  }
  assert.deepEqual(all, []);
  // The names come from the data, so a word longer than any of today breaks too.
  await page.setViewportSize({ width: 360, height: 900 });
  await go('operations/scan.run/');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('main [role=region] > table')].filter((t) => t.checkVisibility()).flatMap((t) => {
    for (const cell of t.querySelector('tbody > tr').children) cell.append('/a_name_without_a_break'.repeat(4));
    return t.scrollWidth > t.parentElement.clientWidth + 1 ? [t.caption?.textContent ?? 'a table'] : [];
  })), [], 'a long word breaks in every cell');
  await close();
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

test('every figure of the README is a picture a browser shows', async () => {
  const { page, close } = await visit('');
  // As an <img>, which is how GitHub shows it: the file is read as XML, and one wrong quote leaves nothing.
  const width = (src) => page.evaluate(async (address) => {
    const image = new Image();
    image.src = address;
    return image.decode().then(() => image.naturalWidth, () => 0);
  }, src);
  const files = readdirSync(join(root, 'docs/figures'));
  // What is drawn has the width of a README, and what is photographed that of the window.
  for (const file of files) assert.equal(await width(`${base}figures/${file}`), file.endsWith('.png') ? 1280 : 880, file);
  const named = [...readFileSync(join(root, 'README.md'), 'utf8').matchAll(/docs\/figures\/([\w-]+\.(?:svg|png))/g)].map(([, file]) => file);
  assert.ok(named.length > 0);
  for (const file of named) assert.ok(files.includes(file), `the README shows ${file}, which does not exist`);
  // A chart of ECharts, which writes its font into attributes.
  const drawn = readFileSync(join(root, 'docs/figures/latency-dark.svg'), 'utf8');
  assert.equal(await width(`data:image/svg+xml,${encodeURIComponent(drawn.replace("'Segoe UI'", '"Segoe UI"'))}`), 0);
  await close();
});

test('a flow chart of a document is drawn, followed, and has its text', async () => {
  const { page, faults, asked, close } = await visit('docs/fork/');
  const chart = page.locator('figure').filter({ has: page.locator('script[type="application/json"]') }).last();
  await chart.scrollIntoViewIfNeeded();
  await ready(page, await chart.getAttribute('id'));
  const box = chart.locator('[role=application]');
  const shown = JSON.parse(await chart.locator('script[type="application/json"]').textContent());
  assert.deepEqual((await box.getAttribute('data-shown')).split(' ').sort(), shown.nodes.map((n) => n.id).sort(), 'every card is drawn');
  const covered = () => box.evaluate((el) => el.graph.nodes('.said').toArray().flatMap((l) => el.graph.nodes().toArray().filter((n) => !n.hasClass('said')).filter((n) => { const [a, b] = [l, n].map((x) => x.boundingBox({ includeLabels: false, includeOverlays: false })); return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1; }).map((n) => `${l.data('label')} on ${n.id()}`)));
  assert.deepEqual(await covered(), [], 'no card lies on what an edge says');
  // Cytoscape learns where it is from the scroll event, which comes with the next frame.
  await box.evaluate((el) => new Promise((done) => { el.scrollIntoView({ block: 'center' }); requestAnimationFrame(() => requestAnimationFrame(done)); }));
  const now = await box.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const [card] = el.graph.nodes().toArray().filter((n) => !n.hasClass('said')).map((n) => ({ id: n.id(), x: r.x + n.renderedPosition().x, y: r.y + n.renderedPosition().y })).filter((c) => c.y > 80 && c.y < innerHeight - 10);
    return card;
  });
  await page.mouse.click(now.x, now.y);
  assert.equal(await box.getAttribute('data-chosen'), now.id);
  await box.evaluate((el) => delete el.dataset.shown);
  await page.setViewportSize({ width: 820, height: 900 });
  await chart.locator('[data-shown]').waitFor();
  assert.equal(await box.getAttribute('data-chosen'), now.id, 'another width draws it again and keeps the choice');
  await chart.getByText('Text version').click();
  await chart.getByRole('cell', { name: 'does not fit' }).waitFor();
  assert.deepEqual(asked.filter((url) => !url.startsWith(base) && !url.startsWith('data:')), [], 'nothing comes from another host');
  assert.deepEqual(faults, []);
  await shot(page, 'site-flow');
  await close();
});

test('a flow chart reads the same as its text, and one it cannot read is refused', () => {
  const read = flow('flowchart LR\n  a["scan.plan<br>counts"] & b -->|"if so"| c{"inside?"}\n  c -.->|no| x["refused"]', (word) => (word === 'scan.plan' ? 'operations/scan.plan/' : undefined));
  assert.deepEqual(read.nodes.map((n) => [n.id, n.label, n.kind, n.href]), [['a', 'scan.plan\ncounts', 'engine', 'operations/scan.plan/'], ['c', 'inside?', 'engine', undefined], ['b', 'b', 'engine', undefined], ['x', 'refused', 'refused', undefined]]);
  assert.deepEqual(read.edges, [{ from: 'a', to: 'c', label: 'if so' }, { from: 'b', to: 'c', label: 'if so' }, { from: 'c', to: 'x', label: 'no', kind: 'no' }]);
  assert.deepEqual(flow('stateDiagram-v2\n[*] --> queued\nqueued --> [*]: ends').nodes.map((n) => n.label), ['new', 'queued', 'another job']);
  for (const [text, says] of [['pie', /no flow chart/], ['flowchart TB\na ==> b', /cannot read a ==> b/], ['flowchart TB\na(round) --> b', /cannot read a\(round\)/]]) assert.throws(() => flow(text), says);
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
  await page.getByRole('combobox', { name: /^Operations/ }).selectOption('jobs');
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

test('the landing page: the command, the surfaces, the carousel, the menu and the search', async () => {
  const { page, faults, close } = await visit('');
  await page.getByRole('button', { name: 'Copy' }).first().click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `curl -fsSL ${data.config.site}install.sh | sh -s -- --claude --allow 10.20.0.0/24`);
  await page.getByRole('button', { name: 'Copy' }).first().waitFor();
  assert.ok(await page.getByRole('tabpanel').textContent().then((text) => text.includes('masscand scan plan')), 'what needs no server comes first');
  await page.getByRole('combobox', { name: 'Surfaces' }).selectOption('MCP');
  await page.getByRole('tabpanel', { name: 'MCP' }).filter({ hasText: 'masscan_scan_plan' }).waitFor();
  const carousel = page.getByRole('region', { name: 'The features, one by one' });
  // The controls stand together in the middle, and turning a slide moves none of them.
  const places = () => carousel.evaluate((el) => {
    const { top, left, width } = el.getBoundingClientRect();
    return ['prev', 'next'].map((way) => { const box = el.querySelector(`[data-carousel-${way}]`).getBoundingClientRect(); return { x: box.x + box.width / 2 - left - width / 2, y: box.y - top }; });
  });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    // The tallest slide gives all of them their height, so none may leave the others half empty.
    const tall = await carousel.locator('[data-carousel-item]').evaluateAll((all) => all.map((slide) => Math.max(...[...slide.firstElementChild.children].map((part) => part.scrollHeight))));
    assert.ok(Math.max(...tall) < 1.6 * Math.min(...tall), `a slide is much taller than another at ${width}: ${tall}`);
    const before = await places();
    assert.ok(Math.abs(before[0].x + before[1].x) < 2, `the controls are not in the middle at ${width}`);
    const middle = carousel.locator('[data-carousel-slide-to]:visible');
    assert.equal(await middle.count(), width < 768 ? 1 : data.features.length);
    await carousel.getByRole('button', { name: 'Next feature' }).click();
    await carousel.getByRole('button', { name: `2 of ${data.features.length}` }).and(page.locator('[aria-current=true]')).waitFor();
    assert.deepEqual(await places(), before);
    await carousel.getByRole('button', { name: 'Previous feature' }).click();
    await carousel.getByRole('button', { name: `1 of ${data.features.length}` }).and(page.locator('[aria-current=true]')).waitFor();
  }
  await carousel.getByRole('button', { name: 'Next feature' }).click();
  await carousel.getByRole('link', { name: `See ${data.features[1].title}` }).waitFor();
  await carousel.getByRole('button', { name: 'Previous feature' }).click();
  await carousel.getByRole('button', { name: data.features[3].title }).click();
  await carousel.getByRole('link', { name: `See ${data.features[3].title}` }).waitFor();
  await shot(page, 'site-landing');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('searchbox').fill('cancel job');
  await dialog.getByRole('link', { name: /Cancel/ }).first().waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.keyboard.press('k');
  await page.getByRole('button', { name: 'Features', exact: true }).click();
  await page.getByRole('banner').getByRole('link', { name: data.features[0].title }).first().click();
  await page.waitForURL(/features\/one-contract\//);
  assert.deepEqual(faults, []);
  await close();
});

test('a surface that was chosen is shown on the next page, as a tab or from a list', async () => {
  const { page, faults, go, close } = await visit('operations/scan.plan/');
  const shows = async (name, text) => { await page.getByRole('tabpanel', { name, exact: true }).filter({ hasText: text }).waitFor(); assert.equal(await page.getByRole('tabpanel').count(), 1); };
  await shows('Command line', 'masscand scan plan');
  await page.getByRole('tab', { name: 'GraphQL', exact: true }).click();
  await shows('GraphQL', 'scanPlan');
  await go('operations/targets.cidr/');
  await shows('GraphQL', 'targetsCidr');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('combobox', { name: 'Surface' }).selectOption('Command line');
  await shows('Command line', 'targets cidr');
  await go('compose/?call=targets.cidr');
  await page.getByRole('button', { name: 'Command line', exact: true, pressed: true }).waitFor();
  assert.deepEqual(faults, []);
  await close();
});

test('a call that needs a server says how to start one, and every command follows its address', async () => {
  const { page, faults, go, close } = await visit('operations/scan.plan/');
  const shown = () => page.locator('[data-server]').evaluateAll((all) => [...new Set(all.map((el) => el.textContent))]);
  const start = page.getByText('Start the server in another terminal');
  await page.getByRole('tabpanel', { name: 'Command line' }).waitFor();
  assert.equal(await start.isVisible(), false, 'the command line needs no server');
  await page.getByRole('tab', { name: 'HTTP', exact: true }).click();
  await start.waitFor();
  const address = page.getByRole('textbox', { name: 'Address' });
  for (const wrong of ['127.0.0.1', '127.0.0.1:99999', "x';reboot:80"]) {
    await address.fill(wrong);
    await page.getByRole('status').filter({ hasText: 'Write a host and a port' }).waitFor();
    assert.deepEqual(await shown(), ['127.0.0.1:8642']);
  }
  await address.fill('127.0.0.1:8090');
  await page.getByText('masscand --api --mcp --webmcp --listen 127.0.0.1:8090').waitFor();
  await page.getByRole('tabpanel', { name: 'HTTP' }).filter({ hasText: 'http://127.0.0.1:8090/api/v1/scans/plan' }).waitFor();
  await go('compose/?call=scan.plan');
  await ready(page, 'compose');
  await page.getByLabel('The call').filter({ hasText: 'http://127.0.0.1:8090/api/v1/scans/plan' }).waitFor();
  await start.waitFor();
  await go('claude/');
  await page.getByLabel('Use a server that runs already, over HTTP').check();
  await page.getByLabel('The configuration').filter({ hasText: 'http://127.0.0.1:8090/mcp' }).waitFor();
  await go('examples/05-stream/');
  assert.deepEqual(await shown(), ['127.0.0.1:8090']);
  assert.deepEqual(faults, []);
  await close();
});

test('every request a page shows stands with the command that starts the server', () => {
  const pages = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.html')).map((f) => [f, readFileSync(join(dir, f), 'utf8')]);
  let asking = 0;
  for (const [file, html] of pages) {
    const code = [...html.matchAll(/<pre[\s\S]*?<\/pre>/g)].map(([text]) => text).join('\n');
    assert.equal(code.replaceAll(/<span data-server(?:="")?>[^<]*<\/span>/g, '').includes('127.0.0.1:8642'), false, `${file} has a command that does not follow the address`);
    if (!code.includes('data-server')) continue;
    asking += 1;
    assert.match(code.replace(/<[^>]+>/g, ''), /masscand --(api|server-config)/, `${file} shows a request and not how to start the server`);
  }
  assert.ok(asking > 100, `${asking} pages with a request`);
});

test('without scripts the start command, the calls and the results are still there to read', async () => {
  const context = await chrome.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${base}operations/scan.plan/`);
  assert.ok(await page.getByText('masscand --api --mcp --webmcp --listen 127.0.0.1:8642').isVisible());
  assert.ok(await page.getByText('curl -sX POST').isVisible());
  await page.goto(`${base}claims/`);
  assert.ok(await page.getByText('Typed inputs', { exact: true }).isVisible());
  await context.close();
});

test('every feature has its page, and its card leads there', async () => {
  const { page, close } = await visit('features/');
  for (const f of data.features) await page.locator(`main a[href$="features/${f.id}/"]`).first().waitFor();
  await close();
  for (const f of data.features) {
    const html = readFileSync(join(dir, `features/${f.id}/index.html`), 'utf8');
    for (const part of ['without', 'with', 'how', 'try', 'proof']) assert.ok(html.includes(`id="${part}"`), `${f.id} has no ${part}`);
    for (const id of f.operations) assert.ok(html.includes(`operations/${id}/`), `${f.id} does not lead to ${id}`);
  }
});

test('every claim leads to the test that proves it, and to its result', async () => {
  const { page, faults, close } = await visit('claims/');
  const points = data.features.flatMap((f) => f.points.map(([name]) => [f, name]));
  const table = page.getByRole('region', { name: 'Every claim', exact: true });
  await table.getByRole('status').filter({ hasText: `of ${points.length}` }).waitFor();
  // Each link of the page names a row that exists and passed; one of each suite is followed in the browser.
  const html = readFileSync(join(dir, 'claims/index.html'), 'utf8');
  const linked = [...html.matchAll(/href="\.\.\/(tests\/(\w+)\/\?filter=([^"]+))"/g)].map(([, to, id, name]) => ({ to, id, name: decodeURIComponent(name).replaceAll('&#39;', "'") }));
  assert.deepEqual(linked.map(({ id, name }) => `${id}: ${name}`), points.flatMap(([f, name]) => f.proofs[name]));
  for (const { to, name } of new Map(linked.map((one) => [one.id, one])).values()) {
    await page.goto(base + to);
    const row = page.getByRole('row').filter({ hasText: name });
    await row.getByText('passed', { exact: true }).waitFor();
    assert.equal(await page.locator('tbody[data-row]:visible').count(), 1, name);
  }
  await page.goto(`${base}features/${points[0][0].id}/`);
  const [{ to }] = linked;
  await page.locator(`main a[href$="${to}"]`).first().click();
  await page.waitForURL(base + to);
  assert.deepEqual(faults, []);
  await close();
});

test('a page changes its language, keeps its place, and speaks that language to the end', async () => {
  const { page, faults, asked, go, close } = await visit('?x=1#main');
  const change = page.locator('[data-language]').filter({ visible: true });
  await page.waitForFunction(() => globalThis.Alpine);
  await change.click();
  await page.waitForURL(`${base}cs/?x=1#main`);
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'cs');
  await page.waitForFunction(() => globalThis.Alpine);
  // The surface is chosen by what it is, so the choice holds in both languages.
  await page.getByRole('tab', { name: 'Příkazová řádka' }).or(page.getByRole('combobox')).first().waitFor();
  await page.evaluate(() => localStorage.setItem('surface', 'MCP'));
  await page.reload();
  await page.waitForFunction(() => [...document.querySelectorAll('[role=tab]')].some((tab) => tab.dataset.name === 'MCP' && tab.ariaSelected === 'true'));
  await page.locator('[x-data=copy] button').filter({ visible: true }).first().click();
  await page.getByText('Zkopírováno do schránky').first().waitFor({ state: 'attached' });
  // Without háčky, and into the page of this language.
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('searchbox').fill('pruvodce');
  await dialog.getByText(/^\d+ z \d+ stránek$/).waitFor();
  await dialog.locator('a[href$="tutorial/"]').first().click();
  await page.waitForURL(`${base}cs/tutorial/`);
  // A table is searched, sorted and handed over by the words that stand in it; a filter keeps its address.
  await go('cs/options/?f3=set%20by%20the%20operator%20or%20the%20server');
  const table = page.getByRole('region', { name: 'Volby', exact: true });
  const rows = table.locator('tbody[data-row]').filter({ visible: true });
  await table.locator('xpath=self::*[@data-ready]').waitFor();
  await table.getByRole('searchbox').fill('nastavuje spravce');
  assert.ok(await rows.count() > 0, 'a word of the page finds its rows');
  await table.getByRole('searchbox').fill('');
  await table.getByRole('button', { name: 'Export' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), table.getByRole('button', { name: /CSV/ }).click()]);
  assert.match(readFileSync(await file.path(), 'utf8'), /nastavuje ji správce nebo server/);
  // The charts speak it too, with their legend, their names and what is under the pointer.
  await go('cs/docs/verification/');
  for (const [id, words] of [['chart-latency', 'Příkazová řádka'], ['chart-throughput', 'odpovídá server']]) {
    const chart = page.locator(`#${id}`);
    await chart.scrollIntoViewIfNeeded();
    await chart.locator('svg').getByText(words).first().waitFor();
  }
  const about = (route) => JSON.parse(readFileSync(join(dir, route, 'index.html'), 'utf8').match(/<script type="application\/ld\+json"[^>]*>([^]*?)<\/script>/)[1])['@graph'];
  assert.ok(about('cs/').some((n) => n['@type'] === 'WebSite' && n.url.endsWith('/cs/') && n.inLanguage === 'cs'));
  assert.deepEqual(about('cs/').find((n) => n['@type'] === 'BreadcrumbList').itemListElement.map((c) => c.item.split('/masscan/')[1]), ['cs/'], 'its path starts with itself');
  assert.deepEqual(about('cs/operations/scan.run/').find((n) => n['@type'] === 'BreadcrumbList').itemListElement.map((c) => c.item.split('/masscan/')[1]), ['cs/', 'cs/operations/', 'cs/operations/scan.run/']);
  await go('cs/');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Otevřít hlavní nabídku' }).click();
  await change.click();
  await page.waitForURL(base);
  assert.deepEqual(faults, []);
  assert.deepEqual(asked.filter((url) => !url.startsWith(base) && !/^(data|blob):/.test(url)), []);
  await close();
});

test('search finds what was meant and keeps it in the address', async () => {
  const { page, close } = await visit('search/');
  const main = page.locator('main');
  await main.getByText('pages to search').waitFor();
  await main.getByRole('searchbox').fill('cancel job');
  await main.getByRole('link', { name: 'Cancel', exact: false }).first().waitFor();
  assert.match(page.url(), /q=cancel/);
  await close();
});

test('a table is searched, narrowed, sorted, turned, reduced to some columns and exported', async () => {
  const { page, faults, go, close } = await visit('options/?filter=port&sort=-1&f2=targets%7Crate');
  const all = data.matrix.options.length;
  const table = page.getByRole('region', { name: 'Options', exact: true });
  const says = (text) => table.getByRole('status').filter({ hasText: text }).waitFor();
  const button = (name) => table.getByRole('button', { name, exact: true });
  await says(`from ${all} in all`);
  const down = await table.locator('[data-row]:visible th').evaluateAll((cells) => cells.map((c) => c.dataset.value));
  assert.deepEqual(down, [...down].sort().reverse());
  await table.getByRole('searchbox').fill('no such word');
  await says(`None of ${all} rows fits`);
  await table.getByRole('searchbox').fill('');
  await says('from');
  assert.ok(!page.url().includes('filter='));
  const menu = async (name, use) => {
    const opener = table.locator('[data-dropdown-toggle]', { hasText: name });
    await opener.click();
    await use(page.locator(`#${await opener.getAttribute('data-dropdown-toggle')}`));
    await opener.click();
  };
  await menu('Group', async (group) => {
    await group.getByRole('checkbox', { name: /^targets/ }).uncheck();
    await group.getByRole('checkbox', { name: /^rate/ }).uncheck();
    await group.getByRole('checkbox', { name: /^http/ }).check();
  });
  assert.match(page.url(), /f2=http/);
  const http = data.matrix.options.filter((o) => o.group === 'http').map((o) => o.name);
  await says(`1 to ${http.length} of ${http.length}, from ${all} in all`);
  const save = async (kind) => {
    let file;
    await menu('Export', async (list) => {
      const waits = page.waitForEvent('download');
      await list.getByRole('button', { name: `These rows as ${kind}` }).click();
      file = await waits;
    });
    return [file.suggestedFilename(), readFileSync(await file.path(), 'utf8')];
  };
  await menu('Columns', (list) => list.getByLabel('Also').uncheck());
  const [name, csv] = await save('CSV');
  assert.equal(name, 'masscan-options.csv');
  assert.equal(csv.split('\n')[0], 'Option,Group,Reached as,Meaning,Surfaces,"Its operation, ms"');
  assert.equal(csv.trim().split('\n').length, http.length + 1);
  await menu('Columns', (list) => list.getByLabel('Also').check());
  const [, json] = await save('JSON');
  assert.deepEqual(JSON.parse(json).map((o) => o.Option).sort(), [...http].sort());
  await go('options/');
  // The table of where they went leads to exactly the options it counts.
  const refused = data.matrix.options.filter((o) => o.use === 'refused').length;
  await page.getByRole('table', { name: 'Where the options went' }).getByRole('link', { name: 'refused by masscan itself' }).click();
  await says(`1 to ${refused} of ${refused}, from ${all} in all`);
  await go('options/');
  await says(`1 to 25 of ${all}`);
  await button('Next').click();
  await says('26 to 50');
  await button('Previous').click();
  const last = Math.ceil(all / 25);
  const offered = () => table.getByRole('navigation').getByRole('button').evaluateAll((all) => all.filter((b) => b.checkVisibility()).map((b) => b.textContent.trim()));
  assert.deepEqual(await offered(), ['Previous', '1', '2', '…', String(last), 'Next']);
  await button(`Page ${last}`).click();
  await says(`of ${all}`);
  assert.equal(await button(`Page ${last}`).getAttribute('aria-current'), 'page');
  await button('Page 1').click();
  await says('1 to 25');
  const head = table.getByRole('columnheader', { name: 'Option', exact: true });
  await head.getByRole('button').click();
  await head.getByRole('button').click();
  assert.equal(await head.getAttribute('aria-sort'), 'descending');
  await table.getByRole('combobox', { name: /^Rows/ }).selectOption('All');
  await says(`1 to ${all} of ${all}`);
  await shot(page, 'site-table');
  await go('operations/');
  await page.getByRole('button', { name: /^Details of scan\.run/ }).click();
  await page.locator('[data-more][data-open]').waitFor();
  const costs = page.getByRole('columnheader').nth(5);
  await costs.getByRole('button').click();
  const cells = await page.locator('[data-row]').evaluateAll((rows) => rows.map((row) => Number(row.querySelectorAll('[data-value]')[5].dataset.value)));
  assert.deepEqual(cells, [...cells].sort((a, b) => a - b), 'numbers sort as numbers');
  assert.deepEqual(faults, []);
  await close();
});

test('the maps are drawn, say what is under the pointer and lead to its page', async () => {
  const { page, faults, keep, go, close } = await visit('options/');
  const map = page.locator('#map-options');
  await page.locator('#map-flow').scrollIntoViewIfNeeded();
  await ready(page, 'map-flow');
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await map.scrollIntoViewIfNeeded();
  await ready(page, 'map-options');
  const word = map.locator('svg text').filter({ hasText: /^help$/ }).first();
  await word.scrollIntoViewIfNeeded();
  const at = await word.boundingBox();
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await map.locator('strong', { hasText: 'help' }).waitFor();
  await keep();
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await page.waitForURL(/options\/help\//);
  await go('operations/');
  const heat = page.locator('#map-costs');
  await heat.scrollIntoViewIfNeeded();
  await ready(page, 'map-costs');
  const cell = heat.locator('svg text').filter({ hasText: /^[\d.]+$/ }).first();
  await cell.scrollIntoViewIfNeeded();
  const there = await cell.boundingBox();
  await page.mouse.move(there.x + there.width / 2, there.y + there.height / 2);
  await heat.getByText(/: [\d.]+ ms/).waitFor();
  assert.deepEqual(faults, []);
  await close();
});

test('the tutorial keeps what is done, and the table of contents follows the reader', async () => {
  const { page, close } = await visit('tutorial/');
  const done = page.getByRole('checkbox').first();
  await done.check();
  await page.reload();
  assert.ok(await done.isChecked(), 'a step that was done is still done');
  await done.uncheck();
  assert.ok(!(await done.isChecked()));
  await page.locator(`#${data.tutorial.at(-2).id}`).evaluate((el) => el.scrollIntoView());
  const here = (id) => page.waitForFunction((hash) => { const marked = [...document.querySelectorAll('[data-toc] a[data-here]')]; return marked.length === 1 && marked[0].hash === hash; }, `#${id}`);
  await here(data.tutorial.at(-2).id);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await here(data.tutorial.at(-1).id);
  await page.evaluate(() => scrollTo(0, 0));
  await here(data.tutorial[0].id);
  await close();
});

test('the example session plays, stops, is stepped, chosen by address, and stands as text', async () => {
  const { page, faults, close } = await visit('claude/?scene=2');
  const cinema = page.locator('#cinema');
  await cinema.scrollIntoViewIfNeeded();
  await ready(page, 'cinema');
  const [, plan] = data.demo.scenes;
  const button = (name) => cinema.getByRole('button', { name, exact: true });
  await cinema.getByLabel('Speed').selectOption('4');
  await cinema.getByText(plan.steps[0].text).waitFor();
  await button('Play').waitFor({ timeout: 60_000 });
  await cinema.getByText(`${plan.steps.length} of ${plan.steps.length}`).waitFor();
  await button('Play').click();
  await button('Pause').click();
  await cinema.getByLabel('Position').fill('0');
  await cinema.getByRole('region', { name: /example session/ }).focus();
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'x']) await page.keyboard.press(key);
  await cinema.getByText(`2 of ${plan.steps.length}`).waitFor();
  await page.keyboard.press(' ');
  await button('Pause').waitFor();
  await button('4. Refuse').click();
  assert.match(page.url(), /scene=4/);
  await button('Full screen').click();
  await shot(page, 'site-cinema');
  await page.keyboard.press('Escape');
  await page.getByText('The whole session as text').click();
  await page.locator('details[open] pre', { hasText: 'scope_denied' }).first().waitFor();
  assert.deepEqual(faults, []);
  await close();
  const calm = await visit('claude/', { reducedMotion: 'reduce' });
  const quiet = calm.page.locator('#cinema');
  await quiet.scrollIntoViewIfNeeded();
  await ready(calm.page, 'cinema');
  const [install] = data.demo.scenes;
  await quiet.getByText(`${install.steps.length} of ${install.steps.length}`).waitFor();
  await quiet.getByRole('button', { name: '3. Rehearse' }).click();
  await quiet.getByText('"succeeded"').waitFor();
  await calm.close();
});

test('a configuration follows the form, and each published file is the one the page shows', async () => {
  const { page, faults, close } = await visit('claude/');
  await page.getByLabel('Networks you are authorised to scan').fill('10.20.0.0/24, 10.20.9.1');
  await page.getByLabel('Most packets a second').fill('50');
  const text = page.getByLabel('The configuration');
  await text.filter({ hasText: '--allow 10.20.0.0/24 --allow 10.20.9.1 --max-rate 50' }).waitFor();
  await page.getByRole('group', { name: 'Client' }).getByRole('button', { name: 'Codex' }).click();
  await text.filter({ hasText: '[mcp_servers.masscan]' }).waitFor();
  await page.getByLabel('Use a server that runs already').check();
  await text.filter({ hasText: 'url = "http://127.0.0.1:8642/mcp"' }).waitFor();
  const box = text.locator('..');
  await box.getByRole('button', { name: 'Copy' }).click();
  await box.getByRole('button', { name: 'Copied' }).waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^\[mcp_servers\.masscan\]/);
  await page.getByLabel('Networks you are authorised to scan').fill('$(reboot)');
  await page.getByRole('alert').filter({ hasText: 'Write addresses' }).waitFor();
  assert.deepEqual(faults, []);
  await close();
  const operationsOf = data.matrix.operations;
  for (const http of [false, true]) for (const c of clients({ ...usual, http }, operationsOf)) if (c.language === 'json') JSON.parse(c.text);
  for (const c of clients(usual, operationsOf)) assert.equal(readFileSync(join(dir, 'configs', c.name), 'utf8'), c.text);
  assert.match(clients({ ...usual, command: "/opt/it's here/masscan" }, [])[0].text, /'\/opt\/it'\\''s here\/masscan'/);
  const { permissions } = JSON.parse(clients(usual, operationsOf).find((c) => c.id === 'permissions').text);
  for (const { mcp, effect } of operationsOf) assert.ok(permissions[['network', 'state'].includes(effect) ? 'ask' : 'allow'].includes(`mcp__masscan__${mcp}`), mcp);
});

test('a call is put together, checked, told for every surface, and kept in the address', async () => {
  const { page, faults, close } = await visit(`compose/?call=scan.plan&input=${encodeURIComponent('{"ports":"80","nonsense":1}')}`);
  await ready(page, 'compose');
  const figure = page.locator('#compose');
  const form = page.getByRole('form', { name: 'The input' });
  const call = page.getByLabel('The call');
  const says = (hasText) => call.filter({ hasText }).waitFor();
  await says('"ports": "80"');
  assert.ok(!(await call.textContent()).includes('nonsense'));
  const write = async (name, value) => { await form.getByLabel(name, { exact: true }).fill(value); await form.getByLabel(name, { exact: true }).blur(); };
  const add = (name) => form.getByLabel('Add an input').selectOption(name);
  await add('range');
  await write('range', '10.20.0.0/24, 10.20.1.0/24');
  await says('"range": [ "10.20.0.0/24", "10.20.1.0/24" ]');
  await add('rate');
  await write('rate', 'fast');
  await form.getByRole('alert').filter({ hasText: 'The server would refuse it' }).waitFor();
  await write('rate', '500');
  await says('"rate": 500');
  await add('offline');
  await form.getByLabel('offline', { exact: true }).selectOption('true');
  await says('"offline": true');
  await form.getByRole('button', { name: 'Remove rate' }).click();
  assert.match(decodeURIComponent(page.url()), /"offline":true/);
  for (const [surface, hasText] of [['MCP', 'masscan_scan_plan'], ['WebMCP', 'modelContext'], ['GraphQL', 'scanPlan'], ['Command line', 'scan plan']]) {
    await page.getByRole('group', { name: 'Surface' }).getByRole('button', { name: surface, exact: true }).click();
    await says(hasText);
  }
  const told = page.getByRole('group', { name: 'The call' });
  await told.getByRole('button', { name: 'Copy' }).click();
  await told.getByRole('button', { name: 'Copied' }).waitFor();
  const start = figure.getByText('Start the server in another terminal');
  assert.equal(await start.isVisible(), false);
  await page.getByRole('combobox', { name: /^Operation/ }).selectOption('jobs.get');
  await start.waitFor();
  await says('--server http://127.0.0.1:8642');
  await page.getByRole('combobox', { name: /^Operation/ }).selectOption('system.version');
  await page.getByText('Nothing to fill in.').waitFor();
  await page.getByRole('button', { name: 'Full screen' }).click();
  await page.keyboard.press('Escape');
  await shot(page, 'site-compose');
  assert.deepEqual(faults, []);
  // Each kind of rule, asked of the form the page loaded.
  const found = await figure.evaluate((el) => {
    const { wrong, meant, shown, given } = globalThis.Alpine.$data(el).parts;
    const list = { type: 'array', minItems: 1, items: { type: 'string', pattern: '^[a-z]+$' } };
    const either = { anyOf: [{ type: 'integer' }, { const: 'forever' }] };
    return [
      wrong({ const: 'x' }, 'x'), wrong({ const: 'x' }, 'y'), wrong({ enum: ['a', 'b'] }, 'c'), wrong({ enum: ['a'] }, 'a'), wrong({ type: 'string' }, 1), wrong(list, 'a'), wrong(list, []), wrong(list, ['a', 'B']), wrong(list, ['a']),
      wrong({ type: 'integer' }, 1.5), wrong({ type: 'number', exclusiveMinimum: 0 }, 0), wrong({ type: 'integer', minimum: 1 }, 0), wrong({ type: 'integer', maximum: 9 }, 10), wrong({ type: 'integer', maximum: 9 }, 9),
      wrong(either, 'forever'), wrong(either, 'x'),
      meant({ type: 'boolean' }, 'true'), meant({ type: 'array', items: { type: 'integer' } }, '1, 2'), shown({ a: 1 }), shown([1, 2]), given({ inputSchema: {} }, '{"a":1}'), given({ inputSchema: {} }, 'x'),
    ];
  });
  assert.deepEqual(found, ['', 'must be x', 'must be one of a, b', '', 'must be text', 'must be a list', 'needs at least one', 'has a character it may not have', '',
    'must be a whole number', 'must be above 0', 'must be 1 or more', 'must be 9 or less', '', '', 'must be a number, or must be forever', true, [1, 2], '{"a":1}', '1, 2', {}, null]);
  await close();
});

test('the verdict of the page is the verdict of the server, and it is shown while typing', async () => {
  const operator = { allow: '10.20.0.0/24', maxRate: 1000, maxPackets: 1_000_000 };
  const ask = { targets: '10.20.0.0/24', ports: '80,443', rate: 500, retries: 0, offline: false };
  const state = mkdtempSync(join(tmpdir(), 'masscan-plan-'));
  for (const change of [{}, { targets: '10.20.0.7-10.20.0.9 10.20.0.8/31' }, { targets: '10.20.0.0/23' }, { targets: '10.20.0.200-10.20.1.4' }, { rate: 5000 }, { rate: 5000, offline: true }, { ports: '1-65535,U:53' }, { ports: 'U:53,S:80,80-90,85-95', retries: 2 }, { ports: 'u:53,54,T:80,80-90' }, { targets: '10.77.0.1', offline: true }]) {
    const said = { ...ask, ...change };
    const server = JSON.parse(execFileSync(join(root, 'bin/masscand'), ['--allow', operator.allow, '--max-rate', '1000', '--max-packets', '1000000', '--state-dir', state, 'scan', 'plan', ...said.targets.split(' '), `-p${said.ports}`, '--rate', String(said.rate), '--retries', String(said.retries), ...(said.offline ? ['--offline'] : [])], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    const here = planned(said, operator);
    assert.deepEqual([String(here.addresses), String(here.probes), here.admitted, here.refusal], [server.addresses, server.probes, server.admitted, server.refusal ?? null], JSON.stringify(change));
    assert.ok(Math.abs(here.seconds - server.seconds) <= server.seconds / 1000, `${JSON.stringify(change)}: ${here.seconds} and ${server.seconds}`);
  }
  rmSync(state, { recursive: true, force: true });
  for (const [text, says] of [['10.20.0', /not an IPv4/], ['10.20.0.256', /not an IPv4/], ['10.0.0.2-10.0.0.1', /ends before/], ['10.0.0.0/33', /prefix/]]) assert.throws(() => span(text), says);
  assert.throws(() => planned({ ...ask, ports: '80-70' }, operator), /not a port/);
  assert.match(planned({ ...ask, ports: '' }, operator).refusal, /nothing to scan/);
  assert.deepEqual([address(169_090_600), time(0.0005), time(1), time(90), time(1e12)], ['10.20.30.40', '0.5 milliseconds', '1 second', '1.5 minutes', '31,688 years']);

  const { page, faults, close } = await visit('plan/?targets=10.20.0.0%2F23');
  await ready(page, 'plan');
  const figure = page.locator('#plan');
  await figure.getByText('Refused', { exact: true }).waitFor();
  await figure.getByText('10.20.0.0 to 10.20.1.255').waitFor();
  await figure.getByLabel('Targets').fill('10.20.1.9-10.20.1.1');
  await figure.getByText('ends before it starts').first().waitFor();
  await figure.getByLabel('Targets').fill('10.20.0.0-10.20.1.255');
  await figure.getByText('10.20.0.0 to 10.20.1.255').waitFor();
  await figure.getByLabel('--allow').fill('10.20.0.0/23');
  await figure.getByText('Admitted').waitFor();
  assert.match(page.url(), /allow=/);
  await figure.getByLabel('Offline, send nothing').check();
  await figure.getByText('rehearsed').waitFor();
  await figure.getByLabel('Packets a second').fill('0');
  await figure.getByText('the rate must be above 0').waitFor();
  await figure.getByLabel('Packets a second').fill('200');
  const chart = figure.getByRole('img', { name: /Line chart/ });
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await chart.getByText(/ a second/).last().waitFor();
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await shot(page, 'site-plan');
  assert.deepEqual(faults, []);
  await close();
});

test('a job is followed, cut, joined again without a gap, cancelled and resumed', async () => {
  const job = model(8);
  job.step();
  job.link();
  for (let i = 0; i < 8; i += 1) job.step();
  assert.equal(job.state, 'succeeded');
  assert.ok(job.seen.length < job.kept.length);
  job.link();
  assert.deepEqual(job.seen, job.kept, 'nothing was lost');
  assert.deepEqual(job.kept.map((e) => e.seq), job.kept.map((_, i) => i + 1));
  const { sent } = job;
  job.step();
  assert.equal(job.sent, sent, 'a job that ended sends nothing');

  const { page, faults, close } = await visit('job/');
  await ready(page, 'job');
  const figure = page.locator('#job');
  const button = (name) => figure.getByRole('button', { name, exact: true });
  await figure.locator('strong', { hasText: 'running' }).waitFor();
  await button('Pause').click();
  await button('Cut the connection').click();
  await figure.getByText('connection lost').waitFor();
  for (let i = 0; i < 9; i += 1) await button('One step').click();
  await button('Connect again').click();
  const [kept, seen] = await figure.locator('section ol').evaluateAll((lists) => lists.map((l) => l.querySelectorAll('li').length));
  assert.equal(kept, seen);
  await button('Cancel the scan').click();
  await button('Resume it').click();
  await figure.getByText(/queued, from probe/).first().waitFor();
  await figure.locator('strong', { hasText: 'succeeded' }).waitFor({ timeout: 60_000 });
  await button('Start again').click();
  await shot(page, 'site-job');
  assert.deepEqual(faults, []);
  await close();
});

test('Swagger UI and GraphiQL show the published contract and send nothing', async () => {
  const { page, asked, close } = await visit('swagger/#/scan/scan.run');
  await page.locator('#tool[data-ready] .opblock').first().waitFor();
  assert.equal(await page.locator('.opblock').count(), data.matrix.operations.length);
  await page.locator('.opblock.is-open', { hasText: '/api/v1/scans/run' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Try it out' }).count(), 0);
  await page.getByRole('button', { name: 'Dark mode' }).click();
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('dark-mode') === document.documentElement.classList.contains('dark')));
  await shot(page, 'site-swagger');
  // On a slow network its buttons come before its editors; the first press has to count there too.
  await page.route('**/*.js', async (route) => { await new Promise((done) => setTimeout(done, 300)); await route.continue(); });
  await page.goto(`${base}graphiql/`);
  await page.locator('#tool[data-ready]').waitFor();
  // Ready means the query editor holds its query: on production a click on Execute right after
  // readiness ran nothing, because GraphiQL's editors are drawn after render() returns.
  assert.match(await page.evaluate(() => document.querySelector('.graphiql-query-editor .CodeMirror-code')?.textContent ?? ''), /systemStatus/);
  await page.getByRole('button', { name: /^Execute query/ }).click();
  await page.locator('.result-window').getByText('This page has no server').waitFor();
  await page.getByRole('button', { name: 'Show Documentation Explorer' }).click();
  await page.getByRole('link', { name: 'Subscription', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await shot(page, 'site-graphiql');
  assert.deepEqual(asked.filter((url) => !url.startsWith(base) && !url.startsWith('data:') && !url.startsWith('blob:')), []);
  await close();
});

test('a number on a card leads to the list it counts, and one that leads nowhere is refused', async () => {
  const { page, close } = await visit('features/');
  const scope = data.features.find((f) => f.id === 'scope');
  const card = page.locator('article', { has: page.getByRole('link', { name: scope.title, exact: true }) });
  await card.getByRole('link', { name: `${scope.switches.length} switches` }).click();
  await page.waitForURL(/features\/scope\/#switches$/);
  assert.equal(await page.getByRole('table', { name: 'Switches of this feature' }).getByRole('link').count(), scope.switches.length);
  await close();
  assert.throws(() => feature('', { ...scope, facts: [{ text: '3 things' }] }), /the fact "3 things" leads nowhere/);
});

test('a call opens in Swagger UI with its values, and from there at the reader\'s own server', async () => {
  // Every input the site puts into an address arrives whole: in the body, or as a parameter.
  const read = () => JSON.parse(readFileSync(join(root, 'docs/generated/openapi.json'), 'utf8'));
  const at = (spec, id) => Object.values(spec.paths).flatMap((p) => Object.values(p)).find((o) => o.operationId === id);
  const links = [...readFileSync(join(dir, 'examples/index.html'), 'utf8').matchAll(/href="\.\.\/swagger\/(\?call=[^"#]+)#\/([^"]+)"/g)].map(([, search, id]) => [search.replaceAll('&amp;', '&'), id.split('/')]);
  assert.ok(links.length > data.matrix.operations.length + 50, `${links.length} calls`);
  for (const [search, [group, id]] of links) {
    const { input } = named(search);
    assert.deepEqual(at(read(), id).tags, [group], `${id} opens under its group`);
    const { parameters = [], requestBody } = at(filled(read(), search), id);
    const held = { ...requestBody?.content['application/json'].example, ...Object.fromEntries(parameters.filter((p) => Object.hasOwn(input, p.name)).map((p) => [p.name, p.example])) };
    if (Object.keys(input).length) assert.deepEqual(held, input, id);
  }
  assert.deepEqual(filled(read(), '?call=none&input={"a":1}'), read(), 'an operation nobody knows');
  for (const input of ['nonsense', 'null', '5', '[1]', '"abc"', '{"bogus":1}', '{"__proto__":{"a":1}}']) {
    for (const id of ['scan.plan', 'targets.cidr']) assert.deepEqual(filled(read(), `?call=${id}&input=${encodeURIComponent(input)}`), read(), `${id} keeps its example at ${input}`);
  }
  assert.deepEqual(at(filled(read(), '?call=scan.plan&input={"ports":"1","evil":2}'), 'scan.plan').requestBody.content['application/json'].example, { ports: '1' });

  const { page, close } = await visit('examples/');
  await page.getByRole('searchbox').or(page.getByLabel('Search this table')).first().fill('--top-ports');
  await page.locator('tr:visible', { hasText: '--top-ports' }).getByRole('link', { name: 'Swagger UI' }).click();
  await page.locator('#tool[data-ready] .opblock.is-open').getByText('"top-ports"').first().waitFor();
  const own = page.getByRole('link', { name: 'Open this at your own server' });
  await own.hover();
  const to = new URL(await own.getAttribute('href'));
  assert.deepEqual([to.host, to.pathname, to.hash, Object.keys(named(to.search).input)], ['127.0.0.1:8642', '/swagger', '#/config/config.echo', ['range', 'top-ports']]);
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
  // Each option of masscan is held to the same, whether a caller sets it or not.
  assert.deepEqual(gaps(options(facts)).filter((g) => !g.endsWith('Public page')), []);
  assert.equal(everywhere(data).length, data.matrix.options.length);
  const some = (use) => data.matrix.options.find((o) => o.use === use);
  assert.deepEqual([some('input'), some('operation'), some('refused')].map(answers), ['config.echo', some('operation').operation, 'config.parse']);
  assert.deepEqual(gaps(options({ ...facts, verified: { ...data.verified, placed: { ...data.verified.placed, [some('refused').name]: 4 } } })).filter((g) => !g.endsWith('Public page')), [`${some('refused').name} has no Called by a test on every surface`]);
  assert.deepEqual(gaps(options({ ...facts, bench: { ...data.bench, operations: { ...data.bench.operations, 'config.parse': {} } } })).filter((g) => g.endsWith('Benchmark on every surface')).length, data.matrix.options.filter((o) => answers(o) === 'config.parse').length);
  // A count short of the whole reads as work left undone, unless it says what the others are.
  assert.deepEqual(short('', '<dd>88 of 149</dd><p>all 149 of 149, 1,024 of 1,024</p><pre>1 of 2</pre>'), ['the page / says "88 of 149" and nothing of the rest']);
  for (const said of ['<b>84</b> of masscan’s <b>149 options</b> are typed inputs', 'only 88 of 149 options', '88 of 149 options on the other surfaces', '88 of <a href="x">149</a>', '88 out of 149']) assert.equal(short('x/', `<p>${said}</p>`).length, 1, said);
  for (const said of ['340 of 368; the others are listed', '82 of 84; only accepted: <code>x</code>', '420 of 421 tests passed, 0 failed and 1 were skipped', '149 of 149', 'port 80 of 10.0.0.1']) assert.deepEqual(short('x/', `<td>${said}</td>`), [], said);
  // A test that was skipped is published as one, on the pages that count tests too.
  const lame = data.suites.map((s, i) => (i ? s : { ...s, tests: s.tests.map((t, n) => (n ? t : { ...t, state: 'skipped', why: 'needs a network' })) }));
  for (const p of routes({ ...data, suites: lame, existence: [] }).filter(({ route }) => ['', 'tests/'].includes(route))) assert.deepEqual(short(p.route, serialize(p.render([]))), [], p.route);
  assert.match(serialize(routes({ ...data, existence: [] }).find((p) => p.route === 'options/debug/').render([])), /the time of the refusal/);
  assert.deepEqual(naming({ 'a.test.mjs': "test('one', () => {\n  call('scan.run');\n});\ntest('two', () => {});\n" }, data.matrix)['scan.run'], [{ file: 'a.test.mjs', line: 1, name: 'one' }]);
  const refuses = (change, says) => assert.rejects(build({ out: join(dir, '../never-written'), data: { ...data, ...change } }), says);
  await refuses({ bench: { ...data.bench, measured: '2020-01-01' } }, /the benchmarks are from 2020-01-01/);
  await refuses({ verified: { ...data.verified, contract: 'x' } }, /belong to another contract/);
  const [first, ...others] = data.suites;
  await refuses({ suites: [{ ...first, tests: [...first.tests, { name: 'broken', state: 'failed' }] }, ...others] }, new RegExp(`${first.id}: broken`));
  await refuses({ suites: [{ id: 'rust' }] }, /has no results/);
  await refuses({ features: data.features.slice(1) }, /no feature tells of/);
  // A claim without a test, with one that does not exist, with one that did not pass, and a proof of nothing.
  const claims = (proofs, suites = data.suites) => unknown({ ...data, suites, features: [{ ...data.features[0], id: 'bold', points: [['Fast', 'very']], proofs }, ...data.features] });
  assert.deepEqual(claims(undefined), ['the feature bold claims "Fast" and names no test of it']);
  assert.deepEqual(claims({ Fast: [] }), ['the feature bold claims "Fast" and names no test of it']);
  assert.deepEqual(claims({ Fast: ['rust: it flies'] }), ['the feature bold claims "Fast", and its test does not exist: rust: it flies']);
  assert.deepEqual(claims({ Fast: ['none: it flies'] }), ['the feature bold claims "Fast", and its test does not exist: none: it flies']);
  const late = data.suites.map((s) => (s.id === 'rust' ? { ...s, tests: [...s.tests, { name: 'it flies', state: 'skipped' }] } : s));
  assert.deepEqual(claims({ Fast: ['rust: it flies'] }, late), ['the feature bold claims "Fast", and its test skipped: rust: it flies']);
  const [real] = data.features[0].proofs['Typed inputs'];
  assert.deepEqual(claims({ Fast: [real], Slow: [real] }), ['the feature bold proves "Slow", which it does not claim']);
  const odd = { ...data.features[0], id: 'odd', operations: ['scan.walk'], figure: 'none', source: ['src/none.c'] };
  assert.deepEqual(unknown({ ...data, features: [...data.features, odd], prompts: [{ id: 'p', uses: ['scan.fly'] }], demo: { scenes: [{ steps: [{ operation: 'scan.hop' }] }] } }), [
    'the feature odd names scan.walk, which is none of the operations', 'the feature odd has no figure none', 'the feature odd names src/none.c, which does not exist',
    'the prompt p names scan.fly, which is no operation', 'the demo calls scan.hop, which is no operation',
  ]);
  assert.deepEqual(described('---\ntitle: T\n---\n\n# Name\n\nFirst words.\n\nMore.\n'), { front: { title: 'T' }, title: 'Name', body: '\nFirst words.\n\nMore.\n', first: '\nFirst words.', rest: '\n\nMore.\n' });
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
    ['.github/workflows/surfaces.yml', 'needs: [rust, surfaces, network, install, bench, proofs]', 'needs: [rust, surfaces, install, bench, proofs]', /waits for the real scan/],
    ['.github/workflows/surfaces.yml', 'needs: [rust, surfaces, network, install, bench, proofs]', 'needs: [rust, surfaces, network, bench, proofs]', /the real installation/],
    ['.github/workflows/surfaces.yml', 'tests/web/reader.test.mjs', 'tests/web/page.test.mjs', /run as a reader runs it/],
    ['.github/workflows/surfaces.yml', 'sh tests/suites.sh install', 'true', /for real before it is published/],
    ['.github/workflows/surfaces.yml', 'INSTALL: 1\n', 'OTHER: 1\n', /for real before it is published/],
    ['.github/workflows/surfaces.yml', 'INSTALL="$SITE_URL" node', 'node', /verify installs/],
    ['.github/workflows/production.yml', 'INSTALL=https://korczis.github.io/masscan/ node', 'node', /installs with the published command every day/],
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
  const play = ({ ok = true, on = true, location = 'https://x/', fails = false, branch = 'a', script = '#!/bin/sh' } = {}) => pages({
    ask: async (url) => {
      if (fails) throw new Error('no network');
      if (url.startsWith('https://api.github.com')) return { ok, status: 403, json: async () => ({ has_pages: on }) };
      if (url.endsWith('install.sh')) return { ok: Boolean(script), status: 404, text: async () => script };
      return { headers: new Headers(location ? { location } : {}), text: async () => (url.includes('raw.githubusercontent.com') ? branch : 'a') };
    },
  });
  for (const [change, code] of [[{}, 0], [{ on: false }, 10], [{ location: '' }, 10], [{ branch: 'b' }, 10], [{ script: '' }, 10], [{ script: '<!doctype html>' }, 10], [{ ok: false }, 12], [{ fails: true }, 12]]) assert.equal((await play(change))[0], code);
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
  assert.deepEqual(audited({ ...report([known]), capped: true }, allowed), ['not finished: pages the audit never opened']);
  assert.match(audited(report([]), allowed).join(), /passes now, so take it off the list/);
  const czech = { ...known, evidence: [line, line.replace('/swagger/', '/cs/swagger/')], evidenceTotal: 2 };
  assert.deepEqual(audited(report([czech]), allowed), [], 'the same markup on the page of another language');
  assert.equal(audited(report([czech]), allowed, []).length, 1);
  assert.deepEqual(audited(report([{ id: 'runtime.console', status: 'ERROR', summary: 'no answer' }]), []), ['runtime.console no answer']);
  assert.deepEqual(audited(report([{ ...known, status: 'ERROR', summary: 'Target crashed' }]), allowed), ['a11y.axe-light did not finish: Target crashed']);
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
