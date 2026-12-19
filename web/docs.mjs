// Writes what the documentation shows and nobody should type: the figures in docs/figures/ and the
// regions between `<!-- begin NAME -->` and `<!-- end NAME -->` in the Markdown files. The sources
// are docs/generated/*.json and the files in examples/surfaces/.
//
//   node web/docs.mjs                  write
//   node web/docs.mjs --check          refuse stale output, dead links and evidence of another contract
//   node web/docs.mjs --evidence DIR   first take the results of the test suites (EVIDENCE=DIR) over
//
// The public site shows the results, its own among them, so its suite runs after the others: take the
// others over, run it, and take its results over too. Until then its last results stand.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TitleComponent } from 'echarts/components';
import { init, use } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import openapiTS, { astToString } from 'openapi-typescript';
import { absent, measured } from './evidence.mjs';
import { gaps, naming, operations as existing } from './existence.mjs';
import { clients, usual } from './site/clients.mjs';
import { document, plain } from './site/parts.mjs';
import { figures as drawn, number, reach, surfaces, themes, ways } from './figures.mjs';
import { banner, layout, map, terminal } from './pictures.mjs';

use([BarChart, LineChart, ScatterChart, GridComponent, LegendComponent, TitleComponent, SVGRenderer]);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const text = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => JSON.parse(text(path));
const stale = [];
function put(path, content) {
  const full = join(root, path);
  if (existsSync(full) && readFileSync(full).equals(Buffer.from(content))) return;
  stale.push(path);
  if (!check) { mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, content); }
}

/** What the tests of the editor photographed, for readers who have no server at hand. */
const screens = { script: 'The editor with a script: its calls over time, its answer and what each call took', filter: 'The editor with a packet filter: the program as a graph, its instructions and the way of one packet' };
/** What the tests of the web page photographed, in light and dark: the screens the README and the hub show. */
const pages = {
  'app-scan': 'A scan in the web page: its options by group and the plan masscan understood, with nothing transmitted',
  'app-job': 'A job: what it scanned in numbers, its progress, the records by port and its events as a timeline',
  'app-capture': 'A capture of a recording: its counters, the rules with the handler generation each runs, and its plan as a graph',
};
/** Every screen by its file name without the mode, with what it shows. */
const gallery = { ...Object.fromEntries(Object.entries(screens).map(([view, alt]) => [`editor-${view}`, alt])), ...pages };
const shots = Object.keys(gallery).flatMap((name) => ['light', 'dark'].map((mode) => `${name}-${mode}.png`));
const matrix = json('docs/generated/matrix.json');
const at = process.argv.indexOf('--evidence');
if (at > 0) {
  const from = process.argv[at + 1];
  const read = (name) => JSON.parse(readFileSync(join(from, name), 'utf8'));
  const [operations, options] = [read('parity-operations.json'), read('parity-options.json')];
  const ready = (id) => id !== 'site' || existsSync(join(from, 'suite-site.json'));
  // The site is tested after it was built from these results. The very first time there are none of it.
  const before = existsSync(join(root, 'docs/generated/tests.json')) ? json('docs/generated/tests.json') : { site: { tests: [], coverage: [] } };
  const suites = Object.fromEntries(Object.keys(json('web/suites.json')).map((id) => [id, ready(id) ? read(`suite-${id}.json`) : before[id]]));
  for (const id of ['page', 'ide', 'site'].filter(ready)) suites[id].coverage = read(`coverage-${id}.json`);
  for (const name of shots) put(`docs/figures/${name}`, readFileSync(join(from, 'shots', name)));
  // The list other sites read to show the screens: each file served beside it, in both modes.
  put('docs/figures/screens.json', `${JSON.stringify({ schema: 'masscan-screens/v1', screens: Object.entries(gallery).map(([name, alt]) => ({ name, alt, light: `${name}-light.png`, dark: `${name}-dark.png` })) }, null, 1)}\n`);
  const ran = (id) => suites[id].tests.filter((t) => t.state === 'passed').length;
  put('docs/generated/tests.json', `${JSON.stringify(suites, null, 1)}\n`);
  put('docs/generated/verified.json', `${JSON.stringify({
    contract: matrix.fingerprint,
    date: new Date().toISOString().slice(0, 10),
    operations: Object.fromEntries(Object.keys(surfaces).map((s) => [s, Object.values(operations).filter((o) => o.surfaces.includes(s)).length])),
    refused: Object.entries(operations).filter(([, o]) => o.refused).map(([id, o]) => `${id}: ${o.refused}`),
    options: { sent: Object.keys(options).length, understood: Object.values(options).filter((n) => n === Object.keys(surfaces).length).length,
      blocked: Object.entries(options).filter(([, n]) => typeof n === 'string').map(([name, why]) => `--${name}: ${why.replace('blocked: ', '')}`) },
    ...Object.fromEntries(measured.map((name) => [name, read(`${name}.json`)])), examples: ran('examples'),
    'by-operation': operations, 'by-option': options,
  }, null, 2)}\n`);
}
// The types of the HTTP API for a TypeScript client.
put('docs/generated/api.d.ts', `// Generated from openapi.json by web/docs.mjs. Do not edit.\n${astToString(await openapiTS(text('docs/generated/openapi.json')))}`);
const verified = json('docs/generated/verified.json');
const bench = json('docs/generated/benchmarks.json');
const tests = json('docs/generated/tests.json');
// Nothing below can be drawn without them, so this ends here and says which to get.
const missing = absent(verified, tests, Object.keys(json('web/suites.json')));
if (missing.length) {
  missing.forEach((what) => console.error(`docs: docs/generated/${what}: run it, or commit the documents CI made, with --evidence`));
  process.exit(1);
}
const faults = [];
if (verified.contract !== matrix.fingerprint) faults.push('docs/generated/verified.json belongs to another contract: run the suites and --evidence');

// Figures ------------------------------------------------------------------------------------------

// Single quotes inside: ECharts writes this into an attribute in double quotes, and an SVG has to be XML.
const font = "system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const figures = drawn(matrix, bench, tests, json('web/suites.json'));
for (const [name, { height, head, sub, draw }] of Object.entries(figures)) {
  for (const [mode, t] of Object.entries(themes)) {
    const chart = init(null, null, { renderer: 'svg', ssr: true, width: 880, height: height + 80 });
    const option = { animation: false, backgroundColor: t.surface, textStyle: { fontFamily: font }, ...draw(t, false) };
    // On the site the page says what the figure shows; a picture has to say it itself.
    const down = (part) => [part ?? []].flat().map((p) => ({ ...p, top: p.top + 68, left: typeof p.left === 'number' ? p.left + 16 : p.left, ...(p.right === undefined ? {} : { right: p.right + 8 }) }));
    const words = { text: head, subtext: sub, left: 16, top: 12, textStyle: { color: t.ink, fontSize: 17, fontWeight: 600 }, subtextStyle: { color: t.soft, fontSize: 12.5 } };
    chart.setOption({ ...option, title: [words, ...down(option.title)], legend: down(option.legend), grid: down(option.grid) });
    // ECharts numbers its classes by how many charts it drew before; the file must not depend on it.
    const classes = new Map();
    const own = (_, n) => `c-${classes.has(n) ? classes.get(n) : classes.set(n, classes.size).get(n)}`;
    const ground = `<rect width="880" height="${height + 80}" x="0" y="0" fill="${t.surface}"></rect>`;
    const card = `<rect width="879" height="${height + 79}" x=".5" y=".5" rx="12" fill="${t.surface}" stroke="${t.line}"></rect>`;
    const svg = chart.renderToSVGString().replace(/zr\d+-cls-(\d+)/g, own).replace(/zr\d+-/g, 'c-');
    if (!svg.includes(ground)) faults.push(`docs/figures/${name}-${mode}.svg: no background to round`);
    put(`docs/figures/${name}-${mode}.svg`, `${svg.replace(ground, card)}\n`);
    chart.dispose();
  }
}

// Pictures: what the site plays live, for a page that runs no script ---------------------------------

const demo = json('docs/generated/demo.json');
const { site } = json('web/site/site-kit.json');
const reached = Object.entries(surfaces).map(([key, name]) => [key, name, matrix.operations.filter((o) => o[key]).length]);
const limits = matrix.switches.filter((w) => /^(allow|max-)/.test(w.name) && w.schema.type !== 'boolean').map((w) => `--${w.name}`);
// The cipher that orders the probes, read from masscan's C source like the site does.
globalThis.SBOX = [...text('src/crypto-blackrock.c').match(/sbox\[256\] = \{([\s\S]*?)\};/)[1].matchAll(/0x([0-9a-f]{2})/g)].map(([, byte]) => parseInt(byte, 16));
globalThis.ROUNDS = Number(text('src/main.c').match(/blackrock_rounds = (\d+);/)[1]);
const { shuffle } = await import('./site/client/order.mjs');
const head = {
  name: 'masscan', line: 'the Internet-scale port scanner, with a server in front',
  lines: ['The port scanner, with a server in front.', 'Anyone may ask. Only you decide what is scanned.'],
};
const facts = [`${matrix.operations.length} operations`, `${reached.length} surfaces`, `${matrix.options.length} options accounted for`, `${number(Object.values(tests).reduce((n, s) => n + s.tests.length, 0))} tests`];
const icon = text('web/src/icon.svg').replace(/^<svg[^>]*>|<\/svg>\s*$/g, '');
const agents = [...new Set(clients(usual, matrix.operations).map((c) => c.client.split(/,| (?:for|permissions)/)[0]))];
const wiring = {
  nodes: [
    { id: 'agents', kind: 'caller', lines: ['Agents', ...pairs(agents)] },
    { id: 'browser', kind: 'caller', lines: ['A browser', 'you, or its own agent'] },
    { id: 'programs', kind: 'caller', lines: ['Programs', 'curl, Python, Node'] },
    { id: 'terminal', kind: 'caller', lines: ['A terminal', 'you, or a script'] },
    ...['mcp', 'webmcp', 'http', 'graphql', 'cli'].map((key) => reached.find(([k]) => k === key)).map(([id, name, n]) => ({ id, kind: 'surface', lines: [name, `${n} operations`] })),
    { id: 'masscand', kind: 'engine', lines: ['masscand', 'one policy, no privilege', ...pairs(limits)] },
    { id: 'masscan', kind: 'sends', lines: ['masscan', 'alone sends packets'] },
    { id: 'refused', kind: 'refused', lines: ['Refused', 'and told why'] },
    { id: 'network', kind: 'sends', lines: ['A network', 'you named'] },
  ],
  edges: [['agents', 'mcp'], ['browser', 'webmcp'], ['browser', 'http'], ['programs', 'http'], ['programs', 'graphql'], ['terminal', 'cli'],
    ...Object.keys(surfaces).map((key) => [key, 'masscand']), ['masscand', 'masscan'], ['masscand', 'refused'], ['masscan', 'network']].map(([from, to]) => ({ from, to })),
};
/** Names two to a line, so that a card stays narrow. */
function pairs(names) { return names.flatMap((n, i) => (i % 2 ? [] : [names.slice(i, i + 2).join(', ')])); }
const placed = await layout(wiring);
const sign = { head: 'Many ways in, one way out', sub: `${matrix.operations.length} operations on ${reached.length} surfaces, judged by limits only the operator sets`,
  alt: `Diagram: agents, browsers, programs and terminals reach masscand over ${reached.map(([, name]) => name).join(', ')}. It checks ${limits.join(', ')}, then refuses and says why, or hands a plan to masscan, which alone sends packets` };
const modes = (draw) => ({ dark: draw('dark'), light: draw('light') });
const pictures = {
  banner: { to: 'order/', alt: `${head.name}: ${head.line}. Behind it a field of probes in the order masscan sends them`, files: modes((mode) => banner({ order: shuffle(42 * 13, 1), icon, words: head, facts }, mode)) },
  // A terminal is dark wherever it stands; a phone gets larger letters on fewer columns.
  terminal: { to: 'claude/', alt: `${demo.title}. ${demo.about}`, files: { wide: terminal(demo), narrow: terminal(demo, { size: 26, shown: 20 }) } },
  map: { to: 'graph/', alt: sign.alt, files: modes((mode) => map(sign, placed, mode)) },
};
const when = { dark: '(prefers-color-scheme: dark)', narrow: '(max-width: 600px)' };
for (const [name, { files }] of Object.entries(pictures)) for (const [kind, svg] of Object.entries(files)) put(`docs/figures/${name}-${kind}.svg`, svg);
const picture = (name) => (from) => {
  const { to, alt, files } = pictures[name];
  const path = (kind) => relative(dirname(from), `docs/figures/${name}-${kind}.svg`);
  const [other] = Object.keys(files).filter((kind) => when[kind]);
  const [usually] = Object.keys(files).filter((kind) => !when[kind]);
  return `<p align="center">\n<a href="${site}${to}">\n<picture>\n  <source media="${when[other]}" srcset="${path(other)}">\n  <img alt="${alt}" src="${path(usually)}" width="100%">\n</picture>\n</a>\n</p>`;
};
// Pages of the site worth opening, each with the library its own source imports.
const libraries = { alpinejs: 'Alpine.js', p5: 'p5.js', cytoscape: 'Cytoscape.js', 'elkjs/lib/elk-api.js': 'ELK', 'echarts/core': 'Apache ECharts', 'highlight.js/lib/core': 'highlight.js', flowbite: 'Flowbite', 'flowbite-typography': 'Flowbite Typography' };
const live = [
  ['order/', 'Play the order of probes', 'client/probes.mjs'],
  ['graph/', 'Walk the contract', 'client/graph.mjs'],
  ['compose/', 'Compose a request', 'client/compose.mjs'],
  ['claude/', 'Replay the session', 'client/app.mjs'],
  ['tests/', 'Read the evidence', 'client/charts.mjs'],
  ['docs/', 'Read the documents', 'site.css'],
].map(([route, name, by]) => {
  const uses = Object.entries(libraries).filter(([id]) => new RegExp(`(?:from |@plugin )["']${id}(?:/plugin)?["']`).test(text(`web/site/${by}`))).map(([, library]) => library);
  if (!uses.length) faults.push(`web/site/${by} imports no library the README could name`);
  return { route, name, uses, card: `${site}og/${route.slice(0, -1)}.png` };
});

// Regions ------------------------------------------------------------------------------------------

const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const count = (uses) => matrix.options.filter((o) => uses.includes(o.use)).length;
const total = matrix.operations.length;
const themed = (file, alt) => (from) => {
  const path = (mode) => relative(dirname(from), `docs/figures/${file(mode)}`);
  return `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="${path('dark')}">\n  <img alt="${alt}" src="${path('light')}" width="100%">\n</picture>`;
};
const figure = (name) => themed((mode) => `${name}-${mode}.svg`, figures[name].alt);
const kinds = { sh: 'sh', py: 'python', mjs: 'js', rhai: 'rhai' };
const examples = readdirSync(join(root, 'examples/surfaces')).filter((f) => /^\d/.test(f)).sort();
const { load: yaml } = createRequire(import.meta.url)('js-yaml');
const features = yaml(text('web/site/features.yaml'));
const configs = clients(usual, matrix.operations);
for (const c of configs) put(`examples/clients/${c.name}`, c.text);
const prompts = yaml(text('web/site/prompts.yaml'));
const fenced = (language, body) => `\`\`\`${language}\n${body.trim()}\n\`\`\``;
const effects = { read: ['reads the state of the server', 'runs'], process: ['runs masscan here and sends nothing', 'runs'], state: ['changes or deletes a job', 'asks first'], network: ['may transmit', 'asks first'] };
const says = { you: (t) => `> **You:** ${t}`, claude: (t) => `> **Claude:** ${t}`, shell: (t) => fenced('sh', t), output: (t) => fenced('text', t), call: (t) => fenced('js', t), answer: (t) => fenced('json', t) };
const scripts = readdirSync(join(root, 'examples/scripts')).filter((f) => f.endsWith('.rhai')).sort().map((file) => {
  const [title, ...about] = text(`examples/scripts/${file}`).split('\n\n')[0].split('\n').map((l) => l.replace(/^\/\/ ?/, '')).filter((l) => !l.startsWith('params: '));
  return { file, title, about: about.join(' ') };
});
const duration = (ms) => `${number(Math.round(ms / 1000))} s`;
// Nobody is quoted who was not asked. These are names of tests, and a witness that failed, was skipped
// or was renamed stops the build.
const witnesses = [
  ['lan', 'nothing outside the scope is scanned, whoever asks'],
  ['lan', 'a scan finds the ports that accept a connection, and no other'],
  ['systemd', 'it is active when it answers, under an account without any right'],
  ['systemd', 'a killed service comes back, and its scan is gone and marked'],
  ['install', 'the same command with --uninstall takes it all back'],
  ['types', 'the compiler refuses a wrong type, an unknown option and an answer that does not exist'],
];
for (const [suite, name] of witnesses) if (!tests[suite].tests.some((t) => t.name === name && t.state === 'passed')) faults.push(`README.md: ${suite} has no passed test "${name}"`);
const regions = {
  scripts: (file) => table(['Script', 'What it does'], scripts.map((s) => [`[${s.title}](${relative(dirname(file), `examples/scripts/${s.file}`)})`, s.about])),
  clients: (from) => table(['Client', 'File', 'Goes to', 'Note'], configs.map((c) => [c.client, `[${c.name}](${relative(dirname(from), `examples/clients/${c.name}`)})`, `\`${c.file}\``, c.about])),
  effects: () => table(['Effect', 'It', 'Claude Code', 'Tools'], Object.entries(effects).map(([effect, [what, then]]) => [`\`${effect}\``, what, then, matrix.operations.filter((o) => o.effect === effect).map((o) => `\`${o.mcp}\``).join(', ')])),
  session: () => demo.scenes.map((s) => `### ${s.title}\n\n${s.about}\n\n${s.steps.map((x) => says[x.who](x.text)).join('\n\n')}`).join('\n\n'),
  prompts: () => prompts.map((p) => `**${p.title}** ${p.about}\n\n${fenced('text', p.text)}`).join('\n\n'),
  wire: () => demo.wire.map(({ who, ...said }) => `${who === 'client' ? 'The client:' : 'The server:'}\n\n${fenced('json', JSON.stringify(said, null, 2))}`).join('\n\n'),
  testimony: () => witnesses.map(([suite, name]) => `> *"${name[0].toUpperCase()}${name.slice(1)}."*<br>\n> [${json('web/suites.json')[suite].name}](${site}tests/${suite}/), passed in CI`).join('\n\n'),
  'use cases': () => table(['You want to know', 'What the agent does', 'It calls', 'Packets'], prompts.map((p) => [`**${p.title}**`, p.about, p.uses.map((id) => `[\`${id}\`](${site}operations/${id}/)`).join(' '), p.sends ? 'only after your yes' : 'none'])),
  features: () => table(['Feature', 'What it gives you'], features.map((f) => [`[${f.title}](${site}features/${f.id}/)`, f.about])),
  ...Object.fromEntries(Object.keys(figures).map((name) => [`figure ${name}`, figure(name)])),
  ...Object.fromEntries(Object.entries(screens).map(([view, alt]) => [`screen ${view}`, themed((mode) => `editor-${view}-${mode}.png`, alt)])),
  ...Object.fromEntries(Object.entries(pages).map(([name, alt]) => [`screen ${name}`, themed((mode) => `${name}-${mode}.png`, alt)])),
  ...Object.fromEntries(Object.keys(pictures).map((name) => [`picture ${name}`, picture(name)])),
  live: () => `<table>\n${live.flatMap((_, i) => (i % 3 ? [] : [`<tr>\n${live.slice(i, i + 3).map((l) => `<td width="33%" valign="top"><a href="${site}${l.route}"><img src="${l.card}" alt="${l.name}" width="100%"><br><b>${l.name}</b></a><br><sub>${l.uses.join(', ')}</sub></td>`).join('\n')}\n</tr>`])).join('\n')}\n</table>`,
  coverage: (from) => {
    const rows = Object.values(verified.endpoints.operations).map(({ parameters, surfaces: s }) => ({ parameters, least: Math.min(s.http, s.mcp, s.webmcp) }));
    const sum = (key) => rows.reduce((n, r) => n + r[key], 0);
    const effects = Object.entries(verified.endpoints.effects);
    const shown = effects.filter(([, e]) => !e.only && ['http', 'mcp', 'webmcp'].every((s) => e.surfaces.includes(s)));
    const hidden = effects.filter(([, e]) => e.only).map(([name]) => `\`${name}\``);
    return table(['What', 'How much', 'Shown by'], [
    ['Names masscan\'s parser knows that are in the contract', 'all; a new one fails the build', '`masscand closure`, `rust/masscand/tests/closure.rs`'],
    ['Options a caller can set', `${count(reach['a typed option of an operation'])} of ${matrix.options.length}`, `[options.md](${relative(dirname(from), 'docs/generated/options.md')}) names the place of each`],
    ['Options that are an operation', `${count(['operation'])} of ${matrix.options.length}`, 'the same'],
    ['Options the operator or the server sets', `${count(['managed'])} of ${matrix.options.length}`, 'the same'],
    ['Options refused or without effect in masscan', `${count(['refused', 'inert'])} of ${matrix.options.length}`, 'the same, each with its reason'],
    ...Object.entries(surfaces).map(([s, name]) => [`Operations called through a running ${name}`, `${verified.operations[s]} of ${total}`, '`tests/surfaces/parity.test.mjs`']),
    [`Options sent through all ${Object.keys(surfaces).length} surfaces with one result`, `${verified.options.understood} of ${verified.options.sent}`, `the same${verified.options.blocked.length ? `; not possible on that machine: ${verified.options.blocked.join(', ')}; CI has it` : ''}`],
    ['Tools a native WebMCP browser registered', `${verified.webmcp.registered} of ${verified.webmcp.contract}`, `\`tests/web/page.test.mjs\`, Chrome ${verified.webmcp.browser.split('.')[0]}`],
    ...[['rust', '`rust/masscand/src`', 'cargo llvm-cov'], ['page', 'the server\'s page', '`tests/web/page.test.mjs`'], ['ide', 'its editor', '`tests/web/ide.test.mjs`'], ['site', 'the public site', '`tests/web/site.test.mjs`']].map(([id, what, by]) => {
      const sum = (key) => tests[id].coverage.reduce((n, f) => n + f[key], 0);
      return [`Lines of ${what} that a test ran`, `${number(sum('covered'))} of ${number(sum('lines'))}`, `${by}, ${tests[id].tests.length} tests`];
    }),
    ['Tools that did their real work in a successful call over HTTP, MCP on both transports, WebMCP, GraphQL and the command line', `${Object.values(verified.endpoints.operations).filter((o) => Object.values(o.surfaces).every((n) => n !== null)).length} of ${total}`, '`tests/lan/endpoints.test.mjs`, against the lists the running server gives'],
    ['Parameters of the OpenAPI document that did their work in a real request, over HTTP, MCP and WebMCP alike', `${sum('least')} of ${sum('parameters')}`, '`tests/lan/endpoints.test.mjs`, where a refusal is a failure'],
    ['Options of a scan whose effect was seen on the wire or in the answer', `${shown.length} of ${effects.length}${hidden.length ? `; only accepted: ${hidden.join(', ')}` : ''}`, 'the same'],
    ['Public functions of the C code that the command line reaches', `${verified.functions.reached} of ${verified.functions.public}; the others are listed with a reason`, '`tests/surfaces/functions.test.mjs`'],
    ['Examples run as written', `${verified.examples} of ${examples.length}`, '`tests/surfaces/examples.test.mjs`'],
    [`Open ports that a real scan of ${verified.lan.network} found`, `${Math.min(verified.lan.found, verified.lan.expected)} of ${verified.lan.expected}, with ${number(verified.lan.probes)} probes`, '`tests/lan/lan.test.mjs`, against ordinary TCP connections'],
    ['As a systemd service, for the machine and for a user', `installed, started, stopped during a scan, killed, restarted and removed under systemd ${verified.systemd.systemd}; ready in ${number(verified.systemd['start-ms'])} ms, stopped in ${number(verified.systemd['stop-ms'])} ms${verified.systemd['scanned-for-real'] ? '; a real scan through it' : ''}`, '`tests/service/systemd.test.mjs`'],
    ['The install command of every page, with a real build', `fetched, built, installed, used, registered with Claude Code and removed; ${duration(verified.install.ms)} on ${verified.install.cores} cores`, '`tests/service/install.test.mjs`'],
  ]);
  },
  verified: () => `Measured on ${verified.date}. Answered with a refusal, the same on every surface: ${verified.refused.map((r) => `\`${r}\``).join(', ') || 'none'}.`,
  summary: () => `**${total} operations**, each on **${Object.keys(surfaces).length} surfaces**; **${count(reach['a typed option of an operation'])}** of masscan's **${matrix.options.length} options** are typed inputs, ${count(['operation'])} became operations, ${count(['managed'])} belong to the operator, and ${count(['refused', 'inert'])} are refused or have no effect in masscan itself, each with its reason.`,
  operations: () => table(['Operation', 'HTTP', 'MCP and WebMCP tool', 'GraphQL', 'Command'], matrix.operations.map((o) => [`[\`${o.id}\`](${site}operations/${o.id}/)`, `\`${o.http}\``, `\`${o.mcp}\``, `\`${o.graphql}\``, `\`${o.cli}\``])),
  machine: () => `Measured on ${bench.measured}: ${bench.machine.cpu}, ${bench.machine.cores} cores, ${bench.machine['memory-gib']} GiB, ${bench.machine.os}, Node ${bench.versions.node}, Chrome ${bench.versions.chrome.split('.')[0]}. The machine was shared: its load average was ${bench.machine['load-before-and-after'].join(' before and ')} after, so read the figures as an upper bound.`,
  latency: () => table(['Asked through', '`system.status` p50', 'p95', '`targets.cidr` p50', 'p95'], [
    ...Object.entries(ways).map(([k, name]) => [name, ...['system.status', 'targets.cidr'].flatMap((id) => [bench.surfaces[id][k].p50, bench.surfaces[id][k].p95])]),
    ['an empty HTTP request', bench.floor.p50, bench.floor.p95, '', ''],
    ['`masscan --echo-cidr`, started by the benchmark', '', '', bench.bare.p50, bench.bare.p95],
  ]),
  captures: () => table(['Handler over its recording', 'Frames', 'MB', 'Median', 'Frames per second', 'Floor', 'Flows', 'Evicted', 'Dropped'],
    Object.entries(bench.capture).map(([name, v]) => [`${name === v.handler ? `\`${name}\`` : `${name}, \`${v.handler}\``}: ${v.note}`, number(v.frames), (v.bytes / 1e6).toFixed(1),
      `${number(v.ms.p50)} ms`, number(v['frames-per-second']), number(bench['capture-floors'][name]['frames-per-second']), number(v.flows), number(v.evicted), number(v.dropped)])),
  costs: () => table(['Operation', 'HTTP p50', 'MCP p50', 'WebMCP p50', 'GraphQL p50', 'Runs'], Object.entries(bench.operations).map(([id, v]) => [`\`${id}\`${v.refused ? `, refused: \`${v.refused}\`` : ''}`, ...['http', 'mcp', 'webmcp', 'graphql'].map((s) => v[s].p50), v.http.n])),
  scans: () => [
    `- An offline scan of ${number(bench.scan.probes)} probes at ${number(bench.scan.rate)} per second takes ${number(bench.scan.masscan.p50)} ms in masscan and ${number(bench.scan.job.p50)} ms as a job.`,
    `- A stream carried ${number(bench.stream.records)} of ${number(bench.stream.sent)} records at ${number(bench.stream['per-second'])} per second. A stand-in printed them, so this is the server's pace and not a scan's.`,
    `- The first event of that stream arrived after ${bench.stream['first-event-ms']} ms.`,
    `- The service answers ${number(bench.service.ready.p50)} ms after it was started. It ends ${number(bench.service.stop.p50)} ms after SIGTERM, and ${number(bench.service['stop-during-a-scan'].p50)} ms when a scan has to write down its place first.`,
    `- \`--check-server-config\` takes ${number(bench.service.check.p50)} ms and \`--systemd-unit\` ${number(bench.service.unit.p50)} ms.`,
    `- The install command takes ${duration(verified.install.ms)}, from \`curl\` to both programs in place: the median of ${verified.install.runs.length} builds from source on ${verified.install.cores} cores, ${verified.install.os}.`,
    `- masscand is ${(bench.size['masscand-bytes'] / 1e6).toFixed(1)} MB and held ${Math.round(bench.size['resident-bytes'] / 1e6)} MB of memory after the run; the page loads ${Math.round(bench.size['first-load-bytes'] / 1000)} KB.`,
    `- The full tool list is ${Math.round(bench.size['tools-list-bytes'] / 1000)} KB of JSON, which an agent pays for in its context.`,
  ].join('\n'),
  'example masscand.yaml': () => `\`\`\`yaml\n${text('examples/surfaces/masscand.yaml').trim()}\n\`\`\``,
  ...Object.fromEntries([...examples, 'two-steps.rhai'].map((f) => [`example ${f}`, () => {
    const kind = kinds[f.split('.').pop()];
    return `\`\`\`${kind}\n${text(`examples/${kind === 'rhai' ? 'scripts' : 'surfaces'}/${f}`).replace(/^#!.*\n/, '').trim()}\n\`\`\``;
  }])),
};
const documents = ['README.md', ...readdirSync(join(root, 'docs/surfaces')).map((f) => `docs/surfaces/${f}`), 'examples/surfaces/README.md', 'examples/scripts/README.md', 'examples/clients/README.md'];
/** The front matter of a document: what it is, which features it explains and what it mentions. */
function headed(path, content) {
  const { title, first, body } = document(content);
  const name = path.match(/(\w+)\.md$/)[1];
  const list = (key, names) => (names.length ? [`${key}: [${names.join(', ')}]`] : []);
  const head = [`title: ${JSON.stringify(title)}`, `description: ${JSON.stringify(plain(first))}`,
    ...list('features', features.filter((f) => f.documents?.includes(name)).map((f) => f.id)),
    ...list('operations', matrix.operations.filter((o) => new RegExp(`[^\\w.]${o.id.replace('.', '\\.')}[^\\w.]`).test(body)).map((o) => o.id))];
  return `---\n# Derived by web/docs.mjs from this text and web/site/features.yaml.\n${head.join('\n')}\n---\n\n# ${title}\n${body}`;
}
const used = new Set();
for (const path of documents) {
  const now = text(path);
  const fresh = now.replace(/<!-- begin (.+?) -->\n[\s\S]*?<!-- end \1 -->/g, (_, name) => {
    if (!regions[name]) { faults.push(`${path}: no region "${name}"`); return _; }
    used.add(name);
    return `<!-- begin ${name} -->\n${regions[name](path)}\n<!-- end ${name} -->`;
  });
  const whole = path.startsWith('docs/surfaces/') ? headed(path, fresh) : fresh;
  put(path, whole);
  // Every local link leads to a file, and every anchor to a heading of it.
  for (const [, target] of fresh.replace(/```[\s\S]*?```/g, '').matchAll(/\]\((?!https?:|mailto:)([^)\s]+)\)/g)) {
    const [file, anchor] = target.split('#');
    const to = file ? join(root, dirname(path), file) : join(root, path);
    const slugs = () => [...readFileSync(to, 'utf8').matchAll(/^#+ (.+)$/gm)].map(([, h]) => h.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-'));
    if (!existsSync(to) || (anchor && !slugs().includes(anchor))) faults.push(`${path}: dead link ${target}`);
  }
}
const sources = () => Object.fromEntries(['rust/masscand/tests', 'tests/surfaces', 'tests/web'].flatMap((dir) => readdirSync(join(root, dir)).filter((f) => /\.(rs|test\.mjs)$/.test(f)).map((f) => [`${dir}/${f}`, text(`${dir}/${f}`)])));
// Nothing the contract names may lack a surface, an example, a test, a benchmark or its reason.
const found = { matrix, verified, bench, openapi: json('docs/generated/openapi.json'), mcp: json('docs/generated/mcp-tools.json'), webmcp: json('docs/generated/webmcp.json'), graphql: text('docs/generated/schema.graphql'), reference: text('docs/generated/operations.md'),
  named: naming(sources(), matrix), pages: new Set(matrix.operations.map((o) => `operations/${o.id}/`)) };
faults.push(...gaps(existing(found)));
for (const name of Object.keys(regions)) if (!used.has(name)) faults.push(`region "${name}" is shown nowhere`);

console.log(`docs: ${stale.length ? stale.join(', ') : 'nothing'} ${check ? 'stale' : 'written'}`);
faults.forEach((f) => console.error(`docs: ${f}`));
if (faults.length || (check && stale.length)) process.exit(1);
