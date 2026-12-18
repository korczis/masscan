// Every page of the site, from the data. This is the only list of routes: the navigation, search,
// sitemap and llms.txt all come from it. An operation, option, switch, example, document or test
// suite that appears in the data has a page the next time the site is built.
import { columns, gaps } from '../existence.mjs';
import { number, reach, surfaces } from '../figures.mjs';
import { examples } from '../src/webmcp.js';
import { a, badge, card, chart, code, css, esc, figure, markdown, mono, page, properties, repository, table, type } from './html.mjs';

const server = 'http://127.0.0.1:8080';
const roles = { surface: 'on the command line, or in the settings file', setting: 'on the command line, or in the settings file', start: 'on the command line only' };
const states = { passed: 'good', failed: 'bad', skipped: 'none' };
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (items) => `<ul class="flex flex-wrap gap-x-5 gap-y-1">${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const percent = (covered, lines) => (lines ? `${Math.floor((covered / lines) * 1000) / 10} %` : 'no lines');
const bar = (covered, lines) => `<span class="block h-2 w-40 rounded-full bg-neutral-tertiary"><span class="block h-2 rounded-full bg-brand" style="width:${lines ? (covered / lines) * 100 : 100}%"></span></span>`;
const tiles = (facts) => `<dl class="grid grid-cols-2 gap-4 lg:grid-cols-4">${facts.map(([value, name, href]) => `<div class="${css.card} flex flex-col-reverse justify-end"><dt class="text-base text-body">${href ? a(href, name, 'row') : name}</dt><dd class="text-3xl font-extrabold tracking-tight text-heading">${value}</dd></div>`).join('')}</dl>`;

export function routes(d) {
  const { matrix, webmcp, verified, suites, bench, figures, documents, samples } = d;
  const tool = new Map(webmcp.tools.map((t) => [t.route.id, t]));
  const operation = new Map(matrix.operations.map((o) => [o.id, o]));
  const option = new Map(matrix.options.map((o) => [o.name, o]));
  const toOperation = (root, id) => a(`${root}operations/${id}/`, mono(id), 'row');
  const toOption = (root) => (name) => (option.has(name) ? a(`${root}options/${name}/`, mono(name)) : mono(name));
  const files = new Map([...documents.map((doc) => [doc.path, `docs/${doc.name}/`]), ...samples.map((s) => [s.path, `examples/${s.name}/`]),
    ['docs/surfaces/README.md', 'docs/'], ['examples/surfaces/README.md', 'examples/'], ['docs/generated/operations.md', 'operations/'], ['docs/generated/options.md', 'options/'], ['docs/generated/switches.md', 'switches/'],
    ...Object.entries(d.data).map(([name]) => [`docs/generated/${name}`, `data/${name}`])]);
  const written = (root, { path, text }) => markdown(text, { path, root, routes: files, operations: operation, figures });
  const calls = (t, input) => examples(t, input, server).map(([name, language, text]) => `<h3 class="${css.h3}">${name}</h3>${code(text, language)}`).join('\n');
  const tests = suites.flatMap((s) => s.tests);
  const count = (state, of = tests) => of.filter((t) => t.state === state).length;
  const covered = suites.flatMap((s) => s.coverage ?? []);
  const lines = covered.reduce((n, f) => n + f.lines, 0);
  const ran = covered.reduce((n, f) => n + f.covered, 0);
  const settable = matrix.options.filter((o) => reach['a typed option of an operation'].includes(o.use));
  const pages = [];
  const add = (p) => pages.push(p);

  add({
    route: '', title: 'masscan, derived: HTTP, MCP, WebMCP, GraphQL', lead: d.config.description, html: (root) => `
<section class="py-6 lg:py-12"><h1 class="mb-5 max-w-4xl text-4xl font-extrabold tracking-tight text-heading md:text-6xl">The Internet-scale port scanner, for programs and agents</h1>
<p class="mb-8 max-w-2xl text-xl text-body">This fork of masscan gives every function of the command line a typed HTTP API, MCP and WebMCP tools, GraphQL and a web page. One contract describes them; every surface is derived from it.</p>
<div class="flex flex-col gap-3 sm:flex-row">${a(`${root}docs/install/`, 'Install it', 'primary')}${a(`${root}docs/fork/`, 'What the fork changes', 'button')}${a(`${root}examples/`, 'Seven examples', 'button')}</div></section>
${tiles([[matrix.operations.length, 'operations on every surface', `${root}operations/`], [`${settable.length} of ${matrix.options.length}`, 'options of masscan are typed inputs', `${root}options/`], [`${count('passed')} of ${tests.length}`, 'tests passed', `${root}tests/`], [percent(ran, lines), 'of lines run by a test', `${root}coverage/`]])}
<h2 class="${css.h2}">Start</h2>${code('git clone https://github.com/korczis/masscan && cd masscan\nmake -j4 && make surfaces\nbin/masscan --api --mcp --webmcp   # then open http://127.0.0.1:8080', 'sh')}
<p class="max-w-3xl text-base leading-7">Nothing is transmitted until the operator names a network with ${mono('--allow')}. Scan only networks you are authorised to scan.</p>
<h2 class="${css.h2}">Where to go</h2><div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">${[
    ['You write a program', 'HTTP with OpenAPI, or GraphQL. Plan a scan, start it, follow its events.', [['swagger/', 'Swagger UI'], ['graphiql/', 'GraphiQL'], ['examples/05-stream/', 'A streamed scan']]],
    ['You run an agent', 'An MCP server over HTTP or standard streams, with typed tools and live progress.', [['examples/06-mcp/', 'An MCP client'], ['docs/integrate/', 'Set it up']]],
    ['You work in a browser', 'A web page that offers the same tools to the browser itself, through WebMCP.', [['examples/07-webmcp/', 'WebMCP'], ['docs/integrate/', 'Set it up']]],
    ['You operate the server', 'A scope, a rate and a budget that no request can change.', [['docs/service/', 'Run it as a service'], ['docs/operate/', 'Operate it'], ['switches/', 'Every switch']]],
    ['You know masscan', 'It scans as it did, with old defects repaired. See where each option went, and why its order looks random.', [['options/', 'Every option'], ['order/', 'The order of probes']]],
    ['You want proof', 'Each test, the lines it ran, and what each surface costs.', [['tests/', 'Test results'], ['matrix/', 'What exists where'], ['docs/verification/', 'What it costs']]],
  ].map(([name, text, links]) => card(name, `<p class="mb-3">${text}</p>${list(links.map(([to, label]) => a(root + to, label, 'row')))}`)).join('\n')}</div>
${chart('options', figures.options, root)}`,
  });

  add({
    route: 'operations/', title: 'Operations', lead: `${matrix.operations.length} operations, each reachable over HTTP, MCP, WebMCP, GraphQL and the command line.`,
    html: (root) => table('Operations', ['Operation', 'What it does', 'HTTP', 'MCP and WebMCP tool', 'GraphQL', 'Effect'], matrix.operations.map((o) => [toOperation(root, o.id), esc(o.summary), mono(o.http), mono(o.mcp), mono(o.graphql), badge(o.effect, o.effect === 'network' ? 'bad' : 'none')]), true),
  });
  matrix.operations.forEach((o, i) => {
    const t = tool.get(o.id);
    const seen = verified['by-operation'][o.id];
    const cost = bench.operations[o.id];
    const [input] = t.inputSchema.examples;
    add({
      route: `operations/${o.id}/`, title: o.title, lead: o.summary, trail: [['operations/', 'Operations']], html: (root) => `
${table('Names', ['Surface', 'Name'], [['Operation', mono(o.id)], ['HTTP', mono(o.http)], ['MCP and WebMCP tool', mono(o.mcp)], ['GraphQL', mono(o.graphql)], ['Command', mono(o.cli)], ...(o.resource ? [['MCP resource', mono(o.resource)]] : []),
    ['Effect', `${badge(o.effect)} ${{ read: 'answers from the server’s own state', process: 'runs masscan here and transmits nothing', state: 'changes the server’s jobs', network: 'may transmit, within what the operator allows' }[o.effect]}`], ['Answers', { sync: 'when it is done', job: 'at once, with a job to follow', stream: 'event by event, then with the result' }[o.mode]]])}
<h2 class="${css.h2}" id="call">Call it</h2><p class="max-w-3xl">The same call on every surface. ${a(`${root}swagger/#/default/${o.id}`, 'Read it in Swagger UI')} or ${a(`${root}graphiql/#query=${encodeURIComponent(t.route.graphql.query)}`, 'in GraphiQL')}.</p>${calls(t, input)}
<h2 class="${css.h2}" id="input">Input</h2>${properties(t.inputSchema).length ? table('Input', ['Name', 'Type', 'Meaning', 'Default'], properties(t.inputSchema, toOption(root)), properties(t.inputSchema).length > 12) : '<p>None.</p>'}
<h2 class="${css.h2}" id="answer">Answer</h2>${seen?.answer === undefined ? '' : `<p class="max-w-3xl">${seen.refused ? `Refused with ${mono(seen.refused)} by the server of the test, which allows no network. The same on every surface.` : 'What the test below received, the same on every surface.'}${seen.cut ? ' Long lists are cut to three entries.' : ''}</p>${code(JSON.stringify(seen.answer, null, 2), 'json')}`}${table('Answer', ['Name', 'Type', 'Meaning', ''], properties(t.outputSchema))}
<h2 class="${css.h2}" id="proof">Tests</h2><p class="max-w-3xl">One call with the same input on ${seen.surfaces.map((s) => surfaces[s]).join(', ')} gives one answer, which ${a(`${root}tests/parity/`, 'the parity test')} checks. These tests name the operation as well, and ${a(`${root}coverage/`, 'every line of its handler')} is run by one of them.</p>
${table('Tests of this operation', ['Test', 'Source'], d.named[o.id].map((x) => [esc(x.name), a(`${repository}/blob/master/${x.file}#L${x.line}`, esc(`${x.file.split('/').pop()}:${x.line}`))]))}
<h2 class="${css.h2}" id="cost">Benchmark</h2><p class="max-w-3xl">Milliseconds over loopback on ${esc(bench.measured)}, ${cost.http.n} runs on each surface.${cost.refused ? ` The server of the benchmark allows no network, so this is the time of the refusal ${mono(cost.refused)}.` : ''}</p>
${table('Benchmark', ['Surface', 'Median', '95th percentile', 'Longest'], ['http', 'mcp', 'webmcp', 'graphql'].map((s) => [surfaces[s], cost[s].p50, cost[s].p95, cost[s].max]))}
<nav class="mt-10 flex flex-wrap justify-between gap-4" aria-label="Operations">${i ? a(`../${matrix.operations[i - 1].id}/`, `← ${esc(matrix.operations[i - 1].title)}`, 'row') : '<span></span>'}${i + 1 < matrix.operations.length ? a(`../${matrix.operations[i + 1].id}/`, `${esc(matrix.operations[i + 1].title)} →`, 'row') : ''}</nav>`,
    });
  });

  const uses = { input: 'typed input', content: 'typed input, the content of a file', artifact: 'typed input, kept as a file of the job', operation: 'an operation of its own', managed: 'set by the operator or the server', refused: 'refused by masscan itself', inert: 'accepted by masscan without effect' };
  add({
    route: 'options/', title: 'Options', lead: `Every one of the ${matrix.options.length} options masscan's command line and configuration file know, and where it went.`,
    html: (root) => `${chart('options', figures.options, root)}${table('Options', ['Option', 'Also', 'Reached as', 'Meaning'], matrix.options.map((o) => [a(`${root}options/${o.name}/`, mono(o.name), 'row'), [...(o.aliases ?? []), ...(o.short ?? [])].map(mono).join(' '), uses[o.use], esc(o.summary ?? o.reason ?? operation.get(o.operation).summary)]), true)}`,
  });
  const echo = tool.get('config.echo');
  for (const o of matrix.options) {
    const set = settable.includes(o);
    const target = operation.get(o.operation);
    const input = { range: ['10.0.0.0/30'], [o.name]: o.example };
    add({
      route: `options/${o.name}/`, title: `Option ${o.name}`, lead: sentence(o.summary ?? o.reason ?? `An operation of its own here: ${target.title.toLowerCase()}.`), trail: [['options/', 'Options']], html: (root) => `
${table('Facts', ['Fact', 'Value'], [['Names', [o.name, ...(o.aliases ?? [])].map((n) => mono(`--${n}`)).concat((o.short ?? []).map(mono)).join(' ')], ['Reached as', uses[o.use]], ['Group', `${esc(o.group)}: ${matrix.options.filter((x) => x.group === o.group && x !== o).map((x) => a(`${root}options/${x.name}/`, esc(x.name))).join(', ')}`],
    ...(target ? [['Operation', toOperation(root, target.id)]] : []), ...(o.reason ? [['Why', esc(o.reason)]] : []), ...(o.requires ? [['Needs', esc(o.requires)]] : []), ...(o.secret ? [['Secret', 'never shown again by any surface']] : []),
    ...(set ? [['Type', type(o.schema)], ['Taken by', matrix.operations.filter((x) => tool.get(x.id).inputSchema.properties?.[o.name]).map((x) => a(`${root}operations/${x.id}/`, mono(x.id))).join(' ')], ['Understood the same by', `${verified['by-option'][o.name]} surfaces in ${a(`${root}tests/parity/`, 'the parity test')}`]] : [])])}
${set ? `<h2 class="${css.h2}" id="call">Set it</h2><p class="max-w-3xl">${toOperation(root, 'config.echo')} says what masscan understood and transmits nothing.</p>${calls(echo, input)}` : ''}`,
    });
  }

  add({
    route: 'switches/', title: 'Switches of the server', lead: 'What only the operator sets when the server starts. A caller can be refused by a switch and can never change one.',
    html: (root) => table('Switches', ['Switch', 'Meaning', 'Default', 'Said'], matrix.switches.map((s) => [a(`${root}switches/${s.name}/`, mono(`--${s.name}`), 'row'), esc(s.summary), s.default ? mono(s.default) : '', roles[s.role]])),
  });
  for (const s of matrix.switches) {
    const given = `--${s.name}${s.value ? `=${s.default ?? s.value}` : ''}`;
    const shown = s.name === 'mcp-transport' ? 'bin/masscan --mcp --mcp-transport=stdio' : s.role === 'surface' ? `bin/masscan ${given}` : `bin/masscan --api --mcp --webmcp ${given}`;
    add({ route: `switches/${s.name}/`, title: `Switch --${s.name}`, lead: s.summary, trail: [['switches/', 'Switches']], html: (root) => `${code(shown, 'sh')}${table('Facts', ['Fact', 'Value'], [['Takes', s.value ? mono(s.value) : 'nothing'], ['Default', s.default ? mono(s.default) : 'none'], ['More than once', s.repeat ? 'yes' : 'no'], ['Said', roles[s.role]]])}<p class="mt-6">${a(`${root}docs/${s.role === 'setting' ? 'operate' : 'service'}/`, s.role === 'setting' ? 'Operate the server' : 'Run it as a service', 'row')}</p>` });
  }

  add({
    route: 'examples/', title: 'Examples', lead: `${samples.length} examples, from one synchronous request to a streamed scan. A test runs each one as it stands.`,
    html: (root) => `<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">${samples.map((s) => card(a(`${root}examples/${s.name}/`, esc(s.title), 'row'), `<p>${sentence(esc(s.waits))}.</p>`)).join('\n')}</div>`,
  });
  for (const s of samples) add({ route: `examples/${s.name}/`, title: s.title, lead: `${sentence(s.waits)}. The file ${s.path} as a test runs it.`, trail: [['examples/', 'Examples']], html: (root) => `${s.about ? written(root, { path: 'docs/surfaces/integrate.md', text: s.about }) : ''}${code(s.text, s.language)}<p>${a(`${repository}/blob/master/${s.path}`, 'The file on GitHub', 'row')}</p>` });

  add({ route: 'docs/', title: 'Documents', lead: 'How to install, operate and integrate the server, what the fork changes, and what is verified.', html: (root) => `<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">${documents.map((doc) => card(a(`${root}docs/${doc.name}/`, esc(doc.title), 'row'), `<p>${esc(doc.lead)}</p>`)).join('\n')}</div>${written(root, d.overview)}` });
  for (const doc of documents) add({ route: `docs/${doc.name}/`, title: doc.title, lead: doc.lead, trail: [['docs/', 'Docs']], html: (root) => written(root, doc) });

  const names = { swagger: ['Swagger UI', 'Every HTTP operation with its types, limits and an example, from the OpenAPI document of the server.'], graphiql: ['GraphiQL', 'The GraphQL schema with its documentation and an editor that completes and checks queries.'] };
  for (const [id, [title, lead]] of Object.entries(names)) add({ route: `${id}/`, title, lead, wide: true, html: () => `<p class="mb-4 max-w-3xl">This page has no server behind it, so nothing is sent. ${mono(`masscand`)} serves the same at ${mono(`/${id}`)}, where it works.</p><div id="tool" data-tool="${id}" class="min-h-[70vh]${id === 'graphiql' ? ' h-[70vh]' : ''} rounded-base border border-default">Loading</div>` });

  add({
    route: 'graph/', title: 'The contract as a graph', lead: 'Which surface leads to which operation, what each may do, and what it answers.', wide: true, html: (root) => `${figure({
      id: 'contract', component: 'graph', name: 'From a surface to an answer', about: 'Choose a card to follow its edges. Ctrl or Cmd with the wheel, or two fingers, zoom; a drag moves the drawing. A narrow screen leaves the answers to the table below.',
      controls: `<label class="block"><span class="mb-1 block text-base font-medium text-heading">Operations</span><select x-model="group" class="${css.field}">${[...new Set(matrix.operations.map((o) => o.id.split('.')[0]))].map((g) => `<option>${g}</option>`).join('')}</select></label><button type="button" class="${css.button}" @click="zoom(0.8)" aria-label="Zoom out">−</button><button type="button" class="${css.button}" @click="zoom(1.25)" aria-label="Zoom in">+</button><button type="button" class="${css.button}" @click="fit()">Fit</button>`,
      inner: '<div x-ref="box" tabindex="0" role="application" aria-label="The contract as a graph; its text version is below" @keydown="key($event)" @wheel="wheel($event)" @pointerdown="drag($event)" @pointermove="drag($event)" @pointerup="drag($event)" @touchstart="touch($event)" @touchmove="touch($event)" @touchend="touch($event)" class="h-96 w-full cursor-grab touch-pan-y overflow-hidden rounded-base border border-default bg-neutral-primary-soft focus:outline-none focus:ring-4 focus:ring-brand-medium" :class="full && \'min-h-0 flex-1 touch-none\'"></div>',
      under: `<p class="mt-3 flex min-h-11 flex-wrap items-center gap-3" aria-live="polite"><template x-if="chosen"><span><strong class="text-heading" x-text="chosen.label"></strong> <span x-text="chosen.about"></span> <a :href="root + chosen.href" class="${css.link}">Open its page</a></span></template></p>`,
    })}<h2 class="${css.h2}">Text version</h2>${table('The graph', ['Operation', 'Reached through', 'Effect', 'Answers'], matrix.operations.map((o) => [toOperation(root, o.id), Object.values(surfaces).join(', '), o.effect, mono(d.answers[o.id])]), true)}`,
  });

  const slider = (name, label, min, max) => `<label class="block"><span class="mb-1 block text-base font-medium text-heading">${label}: <span x-text="${name}"></span></span><input type="range" min="${min}" max="${max}" x-model.number="${name}" class="h-11 w-full min-w-32 accent-brand"></label>`;
  add({
    route: 'order/', title: 'The order of probes', lead: 'masscan visits every address and port once, in an order that looks random and is computed, not stored. This page computes the same order.', html: (root) => `${figure({
      id: 'probes', component: 'order', name: 'One square is one port of one address', about: 'A column is an address, a row a port. Squares fade with age.',
      inner: '<canvas x-ref="alt" class="hidden"></canvas><div x-ref="box" role="img" aria-label="A grid of addresses and ports; the squares light up in the order masscan sends its probes" class="w-full overflow-hidden rounded-base border border-default" :class="full && \'min-h-0 flex-1\'"></div>',
      under: `<p class="my-3 text-base text-heading" aria-live="off" x-text="says"></p><div class="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">${slider('bits', 'Addresses, as a power of two', 1, 8)}${slider('ports', 'Ports', 1, 32)}${slider('speed', 'Probes per second', 1, 400)}<label class="block"><span class="mb-1 block text-base font-medium text-heading">Seed</span><input type="number" min="0" max="999999999" x-model.number="seed" class="${css.field}"></label></div>
<div class="mt-4 flex flex-wrap gap-3"><button type="button" class="${css.primary}" @click="playing = !playing" x-text="playing ? 'Pause' : 'Play'">Play</button><button type="button" class="${css.button}" @click="step()">One probe</button><button type="button" class="${css.button}" @click="again()">Start again</button><label class="inline-flex min-h-11 items-center gap-2"><input type="checkbox" x-model="plain" class="size-5 rounded-sm border border-default-medium text-brand"> In plain order instead</label></div>`,
    })}<h2 class="${css.h2}">Why it is done</h2><p class="max-w-3xl text-base leading-7">Probes that arrive in order hit one network as a burst. Spread over the whole range, each network sees a few at a time, so the scan can be fast without flooding anyone, and a scanner with no memory of what it sent can still stop, resume and share the work.</p>
<h2 class="${css.h2}">Check it against masscan</h2><p class="max-w-3xl text-base leading-7">The number of a probe goes through a small cipher, the Black-Rock permutation with ${d.rounds} rounds, and comes out as a place in the range. The table it uses is read from ${a(`${repository}/blob/master/src/crypto-blackrock.c`, 'src/crypto-blackrock.c')} when this site is built, and a test compares the result with this command:</p>${code('bin/masscan -sL 10.0.0.0/27 -p1-16 --seed 1', 'sh')}<p>${toOperation(root, 'targets.list')} answers the same through the server.</p>`,
  });

  add({
    route: 'tests/', title: 'Test results', lead: `${count('passed')} of ${tests.length} tests passed, ${count('failed')} failed and ${count('skipped')} were skipped, on ${verified.date}.`,
    html: (root) => table('Suites', ['Suite', 'What it proves', 'Passed', 'Failed', 'Skipped'], suites.map((s) => [a(`${root}tests/${s.id}/`, esc(s.name), 'row'), esc(s.proves), ...['passed', 'failed', 'skipped'].map((state) => String(count(state, s.tests)))])),
  });
  for (const s of suites) {
    add({
      route: `tests/${s.id}/`, title: s.name, lead: s.proves, trail: [['tests/', 'Tests']], html: () => `${code(s.run, 'sh')}${table(s.name, ['Test', 'Result', 'Time', 'Source'], s.tests.map((t) => [`${t.part ? '<span class="text-body-subtle">↳ </span>' : ''}${esc(t.name)}`, `${badge(t.state, states[t.state])}${t.why ? ` ${esc(t.why)}` : ''}`, t.ms === undefined ? '' : `${number(t.ms)} ms`, a(`${repository}/blob/master/${t.file}${t.line ? `#L${t.line}` : ''}`, esc(t.file.split('/').pop()))]), s.tests.length > 12)}`,
    });
  }
  add({
    route: 'coverage/', title: 'Coverage', lead: `${number(ran)} of ${number(lines)} lines of the fork's own code were run by a test (${percent(ran, lines)}).`,
    html: (root) => `<p class="max-w-3xl">Rust is measured with cargo llvm-cov, the scripts with Chrome's and node's own counters. The C code of masscan is not in this number; ${mono('make test')} runs masscan's own checks of it.</p>${suites.filter((s) => s.coverage).map((s) => `<h2 class="${css.h2}">${esc(s.name)}</h2>${table(`Coverage of ${s.name}`, ['File', 'Lines run', '', 'Share'], s.coverage.map((f) => [a(`${repository}/blob/master/${f.file}`, esc(f.file)), `${f.covered} of ${f.lines}`, bar(f.covered, f.lines), percent(f.covered, f.lines)]))}`).join('\n')}<p class="mt-6">${a(`${root}tests/`, 'The tests themselves', 'row')}</p>`,
  });

  add({
    route: 'matrix/', title: 'What exists where', lead: `Each operation on each surface with its documentation, example, test and page, found in the generated files and not claimed. ${gaps(d.existence).length} gaps.`,
    html: (root) => table('What exists where', ['Operation', ...Object.values(columns)], d.existence.map((row) => [toOperation(root, row.id), ...Object.keys(columns).map((c) => (row[c] ? `<span title="${esc(row[c])}">${badge(['bench', 'named'].includes(c) ? row[c] : 'yes', 'good')}</span>` : badge('missing', 'bad')))])),
  });

  add({
    route: 'data/', title: 'Machine-readable', lead: 'The generated files the documentation, the tests and this site are made from. Each has a stable address.',
    html: () => table('Files', ['File', 'What it holds', 'Size'], Object.entries(d.data).map(([name, [about, content]]) => [a(name, mono(name), 'row'), about, `${number(Math.ceil(content.length / 1024))} KB`])),
  });
  add({
    route: 'search/', title: 'Search', lead: 'Find an operation, an option, a switch, an example, a document or a test suite.',
    html: () => `<div x-data="search"><label class="mb-6 block max-w-xl"><span class="mb-1 block text-base font-medium text-heading">Search</span><input type="search" x-model="want" class="${css.field}" autofocus></label><p role="status" class="mb-4" x-text="says"></p><ul class="space-y-4"><template x-for="hit in hits" :key="hit.route"><li class="${css.card}"><a class="${css.row}" :href="root + hit.route" x-text="hit.title"></a><p x-text="hit.lead"></p></li></template></ul></div>`,
  });
  return pages.map((p) => ({ ...p, render: () => page(p, d.build) }));
}
