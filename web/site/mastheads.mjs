// What stands at the top of a page: what kind of thing it is about, its facts, and a figure drawn
// from its own data. One entry for each kind of page, a few shapes for all of them, and nothing
// typed for a single page. `unstated` names what a page fails to say, and the build refuses it.
import { everywhere } from '../existence.mjs';
import { switched } from './calls.mjs';
import { a, css, esc, mono, rich, slug } from './html.mjs';
import { icon, names } from './icons.mjs';

// The shapes ------------------------------------------------------------------------------------

const frame = (title, inner, under = '') => `<figure data-shape class="not-format min-w-0 rounded-base border border-default bg-neutral-primary-medium p-4 shadow-md sm:p-5"><figcaption class="mb-3 text-base font-semibold text-heading">${title}</figcaption>${inner}${under && `<p class="mt-3 text-base">${under}</p>`}</figure>`;
const lines = (all) => all.map((line) => `<code class="block wrap-anywhere font-mono text-sm leading-6 text-heading">${esc(line)}</code>`).join('');
const tones = { good: 'border-success bg-success-soft', bad: 'border-danger bg-danger-soft', info: 'border-brand bg-brand-softer', none: 'border-default bg-neutral-secondary-soft' };

/** What goes in and what comes of it. Each side is { name, lines } or { name, html }, the second with a tone. */
export const pair = (title, from, to, under) => frame(title, [from, to].map((side, i) => `${i ? `<div class="flex justify-center py-1 text-fg-brand"><span class="rotate-90">${icon('right')}</span></div>` : ''}<div class="rounded-base border p-3 ${tones[side.tone ?? 'none']}"><p class="mb-1 text-sm font-medium text-heading">${esc(side.name)}</p>${side.html ?? lines(side.lines)}</div>`).join(''), under);

/** Numbers beside each other. `rows` are { name, value, said, to }; the longest is the whole width. */
export const bars = (title, rows, under) => {
  const most = Math.max(...rows.map((r) => r.value)) || 1;
  return frame(title, `<ul class="space-y-1">${rows.map((r) => {
    const inner = `<span class="flex w-full items-baseline justify-between gap-3"><span class="min-w-0 wrap-anywhere text-heading">${esc(r.name)}</span><span class="shrink-0 font-medium tabular-nums text-heading">${esc(r.said ?? r.value)}</span></span><span class="mt-1 block h-2 w-full overflow-hidden rounded-full bg-neutral-quaternary" aria-hidden="true"><span class="block h-2 rounded-full bg-brand" style="width:${Math.max(1, (r.value / most) * 100).toFixed(1)}%"></span></span>`;
    return `<li>${r.to ? `<a href="${esc(r.to)}" class="block min-h-11 rounded-base px-2 py-1.5 hover:bg-neutral-tertiary focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium">${inner}</a>` : `<div class="px-2 py-1.5">${inner}</div>`}</li>`;
  }).join('')}</ul>`, under);
};

/** One square for each of many, in the colour of its state, and the count of each state in words. */
export const cells = (title, states, under) => {
  const colours = { passed: 'bg-success', failed: 'bg-danger', skipped: 'bg-warning' };
  const count = Object.entries(Object.groupBy(states, (s) => s)).map(([state, all]) => `${all.length} ${state}`).join(', ');
  return frame(title, `<div class="flex flex-wrap gap-1" role="img" aria-label="${esc(count)}">${states.map((s) => `<span class="size-3 rounded-xs ${colours[s]}"></span>`).join('')}</div>`, under ?? count);
};

/** Things that follow each other, each a link: { name, about, to }. */
export const steps = (title, items, under, from = 0) => frame(title, `<ol class="space-y-1">${items.map((s, i) => `<li><a href="${esc(s.to)}" class="flex min-h-11 items-center gap-3 rounded-base px-2 py-1 hover:bg-neutral-tertiary focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium"><span class="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-softer text-sm font-semibold text-fg-brand-strong">${i + 1}</span><span class="min-w-0"><span class="block wrap-anywhere font-medium text-heading">${esc(s.name)}</span>${s.about ? `<span class="block text-sm text-body">${esc(s.about)}</span>` : ''}</span></a></li>`).join('')}</ol>`, under);

// The kinds --------------------------------------------------------------------------------------

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const shorten = (text, most = 160) => (text.length > most ? `${text.slice(0, most)}…` : text);
/** How many of `all` fall under each name, the most first, as rows that narrow the table of the page. */
const tally = (all, by, to = () => undefined, said = (n) => String(n)) => Object.entries(Object.groupBy(all, by)).map(([name, some]) => ({ name, value: some.length, said: said(some.length), to: to(name) })).sort((x, y) => y.value - x.value);
const narrowed = (column) => (value) => `?f${column}=${encodeURIComponent(value)}`;
export const effects = { read: 'reads the server’s state', process: 'sends nothing', state: 'changes jobs', network: 'may transmit' };
export const answers = { sync: 'at once', job: 'as a job', stream: 'as a stream' };
const surfaces = { http: 'HTTP', mcp: 'MCP', webmcp: 'WebMCP', graphql: 'GraphQL' };

/** What the contract allows as a value, beside its type: the limits a caller meets. */
export function limits(schema = {}) {
  const all = [schema, ...(schema.anyOf ?? []), ...(schema.items ? [schema.items] : [])];
  const first = (key) => all.map((s) => s[key]).find((v) => v !== undefined);
  return [
    first('maxItems') && `up to ${first('maxItems').toLocaleString('en-US')} entries`,
    first('maxLength') && `up to ${first('maxLength').toLocaleString('en-US')} characters`,
    first('uniqueItems') && 'each entry once',
    first('pattern') && `fits ${mono(first('pattern'))}`,
  ].filter(Boolean);
}

/** The operations a text calls, in the order it calls them: by route, tool, field or command. */
export const called = (text, { operations }) => operations.map((o) => {
  const path = o.http.split(' ')[1].replace(/\{.+?\}/g, '[^/\\s"\'`]+');
  const at = text.search(new RegExp(`${path}(?![\\w/])|\\b${o.mcp}\\b|\\b${o.graphql.split(' ')[1]}\\b|${o.cli.replace('masscand ', 'masscand"?\\s+').replace(/ /g, '\\s+')}\\b`));
  return { o, at };
}).filter(({ at }) => at >= 0).sort((x, y) => x.at - y.at).map(({ o }) => o);

/** What the page of an option says when masscan wrote nothing: which of them depends on the machine that
 *  ran the tests, so a build may use one and never the other. Each language has them all. */
export const either = { blocked: 'The machine of the last test could not ask.', same: 'Its configuration reads the same as without it: it is the default already, or masscan does not write it down.' };

const optionFigure = (o, { matrix, verified, webmcp }, root) => {
  const target = matrix.operations.find((x) => x.id === o.operation);
  const flag = `--${o.name}`;
  if (target) return pair('Where it went', { name: 'On masscan’s command line', lines: [flag] }, { name: `Here an operation: ${target.title}`, tone: 'info', html: `${lines([target.http, target.cli])}<p class="mt-1">${a(`${root}operations/${target.id}/`, `Open ${esc(target.id)}`, 'row')}</p>` });
  if (o.reason) return pair('Where it went', { name: 'A caller sends', lines: [flag] }, { name: { managed: 'The operator or the server decides', refused: 'Refused', inert: 'Taken, and without effect' }[o.use], tone: o.use === 'refused' ? 'bad' : 'none', html: `<p class="text-heading">${esc(o.reason)}</p>` });
  const heard = verified.echo?.[o.name];
  const sent = webmcp.tools.find((t) => t.route.id === 'config.echo').inputSchema.properties[o.name] && JSON.stringify({ [o.name]: o.example });
  const blocked = heard === undefined;
  return pair('What masscan understands', { name: 'You send', lines: [shorten(sent)] }, {
    name: heard?.length ? 'masscan’s own configuration then says' : 'masscan takes it', tone: heard?.length ? 'good' : 'none',
    ...(heard?.length ? { lines: heard } : { html: `<p class="text-heading">${blocked ? either.blocked : either.same}</p>` }),
  }, `Recorded by ${a(`${root}tests/parity/?filter=${encodeURIComponent('every option of a scan')}`, 'the parity test')} on ${esc(verified.date)}.`);
};

const own = (why) => ({ why });
/** One of a row, between those before and after it. */
const around = (row) => {
  const from = Math.max(0, Math.min(row.findIndex((x) => x.here) - 1, row.length - 4));
  return steps('Where you are', row.slice(from, from + 4).map((x) => ({ ...x, about: x.here ? 'this page' : '' })), undefined, from);
};
/** Where to go from a topic, by the titles of the pages it names. */
const onward = (t, d, root) => steps('Read on', t.see.map((to) => ({ name: d.titles.get(to), to: root + to })));
/** Each kind: its icon, its name, its facts as [text, route], and its figure or the reason it has none. */
export const mastheads = {
  landing: { icon: 'terminal', name: 'Home', facts: () => [], figure: () => own('the landing page opens with the calls of every surface') },
  features: { icon: 'contract', name: 'Overview', facts: (_, d) => [[plural(d.features.flatMap((f) => f.points).length, 'proved claim'), 'claims/']], figure: (_, d, root) => bars('Tests that prove each feature', d.features.map((f) => ({ name: f.title, value: new Set(Object.values(f.proofs).flat()).size, to: `${root}features/${f.id}/` })).sort((x, y) => y.value - x.value).slice(0, 6)) },
  feature: {
    icon: (f) => f.icon, name: 'Feature',
    facts: (f) => [[plural(f.points.length, 'proved claim'), 'claims/'], ...(f.operations?.length ? [[plural(f.operations.length, 'operation'), 'operations/']] : [])],
    figure: (f, d, root) => bars('Tests that call its operations', f.operations.map((id) => ({ name: id, value: d.named[id].length, said: plural(d.named[id].length, 'test'), to: `${root}operations/${id}/` })).sort((x, y) => y.value - x.value).slice(0, 6)),
  },
  tutorial: { icon: 'play', name: 'Guide', facts: (_, d) => [[plural(d.tutorial.length, 'step'), 'tutorial/']], figure: (_, d) => steps('The way', d.tutorial.slice(0, 5).map((s) => ({ name: s.title, to: `#${s.id}` })), d.tutorial.length > 5 ? `And ${plural(d.tutorial.length - 5, 'more step')}.` : '') },
  claude: { icon: 'agent', name: 'Guide', facts: (_, d) => [[plural(d.matrix.operations.length, 'tool'), 'operations/'], [plural(d.prompts.length, 'prompt'), 'claude/#prompts']], figure: (_, d, root) => bars('What the tools may do', tally(d.matrix.operations, (o) => o.effect).map((r) => ({ ...r, name: effects[r.name], to: `${root}operations/${narrowed(3)(r.name)}` }))) },
  simulator: { icon: 'play', name: 'Try it', facts: () => [], figure: () => own('the page is a figure the reader drives') },
  tool: { icon: 'http', name: 'Reference', facts: (_, d) => [[plural(d.matrix.operations.length, 'operation'), 'operations/']], figure: () => own('the page is the tool itself') },
  operations: { icon: 'service', name: 'Overview', facts: (_, d) => [[`${Object.keys(d.verified.operations).length} surfaces each`, 'matrix/']], figure: (_, d, root) => bars('What they may do', tally(d.matrix.operations, (o) => o.effect, narrowed(3)).map((r) => ({ ...r, name: effects[r.name] })), a(`${root}compose/`, 'Compose a call of any of them', 'row')) },
  operation: {
    icon: 'service', name: 'Operation',
    facts: (o, d) => [[effects[o.effect], `operations/${narrowed(3)(o.effect)}`], [`answers ${answers[o.mode]}`, `operations/${narrowed(4)({ sync: 'at once', job: 'as a job', stream: 'as a stream' }[o.mode])}`], [plural(d.named[o.id].length, 'test'), `operations/${o.id}/#proof`]],
    figure: (o, d) => bars('What a call costs', Object.entries(surfaces).map(([s, name]) => ({ name, value: d.bench.operations[o.id][s].p50, said: `${d.bench.operations[o.id][s].p50} ms` })), `Median of ${d.bench.operations[o.id].http.n} runs on ${esc(d.bench.measured)}. <a href="#cost" class="${css.link}">All numbers</a>`),
  },
  options: { icon: 'records', name: 'Overview', facts: (_, d) => [[`${everywhere(d).length} answered on every surface`, 'tests/parity/']], figure: (_, d) => bars('Where they belong', tally(d.matrix.options, (o) => o.group, narrowed(2)).slice(0, 6), 'Choose a group to narrow the table.') },
  option: { icon: 'terminal', name: 'Option', facts: (o, d) => [[`${o.group}: ${plural(d.matrix.options.filter((x) => x.group === o.group).length, 'option')}`, `options/${narrowed(2)(o.group)}`]], figure: optionFigure },
  switches: { icon: 'shield', name: 'Overview', facts: () => [['set by the operator', 'docs/operate/']], figure: (_, d) => bars('When they can be said', tally(d.matrix.switches, (s) => ({ surface: 'which surfaces to serve', setting: 'as a setting, also in a file', start: 'only at the start' }[s.role]))) },
  switch: {
    icon: 'shield', name: 'Switch', facts: (s) => [[s.role === 'start' ? 'only on the command line' : 'command line or settings file', 'docs/operate/']],
    figure: (s, _, root) => {
      const [, value = 'true'] = switched(s).match(new RegExp(`--${s.name}=(\\S+|"[^"]*")`)) ?? [];
      return pair('Who sets it', { name: 'The operator, at the start', lines: [`--${s.name}${s.value ? `=${value}` : ''}`] }, s.role === 'start'
        ? { name: 'Not in the settings file', html: '<p class="text-heading">It says how the server starts, so the file cannot hold it.</p>' }
        : { name: 'The same in the settings file', tone: 'info', lines: [`${s.name}: ${s.name === 'allow' ? `[${value}]` : value.replaceAll('"', '')}`] }, `No request can change it. ${a(`${root}switches/server-config/`, 'The settings file')}`);
    },
  },
  examples: { icon: 'play', name: 'Overview', facts: () => [['each one run by a test', 'tests/examples/']], figure: (_, d, root) => steps('From one request to a stream', d.samples.slice(0, 5).map((s) => ({ name: s.title, about: s.waits, to: `${root}examples/${s.name}/` }))) },
  example: { icon: 'play', name: 'Example', facts: () => [['run by a test as it stands', 'tests/examples/']], figure: (s, d, root) => steps('What it calls', called(s.text, d.matrix).map((o) => ({ name: o.title, about: o.id, to: `${root}operations/${o.id}/` }))) },
  documents: { icon: 'book', name: 'Overview', facts: () => [], figure: (_, d, root) => bars('How long they read', d.documents.map((x) => ({ name: x.title, value: words(x.text), said: minutes(x.text), to: `${root}docs/${x.name}/` })).sort((x, y) => x.value - y.value).slice(0, 6), 'The shortest first.') },
  document: { icon: 'book', name: 'Document', facts: (x) => [[`${minutes(x.text)} to read`, 'docs/']], figure: (x) => bars('What it holds, by length', sections(x.text).slice(0, 6).map((s) => ({ name: s.title, value: s.words, said: `${s.words} words`, to: `#${s.id}` }))) },
  results: { icon: 'proof', name: 'Evidence', facts: (_, d) => [[`run on ${d.verified.date}`, 'docs/verification/']], figure: (_, d, root) => cells('Every test, one square each', d.suites.flatMap((s) => s.tests.map((t) => t.state)), a(`${root}claims/`, 'What each of them proves', 'row')) },
  suite: { icon: 'proof', name: 'Suite', facts: (s, d) => [[`run on ${d.verified.date}`, 'docs/verification/']], figure: (s) => cells(`${plural(s.tests.length, 'test')}, one square each`, s.tests.map((t) => t.state)) },
  claims: { icon: 'proof', name: 'Evidence', facts: () => [['no claim without a test', 'tests/']], figure: (_, d, root) => bars('Claims by feature', d.features.map((f) => ({ name: f.title, value: f.points.length, to: `${root}features/${f.id}/#with` })).sort((x, y) => y.value - x.value).slice(0, 6)) },
  coverage: { icon: 'proof', name: 'Evidence', facts: () => [['every line, or the build stops', 'tests/']], figure: (_, d, root) => bars('Lines a test ran', d.suites.filter((s) => s.coverage).map((s) => ({ name: s.name, value: s.coverage.reduce((n, f) => n + f.covered, 0), to: `${root}tests/${s.id}/` }))) },
  matrix: { icon: 'columns', name: 'Evidence', facts: (_, d) => [[plural(d.matrix.operations.length, 'operation'), 'operations/']], figure: (_, d) => bars('Operations called on each surface', Object.entries(d.verified.operations).map(([s, value]) => ({ name: surfaces[s] ?? 'Command line', value }))) },
  data: { icon: 'save', name: 'Reference', facts: (_, d) => [[plural(Object.keys(d.data).length, 'file'), 'data/']], figure: (_, d) => bars('What the files weigh', Object.entries(d.data).map(([name, [, content]]) => ({ name, value: content.length, said: `${Math.ceil(content.length / 1024)} KB`, to: name })).sort((x, y) => y.value - x.value).slice(0, 5)) },
  topics: { icon: (t) => t.icon, name: 'Overview', facts: () => [], figure: (hub, d, root) => steps('Start here', hub.topics.slice(0, 5).map((t) => ({ name: t.title, to: `${root}${Object.keys(d.topics).find((id) => d.topics[id] === hub)}/${t.id}/` })), hub.topics.length > 5 ? `And ${hub.topics.length - 5} more below.` : '') },
  reason: { icon: (t) => t.icon, name: 'Reason', facts: (t) => [[plural(t.proofs.length, 'test'), 'claims/']], figure: (t) => pair('What changes', { name: 'masscan alone', html: `<p class="text-heading">${rich(t.before)}</p>` }, { name: 'With this fork', tone: 'good', html: `<p class="text-heading">${rich(t.after)}</p>` }) },
  reader: { icon: (t) => t.icon, name: 'For you', facts: () => [], figure: onward },
  word: { icon: (t) => t.icon, name: 'Word', facts: () => [], figure: onward },
  question: { icon: (t) => t.icon, name: 'Question', facts: () => [], figure: onward },
  claim: { icon: 'proof', name: 'Claim', facts: (c) => [[c.f.title, `features/${c.f.id}/`]], figure: (c, d, root) => steps('Tests that prove it', c.f.proofs[c.name].map((t) => { const [id, name] = t.split(/: (.*)/s); return { name, about: d.suites.find((s) => s.id === id).name, to: `${root}tests/${id}/` }; })) },
  part: { icon: 'book', name: 'Part of a document', facts: (x) => [[`${minutes(x.text)} to read`, 'docs/']], figure: (x, d, root) => {
    const doc = d.documents.find((o) => x.to.startsWith(`docs/${o.name}/`));
    return bars(`Its place in ${doc.title}`, sections(doc.text).slice(0, 6).map((s) => ({ name: s.title, value: s.words, said: `${s.words} words`, to: `${root}docs/${doc.name}/#${s.id}` })));
  } },
  step: { icon: 'play', name: 'Step', facts: (_, d) => [[`of ${d.tutorial.length} steps`, 'tutorial/']], figure: (s, d, root) => around(d.tutorial.map((x) => ({ name: x.title, to: `${root}tutorial/${x.id}/`, here: x.id === s.id }))) },
  prompts: { icon: 'agent', name: 'Overview', facts: (_, d) => [[plural(d.prompts.length, 'prompt'), 'claude/#prompts']], figure: (_, d) => bars('Operations each one names', d.prompts.map((p) => ({ name: p.title, value: p.uses.length, to: `${p.id}/` })).sort((x, y) => y.value - x.value).slice(0, 6)) },
  prompt: { icon: 'agent', name: 'Prompt', facts: (p) => [[p.sends ? 'may transmit, after your yes' : 'sends nothing', 'features/scope/']], figure: (p, d, root) => steps('What the agent calls', p.uses.map((id) => ({ name: d.matrix.operations.find((o) => o.id === id).title, about: id, to: `${root}operations/${id}/` }))) },
  session: { icon: 'terminal', name: 'Session', facts: () => [], figure: () => own('the page plays the session') },
  scene: { icon: 'terminal', name: 'Scene', facts: (_, d) => [[`of ${d.demo.scenes.length} scenes`, 'session/']], figure: (s, d, root) => around(d.demo.scenes.map((x) => ({ name: x.title, to: `${root}session/${slug(x.title)}/`, here: x.title === s.title }))) },
  search: { icon: 'search', name: 'Search', facts: () => [], figure: () => own('the page is the search itself') },
};

const words = (text) => text.split(/\s+/).filter(Boolean).length;
const minutes = (text) => plural(Math.max(1, Math.round(words(text) / 220)), 'minute');
/** The parts of a document by their headings, with the address each has on its page. */
export const sections = (text) => text.replace(/```[\s\S]*?```/g, (block) => block.replace(/^#/gm, ' ')).split(/^## /m).slice(1).map((part) => {
  const title = part.slice(0, part.indexOf('\n')).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '').trim();
  return { title, words: words(part), id: title.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-') };
});

/** The header of a page: where it is, what it is about, its facts, and its figure beside the words. */
export function masthead({ kind, subject, heading, lead, wide }, d, root, crumbs) {
  const about = mastheads[kind];
  const drawn = about.figure(subject, d, root);
  const sign = typeof about.icon === 'function' ? about.icon(subject) : about.icon;
  const facts = about.facts(subject, d).map(([text, to]) => `<li><a href="${root}${esc(to)}" class="inline-flex min-h-11 items-center gap-2 rounded-base border border-default bg-neutral-primary-soft px-3 text-base font-medium text-heading hover:border-brand hover:text-fg-brand focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium">${esc(text)}</a></li>`).join('');
  const said = `<div class="min-w-0"><p class="mb-3 inline-flex items-center gap-3 text-base font-semibold text-fg-brand-strong"><span class="inline-flex size-11 items-center justify-center rounded-base bg-brand text-white">${icon(sign, 'size-6')}</span>${about.name}</p><h1 class="mb-3 max-w-4xl wrap-anywhere text-3xl font-extrabold tracking-tight text-heading md:text-4xl">${esc(heading)}</h1><p class="max-w-3xl text-lg text-body">${esc(lead)}</p>${facts && `<ul class="mt-5 flex flex-wrap gap-2">${facts}</ul>`}</div>`;
  const inner = typeof drawn === 'string' ? `<div class="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">${said}${drawn}</div>` : said;
  return `<header data-kind="${kind}" class="hero relative left-1/2 -mx-[50vw] -mt-8 mb-8 w-screen border-b border-default lg:-mt-12"><div class="mx-auto ${wide ? 'max-w-screen-2xl' : 'max-w-screen-xl'} px-4 py-8 lg:px-6 lg:py-10">${crumbs}${inner}</div></header>`;
}

/** What the pages fail to say of themselves. A figure that holds nothing is one that is missing. */
export function unstated(pages, d, kinds = mastheads) {
  const used = new Set(pages.map((p) => p.kind));
  return [
    ...pages.flatMap((p) => {
      const about = kinds[p.kind];
      if (!about) return [`the page ${p.route || '/'} is of no kind: ${p.kind}`];
      const sign = typeof about.icon === 'function' ? about.icon(p.subject) : about.icon;
      const drawn = about.figure(p.subject, d, '');
      const empty = typeof drawn === 'string' ? !/<(li|code|p class="text-heading"|span class="size-3)/.test(drawn) : !drawn?.why;
      return [...(names.includes(sign) ? [] : [`the page ${p.route} has no icon ${sign}`]), ...(empty ? [`the page ${p.route} shows nothing of its subject and gives no reason`] : [])];
    }),
    ...Object.keys(kinds).filter((kind) => !used.has(kind)).map((kind) => `no page is of the kind ${kind}`),
  ];
}
