// Every page of the site, from the data. This is the only list of routes: the navigation, search,
// sitemap and llms.txt all come from it. An operation, option, switch, example, document or test
// suite that appears in the data has a page the next time the site is built.
import { answered, answers, columns, everywhere, gaps } from '../existence.mjs';
import { number, reach, surfaces } from '../figures.mjs';
import { connections, islands, neighbours } from './connections.mjs';
import { alone, calls as said, needs, opened, switched, usual } from './calls.mjs';
import { a, badge, card, chart, code, css, esc, markdown, mono, page, properties, quote, repository, rich, search, serving, slug, table, type } from './html.mjs';
import * as play from './play.mjs';
import { limits, masthead, unstated } from './mastheads.mjs';
import { facts, groups, proof, proved, showcase } from './showcase.mjs';
import { explained, meanings, leading, parts } from './topics.mjs';
import { definitions, feature, grid, tabs } from './ui.mjs';

const roles = { surface: 'on the command line, or in the settings file', setting: 'on the command line, or in the settings file', start: 'on the command line only' };
const states = { passed: 'good', failed: 'bad', skipped: 'none' };
const source = (t) => `${repository}/blob/master/${t.file}${t.line ? `#L${t.line}` : ''}`;
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (items) => `<ul class="flex flex-wrap gap-x-5 gap-y-1">${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const percent = (covered, lines) => (lines ? `${Math.floor((covered / lines) * 1000) / 10} %` : 'no lines');
const bar = (covered, lines) => `<span class="block h-2 w-40 rounded-full bg-neutral-tertiary"><span class="block h-2 rounded-full bg-brand" style="width:${lines ? (covered / lines) * 100 : 100}%"></span></span>`;
const part = (f) => (f.lines ? Math.floor((f.covered / f.lines) * 1000) / 10 : 100);
const tiles = (facts) => `<dl class="grid grid-cols-2 gap-4 ${facts.length === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}">${facts.map(([value, name, href]) => `<div class="${css.card} flex flex-col-reverse justify-end"><dt class="text-base text-body">${href ? a(href, name, 'stat') : `<span class="inline-flex min-h-11">${name}</span>`}</dt><dd class="mb-1 text-2xl font-extrabold tracking-tight text-heading sm:text-3xl">${value}</dd></div>`).join('')}</dl>`;

export function routes(d) {
  const { matrix, webmcp, verified, suites, bench, figures, documents, samples } = d;
  const tool = new Map(webmcp.tools.map((t) => [t.route.id, t]));
  const operation = new Map(matrix.operations.map((o) => [o.id, o]));
  const option = new Map(matrix.options.map((o) => [o.name, o]));
  const toOperation = (root, id) => a(`${root}operations/${id}/`, mono(id), 'row');
  const toOption = (root) => (name) => (option.has(name) ? a(`${root}options/${name}/`, mono(name)) : mono(name));
  const files = new Map([...documents.map((doc) => [doc.path, `docs/${doc.name}/`]), ...samples.map((s) => [s.path, `examples/${s.name}/`]),
    ['docs/surfaces/README.md', 'docs/'], ['examples/surfaces/README.md', 'examples/'], ['docs/generated/operations.md', 'operations/'], ['docs/generated/options.md', 'options/'], ['docs/generated/switches.md', 'switches/'],
    ...Object.entries(d.data).map(([name]) => [`docs/generated/${name}`, `data/${name}`]), ...suites.map((s) => [`tests/${s.id}`, `tests/${s.id}/`])]);
  // Where a document lists the features for GitHub, the site shows them as cards.
  const written = (root, { path, text, home, name }) => markdown(text.replace(/<!-- begin features -->[\s\S]*?<!-- end features -->/, '<div data-shown="features"></div>'), {
    path, home, name, root, routes: files, matrix, figures, leads: d.leads, shown: { features: `<div class="my-6 grid gap-4 md:grid-cols-2">${d.features.map((f) => feature(root, { ...f, ...facts(f, d) })).join('')}</div>` },
  });
  const calls = (t, input, first = '', more = '') => `${needs(t, input) ? `${serving('true', first ? '' : 'Then call it')}${first}` : ''}${tabs('Surface', said(t, input, usual, more).map(([name, language, text]) => [name, code(text, language)]), needs(t, input) ? '' : serving(`chosen !== '${alone}'`, 'Then call it', more))}`;
  // The same values, ready in the two tools that take them from an address.
  const ways = (root, id, input) => { const to = opened(root, id, input); return `Open it ${a(esc(to.compose), 'in the form')} or ${a(esc(to.swagger), 'in Swagger UI')}, with these values filled in.`; };
  // A question about one job needs a job first, and its example can only show the form of an id.
  const before = (root, o) => {
    const start = { range: ['10.0.0.0/30'], ports: '80', offline: true, ...(o.id === 'jobs.artifact' && { 'output-format': 'binary' }) };
    return `<p class="mt-4 max-w-3xl">It asks about one job, so start one; this one is offline and sends nothing. ${o.id === 'jobs.artifact' ? `A scan keeps ${mono('scan.binary')} when its ${toOption(root)('output-format')} is ${mono('binary')}. ` : ''}${toOperation(root, 'scan.start')} answers with the ${mono('id')} that goes in place of the example below.</p>${code(said(tool.get('scan.start'), start).find(([name]) => name === alone)[2], 'sh')}`;
  };
  const tests = suites.flatMap((s) => s.tests);
  const count = (state, of = tests) => of.filter((t) => t.state === state).length;
  const covered = suites.flatMap((s) => s.coverage ?? []);
  const lines = covered.reduce((n, f) => n + f.lines, 0);
  const ran = covered.reduce((n, f) => n + f.covered, 0);
  const settable = matrix.options.filter((o) => reach['a typed option of an operation'].includes(o.use));
  const pages = [];
  const add = (p) => pages.push(p);

  const stats = (root) => [[matrix.operations.length, 'operations on every surface', `${root}operations/`], [`${everywhere(d).length} of ${matrix.options.length}`, 'options of masscan answered on every surface', `${root}options/`], count('skipped') ? [count('passed'), `tests passed, and ${count('skipped')} skipped with the reason`, `${root}tests/`] : [`${count('passed')} of ${tests.length}`, 'tests passed', `${root}tests/`], [percent(ran, lines), 'of lines run by a test', `${root}coverage/`]];
  showcase(d, { written, tiles, list, stats }).forEach(add);
  explained(d, { written, list, feature, facts, proof, proved }).forEach(add);

  const told = (id) => d.features.filter((f) => f.operations?.includes(id));
  add({
    kind: 'operations', route: 'operations/', title: 'Operations', lead: `${matrix.operations.length} operations, each reachable over HTTP, MCP, WebMCP, GraphQL and the command line.`,
    html: (root) => `${grid('Operations', ['Operation', 'What it does', { name: 'Group', facet: true }, { name: 'Effect', facet: true }, { name: 'Answers', facet: true }, { name: 'HTTP, ms', number: true }, { name: 'MCP, ms', number: true }, { name: 'Feature', facet: true, hidden: true }], matrix.operations.map((o) => ({
      cells: [{ html: toOperation(root, o.id), value: o.id }, esc(o.summary), o.id.split('.')[0], badge(o.effect, o.effect === 'network' ? 'bad' : 'none'), { sync: 'at once', job: 'as a job', stream: 'as a stream' }[o.mode], String(bench.operations[o.id].http.p50), String(bench.operations[o.id].mcp.p50), { html: told(o.id).map((f) => a(`${root}features/${f.id}/`, esc(f.title))).join(', '), value: told(o.id)[0].title }],
      more: table(`Names of ${o.id}`, ['Surface', 'Name'], [['HTTP', mono(o.http)], ['MCP and WebMCP tool', mono(o.mcp)], ['GraphQL', mono(o.graphql)], ['Command', mono(o.cli)]]),
    })), { size: 50, file: 'masscan-operations' })}${play.maps.costs(matrix.operations.length)}<p>${a(`${root}compose/`, 'Compose a call of any operation', 'row')}</p>`,
  });
  matrix.operations.forEach((o) => {
    const t = tool.get(o.id);
    const seen = verified['by-operation'][o.id];
    const cost = bench.operations[o.id];
    const [input] = t.inputSchema.examples;
    add({
      kind: 'operation', subject: o, route: `operations/${o.id}/`, title: o.title, lead: o.summary, trail: [['operations/', 'Operations']], html: (root) => `
${table('Names', ['Surface', 'Name'], [['Operation', mono(o.id)], ['HTTP', mono(o.http)], ['MCP and WebMCP tool', mono(o.mcp)], ['GraphQL', mono(o.graphql)], ['Command', mono(o.cli)], ...(o.resource ? [['MCP resource', mono(o.resource)]] : []),
    ['Effect', `${badge(o.effect)} ${{ read: 'answers from the server’s own state', process: 'runs masscan here and transmits nothing', state: 'changes the server’s jobs', network: 'may transmit, within what the operator allows' }[o.effect]}`], ['Answers', { sync: 'when it is done', job: 'at once, with a job to follow', stream: 'event by event, then with the result' }[o.mode]]])}
<h2 class="${css.h2}" id="call">Call it</h2><p class="max-w-3xl">The same call on every surface. ${ways(root, o.id, input)} Its query stands ${a(`${root}graphiql/#query=${encodeURIComponent(t.route.graphql.query)}`, 'in GraphiQL')}.</p>${calls(t, input, input.job ? before(root, o) : '')}
<h2 class="${css.h2}" id="input">Input</h2>${properties(t.inputSchema).length ? table('Input', ['Name', 'Type', 'Meaning', 'Default'], properties(t.inputSchema, toOption(root)), properties(t.inputSchema).length > 12) : '<p>None.</p>'}
<h2 class="${css.h2}" id="answer">Answer</h2>${seen?.answer === undefined ? '' : `<p class="max-w-3xl">${seen.refused ? `Refused with ${mono(seen.refused)} by the server of the test, which allows no network. The same on every surface.` : 'What the test below received, the same on every surface.'}${seen.cut ? ' Long lists are cut to three entries.' : ''}</p>${code(JSON.stringify(seen.answer, null, 2), 'json')}`}${table('Answer', ['Name', 'Type', 'Meaning', ''], properties(t.outputSchema))}
<h2 class="${css.h2}" id="proof">Tests</h2><p class="max-w-3xl">One call with the same input on ${seen.surfaces.map((s) => surfaces[s]).join(', ')} gives one answer, which ${a(`${root}tests/parity/`, 'the parity test')} checks. These tests name the operation as well, and ${a(`${root}coverage/`, 'every line of its handler')} is run by one of them.</p>
${table('Tests of this operation', ['Test', 'Source'], d.named[o.id].map((x) => [quote(x.name), a(`${repository}/blob/master/${x.file}#L${x.line}`, quote(`${x.file.split('/').pop()}:${x.line}`))]))}
<h2 class="${css.h2}" id="cost">Benchmark</h2><p class="max-w-3xl">Milliseconds over loopback on ${esc(bench.measured)}, ${cost.http.n} runs on each surface.${cost.refused ? ` The server of the benchmark allows no network, so this is the time of the refusal ${mono(cost.refused)}.` : ''}</p>
${table('Benchmark', ['Surface', 'Median', '95th percentile', 'Longest'], ['http', 'mcp', 'webmcp', 'graphql'].map((s) => [surfaces[s], cost[s].p50, cost[s].p95, cost[s].max]))}`,
    });
  });

  const uses = { input: 'typed input', content: 'typed input, the content of a file', artifact: 'typed input, kept as a file of the job', operation: 'an operation of its own', managed: 'set by the operator or the server', refused: 'refused by masscan itself', inert: 'accepted by masscan without effect' };
  const instead = { input: 'sets it by its name, with its type checked', content: 'sends the content, because no caller names a file of the server', artifact: 'asks for it and fetches the file from the job', operation: 'calls the operation', managed: 'is told that the operator decides, and can widen nothing', refused: 'is told why; masscan itself carries out none of them', inert: 'is told that it would change nothing' };
  add({
    kind: 'options', route: 'options/', title: 'Options', lead: `Every one of the ${matrix.options.length} options masscan's command line and configuration file know, and where it went.`,
    html: (root) => `${table('Where the options went', ['Options', 'Went to', 'So a caller'], Object.entries(uses).map(([use, name]) => [String(matrix.options.filter((o) => o.use === use).length), a(`?f3=${encodeURIComponent(name)}`, name, 'row'), instead[use]]))}${grid('Options', ['Option', 'Also', { name: 'Group', facet: true }, { name: 'Reached as', facet: true }, 'Meaning', { name: 'Surfaces', number: true }, { name: 'Its operation, ms', number: true }], matrix.options.map((o) => [{ html: a(`${root}options/${o.name}/`, mono(o.name), 'row'), value: o.name }, [...(o.aliases ?? []), ...(o.short ?? [])].map(mono).join(' '), esc(o.group), uses[o.use], rich(o.summary ?? o.reason ?? operation.get(o.operation).summary), String(answered(o, verified)), String(bench.operations[answers(o)].http.p50)]), { file: 'masscan-options' })}${play.maps.options()}${play.maps.flow()}${chart('options', figures.options, root)}`,
  });
  const echo = tool.get('config.echo');
  for (const o of matrix.options) {
    const set = settable.includes(o);
    const target = operation.get(o.operation);
    const input = { range: ['10.0.0.0/30'], [o.name]: o.example };
    add({
      kind: 'option', subject: o, route: `options/${o.name}/`, title: `Option ${o.name}`, lead: sentence(o.summary ?? o.reason ?? `An operation of its own here: ${target.title.toLowerCase()}.`), trail: [['options/', 'Options']], html: (root) => `
${definitions('Facts', [['Names', [o.name, ...(o.aliases ?? [])].map((n) => mono(`--${n}`)).concat((o.short ?? []).map(mono)).join(' ')], ['Reached as', uses[o.use]], ['Group', `<span translate="no">${esc(o.group)}: ${matrix.options.filter((x) => x.group === o.group && x !== o).map((x) => a(`${root}options/${x.name}/`, esc(x.name))).join(', ')}</span>`],
    ...(target ? [['Operation', toOperation(root, target.id)]] : []), ...(o.reason ? [['Why', esc(o.reason)]] : []), ...(o.requires ? [['Needs', esc(o.requires)]] : []), ...(o.secret ? [['Secret', 'never shown again by any surface']] : []),
    ['Measured', `${bench.operations[answers(o)].http.p50} ms over HTTP, for ${toOperation(root, answers(o))}, which answers for it${bench.operations[answers(o)].refused ? `: the time of the refusal ${mono(bench.operations[answers(o)].refused)}` : ''}`],
    ...(set ? [] : [['Answered the same by', `${answered(o, verified)} surfaces in ${a(`${root}tests/parity/`, 'the parity test')}`]]),
    ...(set ? [['Type', [type(o.schema), ...limits(o.schema)].join(', ')], ['Taken by', matrix.operations.filter((x) => tool.get(x.id).inputSchema.properties?.[o.name]).map((x) => a(`${root}operations/${x.id}/`, mono(x.id))).join(' ')], ['Understood the same by', `${answered(o, verified)} surfaces in ${a(`${root}tests/parity/`, 'the parity test')}`]] : [])])}
${set ? `<h2 class="${css.h2}" id="call">Set it</h2><p class="max-w-3xl">${toOperation(root, 'config.echo')} says what masscan understood and transmits nothing. ${ways(root, 'config.echo', input)}</p>${calls(echo, input, '', o.requires && `--${o.requires}`)}` : ''}`,
    });
  }

  add({
    kind: 'switches', route: 'switches/', title: 'Switches of the server', lead: 'What only the operator sets when the server starts. A caller can be refused by a switch and can never change one.',
    html: (root) => table('Switches', ['Switch', 'Meaning', 'Default', 'Said'], matrix.switches.map((s) => [a(`${root}switches/${s.name}/`, mono(`--${s.name}`), 'row'), esc(s.summary), s.default ? mono(s.default) : '', roles[s.role]])),
  });
  for (const s of matrix.switches) {
    add({ kind: 'switch', subject: s, route: `switches/${s.name}/`, title: `Switch --${s.name}`, lead: s.summary, trail: [['switches/', 'Switches']], html: (root) => `${code(switched(s), 'sh')}${s.name === 'server-config' ? `<p>${a(`${repository}/blob/master/examples/surfaces/masscand.yaml`, 'An example of the file', 'row')}</p>` : ''}${definitions('Facts', [['Takes', s.value ? [type(s.schema), ...limits(s.schema)].join(', ') : 'nothing'], ['Default', s.default ? mono(s.default) : 'none'], ['More than once', s.repeat ? 'yes' : 'no'], ['Said', roles[s.role]]])}<p class="mt-6">${a(`${root}docs/${s.role === 'setting' ? 'operate' : 'service'}/`, s.role === 'setting' ? 'Operate the server' : 'Run it as a service', 'row')}</p>` });
  }

  // Every call the contract has an example for, in one table. Nobody lists them.
  const directory = (root) => {
    const rows = [
      ...matrix.operations.map((o) => ({ o, name: o.title, about: o.summary, of: 'an operation', to: `operations/${o.id}/`, input: tool.get(o.id).inputSchema.examples[0] })),
      ...settable.map((x) => ({ o: operation.get('config.echo'), name: `--${x.name}`, about: x.summary, of: `an option: ${x.group}`, to: `options/${x.name}/`, input: { range: ['10.0.0.0/30'], [x.name]: x.example } })),
    ];
    return `<h2 class="${css.h2}" id="calls">Every call</h2><p class="max-w-3xl leading-7">Open one with its values filled in and change them. This site sends nothing: from Swagger UI the same call opens at your own server, whose scope decides.</p>${grid('Every call', ['Example', 'What it shows', { name: 'Shows', facet: true }, { name: 'Operation', facet: true }, { name: 'Effect', facet: true }, 'Open it'], rows.map(({ o, name, about, of, to, input }) => {
      const at = opened(root, o.id, input);
      return { cells: [{ html: a(`${root}${to}`, esc(name), 'row'), value: name }, rich(about), of, { html: toOperation(root, o.id), value: o.id }, badge(o.effect, o.effect === 'network' ? 'bad' : 'none'), `${a(esc(at.compose), 'Form', 'row')} ${a(esc(at.swagger), 'Swagger UI', 'row')}`],
        more: code(JSON.stringify(input, null, 2), 'json') };
    }), { size: 25, file: 'masscan-examples' })}`;
  };
  add({
    kind: 'examples', route: 'examples/', title: 'Examples', lead: `${samples.length} programs, from one synchronous request to a streamed scan, and a call for each of ${matrix.operations.length} operations and ${settable.length} options, to open with its values filled in.`,
    html: (root) => `<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">${samples.map((s) => card(a(`${root}examples/${s.name}/`, esc(s.title), 'row'), `<p>${sentence(esc(s.waits))}.</p>`)).join('\n')}</div>${directory(root)}`,
  });
  for (const s of samples) add({ kind: 'example', subject: s, route: `examples/${s.name}/`, title: s.title, lead: `${sentence(s.waits)}. The file ${s.path} as a test runs it.`, trail: [['examples/', 'Examples']], html: (root) => `${s.about ? written(root, { path: 'docs/surfaces/integrate.md', text: s.about }) : ''}${s.text.includes(usual) ? serving('true', 'Then run the example') : ''}${code(s.text, s.language)}<p>${a(`${repository}/blob/master/${s.path}`, 'The file on GitHub', 'row')}</p>` });

  add({ kind: 'documents', route: 'docs/', title: 'Documents', lead: 'How to install, operate and integrate the server, what the fork changes, and what is verified.', html: (root) => `<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">${documents.map((doc) => card(a(`${root}docs/${doc.name}/`, esc(doc.title), 'row'), `<p>${esc(doc.lead)}</p>`)).join('\n')}</div>${written(root, d.overview)}` });
  for (const doc of documents) add({ kind: 'document', subject: doc, route: `docs/${doc.name}/`, title: doc.title, lead: doc.lead, toc: true, trail: [['docs/', 'Docs']], html: (root) => {
    const about = d.features.filter((f) => f.documents?.includes(doc.name));
    return `${written(root, { ...doc, text: doc.rest })}${about.length ? `<h2 class="${css.h2}" id="about">Features in this document</h2><div class="grid gap-4 md:grid-cols-2">${about.map((f) => feature(root, { ...f, ...facts(f, d) })).join('')}</div>` : ''}`;
  } });

  const names = { swagger: ['Swagger UI', 'Every HTTP operation with its types, limits and an example, from the OpenAPI document of the server.'], graphiql: ['GraphiQL', 'The GraphQL schema with its documentation and an editor that completes and checks queries.'] };
  for (const [id, [title, lead]] of Object.entries(names)) add({ kind: 'tool', route: `${id}/`, title, lead, wide: true, html: (root) => `<p class="mb-4 max-w-3xl">This page has no server behind it, so nothing is sent. ${mono(`masscand`)} serves the same at ${mono(`/${id}`)}, where it works.</p><p class="mb-4"><a id="own" data-at="/${id}" href="${root}docs/operate/" class="${css.row}">Open this at your own server</a></p><div id="tool" data-tool="${id}" class="min-h-[70vh]${id === 'graphiql' ? ' h-[70vh]' : ''} rounded-base border border-default">Loading</div>` });

  add({
    kind: 'simulator', route: 'graph/', title: 'The contract as a graph', lead: 'Which surface leads to which operation, what each may do, and what it answers.', wide: true, html: (root) => `${play.contract(d)}<h2 class="${css.h2}">Text version</h2>${grid('The graph', ['Operation', 'Reached through', { name: 'Effect', facet: true }, { name: 'Answers', facet: true }], matrix.operations.map((o) => [{ html: toOperation(root, o.id), value: o.id }, Object.values(surfaces).join(', '), o.effect, mono(d.answers[o.id])]), { size: 50, file: 'masscan-contract' })}`,
  });

  add({
    kind: 'simulator', route: 'order/', title: 'The order of probes', lead: 'masscan visits every address and port once, in an order that looks random and is computed, not stored. This page computes the same order.', html: (root) => `${play.order()}<h2 class="${css.h2}">Why it is done</h2><p class="max-w-3xl text-base leading-7">Probes that arrive in order hit one network as a burst. Spread over the whole range, each network sees a few at a time, so the scan can be fast without flooding anyone, and a scanner with no memory of what it sent can still stop, resume and share the work.</p>
<h2 class="${css.h2}">Check it against masscan</h2><p class="max-w-3xl text-base leading-7">The number of a probe goes through a small cipher, the Black-Rock permutation with ${d.rounds} rounds, and comes out as a place in the range. The table it uses is read from ${a(`${repository}/blob/master/src/crypto-blackrock.c`, 'src/crypto-blackrock.c')} when this site is built, and a test compares the result with this command:</p>${code('masscan -sL 10.0.0.0/27 -p1-16 --seed 1', 'sh')}<p>${toOperation(root, 'targets.list')} answers the same through the server.</p>`,
  });

  const claims = d.features.flatMap((f) => f.points.map(([name, ...words]) => ({ f, name, words: sentence(words.join(', ')), by: f.proofs[name].map((t) => proof(t, d)) })));
  add({
    kind: 'claims', route: 'claims/', title: 'What we claim, and what proves it', lead: `${claims.length} claims of the feature pages, each with the tests that prove it and what they did on ${verified.date}. The site is not built when one has no test, or when its test did not pass.`,
    html: (root) => `<p class="max-w-3xl leading-7">A result leads to the row of its test, and from there to its source. The command above each suite runs it again on your machine.</p>${grid('Every claim', ['Claim', { name: 'Feature', facet: true }, 'Proved by', { name: 'Suite', facet: true }], claims.map(({ f, name, words, by }) => [{ html: `<a href="${root}claims/${f.id}-${slug(name)}/" class="${css.row}">${esc(name)}</a><span class="block font-normal text-body">${esc(words)}</span>`, value: `${name}: ${words}` }, a(`${root}features/${f.id}/`, esc(f.title)), { html: by.map((p) => proved(root, p)).join(''), value: by.map((p) => p.title).join('; ') }, [...new Set(by.map((p) => p.suite.name))].join(', ')]), { size: 50, file: 'masscan-claims' })}${list([a(`${root}tests/`, 'Every test', 'row'), a(`${root}coverage/`, 'Every file, with the lines a test ran', 'row')])}`,
  });
  add({
    kind: 'results', route: 'tests/', title: 'Test results', lead: `${count('passed')} of ${tests.length} tests passed, ${count('failed')} failed and ${count('skipped')} were skipped, on ${verified.date}.`,
    html: (root) => `${tiles([[count('passed'), 'tests passed', `${root}tests/?filter=passed`], [count('skipped'), 'were skipped, with the reason', `${root}tests/?filter=skipped`], [percent(ran, lines), 'of lines run by a test', `${root}coverage/`], [`${matrix.operations.length} × ${Object.keys(surfaces).length}`, 'operations on surfaces compared', `${root}matrix/`], [claims.length, 'claims, each with its test', `${root}claims/`]])}
<h2 class="${css.h2}" id="suites">Suites</h2><div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">${suites.map((s) => card(a(`${root}tests/${s.id}/`, esc(s.name), 'row'), `<p class="mb-4">${esc(s.proves)}</p><div class="mb-2 flex h-2.5 w-full overflow-hidden rounded-full bg-neutral-quaternary" aria-hidden="true"><span class="bg-success" style="width:${(count('passed', s.tests) / s.tests.length) * 100}%"></span></div><p class="font-medium text-heading">${count('passed', s.tests)} of ${s.tests.length} passed${count('skipped', s.tests) ? '; the others were skipped' : ''}${s.coverage ? `, ${percent(s.coverage.reduce((n, f) => n + f.covered, 0), s.coverage.reduce((n, f) => n + f.lines, 0))} of lines` : ''}</p>`)).join('')}</div>
<h2 class="${css.h2}" id="all">Every test</h2>${grid('Every test', ['Test', { name: 'Suite', facet: true }, { name: 'Result', facet: true }, { name: 'Time, ms', number: true }, { name: 'File', facet: true }], suites.flatMap((s) => s.tests.map((t) => [quote(t.name), a(`${root}tests/${s.id}/`, esc(s.name)), badge(t.state, states[t.state]), String(t.ms ?? ''), a(source(t), quote(t.file.split('/').pop()))])), { file: 'masscan-tests' })}${play.maps.coverage()}`,
  });
  // What a suite is for: the features whose claims it proves and the operations its tests name.
  const shows = (root, s) => {
    const proves = d.features.filter((f) => Object.values(f.proofs).flat().some((name) => name.startsWith(`${s.id}: `)));
    const calls = matrix.operations.filter((o) => d.named[o.id].some((t) => t.file.endsWith(`/${s.id}.test.mjs`)));
    const rows = [['Proves claims of', proves.map((f) => a(`${root}features/${f.id}/`, esc(f.title), 'row'))], ['Names the operations', calls.map((o) => a(`${root}operations/${o.id}/`, mono(o.id), 'row'))]].filter(([, all]) => all.length);
    return rows.length ? definitions('What it is for', rows.map(([name, all]) => [name, list(all)])) : '';
  };
  for (const s of suites) {
    add({
      kind: 'suite', subject: s, route: `tests/${s.id}/`, title: s.name, lead: s.proves, trail: [['tests/', 'Tests']], html: (root) => `${code(s.run, 'sh')}${shows(root, s)}${grid(s.name, ['Test', { name: 'Result', facet: true }, { name: 'Time, ms', number: true }, { name: 'Source', facet: true }], s.tests.map((t) => [{ html: `${t.part ? '<span class="text-body-subtle">↳ </span>' : ''}${quote(t.name)}`, value: t.name }, { html: `${badge(t.state, states[t.state])}${t.why ? ` ${quote(t.why)}` : ''}`, value: t.state }, String(t.ms ?? ''), a(source(t), quote(t.file.split('/').pop()))]), { size: 50, file: `masscan-tests-${s.id}` })}`,
    });
  }
  add({
    kind: 'coverage', route: 'coverage/', title: 'Coverage', lead: `${number(ran)} of ${number(lines)} lines of the fork's own code were run by a test (${percent(ran, lines)}).`,
    html: (root) => `<p class="max-w-3xl">Rust is measured with cargo llvm-cov, the scripts with Chrome's and node's own counters. The C code of masscan is not in this number; ${mono('make test')} runs masscan's own checks of it.</p>${play.maps.coverage()}${grid('Coverage of every file', ['File', { name: 'Suite', facet: true }, { name: 'Lines', number: true }, { name: 'Not run', number: true }, { name: 'Share, %', number: true }], suites.filter((s) => s.coverage).flatMap((s) => s.coverage.map((f) => [a(`${repository}/blob/master/${f.file}`, quote(f.file)), esc(s.name), String(f.lines), String(f.lines - f.covered), { html: `<span class="inline-flex items-center gap-3">${bar(f.covered, f.lines)}<span class="w-10 text-right tabular-nums">${part(f)}</span></span>`, value: String(part(f)) }])), { size: 50, file: 'masscan-coverage' })}<p class="mt-6">${a(`${root}tests/`, 'The tests themselves', 'row')}</p>`,
  });

  add({
    kind: 'matrix', route: 'matrix/', title: 'What exists where', lead: `Each operation on each surface with its documentation, example, test and page, found in the generated files and not claimed. ${gaps(d.existence).length} gaps.`,
    html: (root) => table('What exists where', ['Operation', ...Object.values(columns)], d.existence.map((row) => [toOperation(root, row.id), ...Object.keys(columns).map((c) => (row[c] ? `<span class="font-medium text-fg-success-strong" title="${esc(row[c])}">${['bench', 'named'].includes(c) ? row[c] : 'yes'}</span>` : badge('missing', 'bad')))])),
  });

  add({
    kind: 'data', route: 'data/', title: 'Machine-readable', lead: 'The generated files the documentation, the tests and this site are made from. Each has a stable address.',
    html: () => table('Files', ['File', 'What it holds', 'Size'], Object.entries(d.data).map(([name, [about, content]]) => [a(name, mono(name), 'row'), about, `${number(Math.ceil(content.length / 1024))} KB`])),
  });
  add({
    kind: 'search', route: 'search/', title: 'Search', lead: 'Find an operation, an option, a switch, an example, a document or a test suite.',
    html: () => `<div x-data="search(true)" class="max-w-3xl">${search(true)}</div>`,
  });
  d.titles = new Map(pages.map((p) => [p.route, p.title]));
  const lookup = { known: meanings(d, pages), sections: new Map(documents.flatMap((doc) => parts(doc).map((s) => [`${doc.name}#${s.id}`, s.to]))) };
  // Read when it is asked for: a build that is refused for another reason says that one.
  let read;
  const linked = () => (read ??= connections(pages, d));
  const faults = () => [...unstated(pages, d), ...islands(linked())];
  return Object.assign(pages.map((p) => ({ ...p, render: (lost = []) => leading(page({ ...p,
    header: (root, crumbs) => masthead({ heading: p.title, ...p }, d, root, crumbs),
    after: neighbours(linked(), p) }, { ...d.build, site: d.config.site, features: d.features, groups }), { route: p.route, root: '../'.repeat(p.route.split('/').length - 1) || './' }, lookup, lost) })), { faults });
}
