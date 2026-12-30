// The pages that show what the fork is for: the landing page, a page for each feature, the tutorial,
// the page about Claude with its example session, and the simulators. Their words come from
// features.yaml, tutorial.yaml, prompts.yaml and demo.json; their numbers, names and links from the
// contract and the tests.
import { surfaces } from '../figures.mjs';
import { alone, calls, needs } from './calls.mjs';
import { clients, usual } from './clients.mjs';
import { flow } from './flow.mjs';
import { a, badge, block, card, code, css, diagram, esc, mono, note, pill, repository, rich, serving, summary, table } from './html.mjs';
import { icon } from './icons.mjs';
import * as play from './play.mjs';
import { accordion, band, feature, grid, headline, stepper, tabs } from './ui.mjs';

export const groups = { start: ['Ways in', 'One contract, and every surface a program, an agent or a person could want.'], control: ['Control', 'Know what a scan would do, limit it, follow it, and read what it found.'], trust: ['Trust', 'Why you can leave it running, and how you can check that yourself.'] };
export const oneliner = (site) => `curl -fsSL ${site}install.sh | sh -s -- --claude --allow ${usual.allow[0]}`;
const plural = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** A test by its name in `proofs`: its suite, what it did, and the row of the site that shows it. */
export function proof(name, { suites }) {
  const [, id, title] = name.match(/^(\w+): (.+)$/);
  const suite = suites.find((s) => s.id === id);
  return { suite, title, test: suite?.tests?.find((t) => t.name === title), to: `tests/${id}/?filter=${encodeURIComponent(title)}` };
}

/** The test that proves a claim, with its result, as a link to its row among the results. The name
    of a Rust test has no apostrophe. */
export const proved = (root, { title, test, to }) => `<a href="${root}${esc(to)}" class="group flex min-h-11 items-start gap-2 py-2 text-fg-brand">${badge(test.state, 'good')}<span class="underline-offset-4 group-hover:underline">${esc(title.charAt(0).toUpperCase() + title.slice(1).replace(/ s (?=\w)/g, '’s '))}</span></a>`;

/** What a feature touches, resolved: nothing here is typed, so nothing here can be wrong. */
export function facts(f, { matrix, named }) {
  const tests = [...new Map((f.operations ?? []).flatMap((id) => named[id]).map((t) => [`${t.file}:${t.line}`, t])).values()];
  return { tests, facts: [f.operations?.length && plural(f.operations.length, 'operation'), f.switches?.length && plural(f.switches.length, 'switch').replace('switchs', 'switches'), f.options?.length && `${f.options.length} of ${matrix.options.length} options`, tests.length && plural(tests.length, 'test')].filter(Boolean) };
}

const figures = { contract: play.contract, compose: (d, f) => play.compose(d, f.operations[0]), plan: play.plan, job: play.job, coverage: play.maps.coverage };
const arrow = `${icon('right', 'size-4')}`;
const cta = (root, links) => `<div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">${links.map(([to, text], i) => a(/^https/.test(to) ? to : root + to, `${text}${i ? '' : arrow}`, i ? 'button' : 'primary')).join('')}</div>`;

/** How many rows a sample takes beside the words of a slide. */
const rows = (text) => text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 60)), 0);

/** Flowbite's carousel, moved by the reader and never by itself. Its slides are text, so the controls
    stand together under them, as in Flowbite Pro; a narrow screen has a count where the dots would not fit. */
const way = (kind, label, turn) => `<button type="button" class="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-default-medium bg-neutral-primary-medium text-heading shadow-xs hover:bg-neutral-tertiary focus:outline-none focus:ring-4 focus:ring-brand-medium" data-carousel-${kind}><span class="${turn}">${icon('right')}</span><span class="sr-only">${label}</span></button>`;
const carousel = (root, d) => `<div id="showcase" class="rounded-base border border-default bg-neutral-primary-soft shadow-xs" data-carousel="static" role="region" aria-roledescription="carousel" aria-label="The features, one by one">
<div class="grid grid-cols-1 overflow-hidden rounded-t-base" aria-live="polite">${d.features.map((f, i) => {
    const id = f.operations[0];
    const tool = d.webmcp.tools.find((t) => t.route.id === id);
    // What fits beside the words, and needs no server to be started first.
    const all = calls(tool, tool.inputSchema.examples[0]).filter(([name]) => !['HTTP', 'GraphQL variables'].includes(name) && !(name === alone && needs(tool, tool.inputSchema.examples[0]))).sort(([, , x], [, , y]) => rows(x) - rows(y));
    // A call that is long on every surface, such as one with a script in it, is shown where it is shortest.
    const said = rows(all[0][2]) < 8 ? all.filter(([, , text]) => rows(text) < 8) : all.slice(0, 1);
    const [surface, language, text] = said[i % said.length];
    return `<div class="${i ? 'hidden ' : ''}min-w-0 bg-neutral-primary-soft duration-500 ease-in-out motion-reduce:duration-0" data-carousel-item="${i ? '' : 'active'}" role="group" aria-roledescription="slide" aria-label="${i + 1} of ${d.features.length}"><div class="grid h-full grid-cols-1 items-center gap-8 p-6 sm:p-8 lg:grid-cols-2 lg:gap-12 lg:p-12">
<div><p class="mb-3 inline-flex items-center gap-2 rounded-sm bg-brand-softer px-2.5 py-1 text-sm font-medium text-fg-brand-strong">${icon(f.icon, 'size-4')}${esc(f.title)}</p><h3 class="mb-3 text-2xl font-extrabold tracking-tight text-heading lg:text-3xl">${esc(f.claim)}</h3><p class="mb-5 text-base leading-7">${esc(f.about)}</p>${a(`${root}features/${f.id}/`, `See ${esc(f.title)}`, 'button')}</div>
<div class="min-w-0 max-sm:hidden"><p class="text-sm font-medium text-heading">${esc(id)}, ${esc(surface)}</p>${code(text, language)}</div></div></div>`;
  }).join('\n')}</div>
<div class="flex items-center justify-center gap-2 border-t border-default p-3">${way('prev', 'Previous feature', 'rotate-180')}${d.features.map((f, i) => `<button type="button" class="group inline-flex min-h-11 min-w-11 items-center justify-center rounded-base bg-transparent! text-base font-medium tabular-nums text-heading focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium max-md:px-4 max-md:aria-[current=false]:hidden" aria-current="${!i}" aria-label="${i + 1} of ${d.features.length}: ${esc(f.title)}" data-carousel-slide-to="${i}"><span class="md:hidden">${i + 1} of ${d.features.length}</span><span class="size-3 rounded-full bg-neutral-quaternary transition-all group-hover:bg-brand group-aria-[current=true]:w-6 group-aria-[current=true]:bg-brand motion-reduce:transition-none max-md:hidden"></span></button>`).join('')}${way('next', 'Next feature', '')}</div></div>`;

/** The part of a document under one heading, so that a page can show it without repeating it. */
const section = (d, name, heading) => {
  const doc = d.documents.find((x) => x.name === name);
  const found = doc.text.match(new RegExp(`^## ${heading}\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'));
  if (!found) throw new Error(`${doc.path} has no part "${heading}"`);
  return { path: doc.path, text: found[1] };
};

export function showcase(d, { written, tiles, list, stats }) {
  const { matrix, features, prompts, tutorial, demo } = d;
  const { site } = d.config;
  const byId = new Map(features.map((f) => [f.id, f]));
  // Three in a row; what would leave a hole in the last row stands two in a row at the top.
  const pairs = (n) => ({ 0: 0, 1: 4, 2: 2 })[n % 3];
  const cards = (root, some) => `<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-6">${some.map((f, i) => `<div class="grid ${i < pairs(some.length) ? 'lg:col-span-3' : 'lg:col-span-2'}">${feature(root, { ...f, ...facts(f, d) })}</div>`).join('\n')}</div>`;
  const planned = d.webmcp.tools.find((t) => t.route.id === 'scan.plan');
  const configs = clients(usual, matrix.operations);
  const pages = [];

  pages.push({
    kind: 'landing', route: '', title: 'masscan for programs and agents: HTTP, MCP, WebMCP', lead: d.config.description, html: (root) => `
${band(`<div class="grid items-center gap-10 lg:grid-cols-12"><div class="min-w-0 lg:col-span-7"><a href="${root}claude/" class="mb-6 inline-flex min-h-11 items-center gap-3 rounded-full border border-default bg-neutral-primary-soft py-1 ps-1.5 pe-4 text-base text-heading hover:bg-neutral-tertiary"><span class="rounded-full bg-brand px-3 py-1 text-sm font-medium text-white">MCP</span> One command connects Claude Code ${arrow}</a>
<h1 class="mb-5 text-4xl font-extrabold tracking-tight text-heading md:text-5xl xl:text-6xl">The Internet-scale port scanner, for programs and agents</h1>
<p class="mb-8 max-w-2xl text-xl leading-8">masscan as you know it, with a typed server in front of it. Every function over HTTP, MCP, WebMCP, GraphQL and the command line, inside a scope that no caller can widen.</p>
${cta(root, [['tutorial/', 'Start the tutorial'], ['claude/', 'Use it in Claude'], ['docs/fork/', 'What the fork changes']])}
<div class="mt-8 max-w-2xl"><p class="font-medium text-heading">Install both programs and connect Claude Code</p>${code(oneliner(site), 'sh')}<p class="text-base">Put your own network after ${mono('--allow')}. ${a(`${root}install.sh`, 'Read the script first')}. Scan only networks you are authorised to scan.</p></div></div>
<div class="min-w-0 lg:col-span-5"><div class="overflow-hidden rounded-base border border-default bg-neutral-primary-soft shadow-xl"><p class="border-b border-default px-5 py-3 font-medium text-heading">One question, every surface</p><div class="px-5 pb-3">${tabs('Surfaces', calls(planned, planned.inputSchema.examples[0]).map(([name, language, text]) => [name, code(text, language)]), serving(`chosen !== '${alone}'`, 'Then call it'))}</div></div></div></div>`, 'hero')}
<div class="mb-14">${tiles(stats(root))}</div>
${headline('See what it does', 'Move through the features. Each has a page with a figure you can drive, the calls, the tests and the source.')}${carousel(root, d)}
<div class="mt-16">${headline('An example session in Claude Code', 'From one line in a shell to a scan the server refuses. Play it, or step through it.')}${play.cinema(d, 'From the installation to a refusal')}<p class="mt-2">${a(`${root}claude/`, `Set it up, with every configuration ${arrow}`, 'row')}</p></div>
${Object.entries(groups).map(([id, [title, about]]) => `<div class="mt-16">${headline(title, about)}${cards(root, features.filter((f) => f.group === id))}</div>`).join('\n')}
<div class="mt-16">${headline('masscan, and this fork', 'How masscan scans is the same, with the defects our tests found fixed. What is new is everything around it.')}${written(root, section(d, 'fork', 'What is different'))}</div>
<div class="mt-16">${headline('Where to go', 'Start from what you are working on.')}<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">${[
    ['You write a program', 'HTTP with OpenAPI, or GraphQL. Plan a scan, start it, follow its events.', [['features/http-api/', 'HTTP API'], ['swagger/', 'Swagger UI'], ['graphiql/', 'GraphiQL'], ['compose/', 'Compose a call']]],
    ['You run an agent', 'An MCP server over HTTP or standard streams, with typed tools and live progress.', [['claude/', 'Use it in Claude'], ['features/mcp/', 'MCP'], ['claude/#prompts', 'Prompts']]],
    ['You work in a browser', 'A web page that offers the same tools to the browser itself, through WebMCP.', [['features/webmcp/', 'WebMCP'], ['examples/07-webmcp/', 'An example']]],
    ['You operate the server', 'A scope, a rate and a budget that no request can change.', [['docs/service/', 'Run it as a service'], ['plan/', 'Would it run?'], ['docs/operate/', 'Operate it'], ['switches/', 'Every switch']]],
    ['You know masscan', 'It scans the way it always did. See where each option went, and why its order looks random.', [['options/', 'Every option'], ['order/', 'The order of probes']]],
    ['You want proof', 'Each test, the lines it ran, what each surface costs, and the paper that explains the design.', [['claims/', 'Every claim and its test'], ['tests/', 'Test results'], ['coverage/', 'Coverage'], ['docs/paper/', 'The paper']]],
  ].map(([name, text, links]) => card(name, `<p class="mb-3">${text}</p>${list(links.map(([to, label]) => a(root + to, label, 'row')))}`)).join('\n')}</div></div>
<div class="mt-16">${band(`<div class="mx-auto max-w-3xl text-center"><h2 class="mb-4 text-3xl font-extrabold tracking-tight text-heading md:text-4xl">Plan your first scan in five minutes</h2><p class="mb-8 text-lg leading-8">The first steps of the tutorial send nothing. You see the plan, the refusal and the rehearsal before a single packet leaves.</p><div class="flex justify-center">${cta(root, [['tutorial/', 'Start the tutorial'], [repository, 'Star it on GitHub']])}</div></div>`, 'hero')}</div>`,
  });

  pages.push({
    kind: 'features', route: 'features/', title: 'Features', lead: `What the fork adds to masscan, in ${features.length} features, each with a page of its own.`,
    html: (root) => Object.entries(groups).map(([id, [title, about]]) => `<section class="mb-14" id="${id}">${headline(title, about)}${cards(root, features.filter((f) => f.group === id))}</section>`).join('\n'),
  });
  features.forEach((f, i) => {
    const { tests } = facts(f, d);
    const to = (root, kind, names, shown = (n) => n) => list((names ?? []).map((n) => a(`${root}${kind}/${n}/`, mono(shown(n)), 'row')));
    const next = features[(i + 1) % features.length];
    pages.push({
      kind: 'feature', subject: f, route: `features/${f.id}/`, title: f.title, heading: f.claim, lead: f.about, toc: true, trail: [['features/', 'Features']], html: (root) => `
<div class="grid gap-4 md:grid-cols-2"><section class="rounded-base border border-default bg-neutral-secondary-soft p-6"><h2 id="without" class="mb-3 flex items-center gap-2 text-xl font-bold text-heading">Without it</h2><p class="leading-7">${rich(f.problem, '../../', matrix)}</p></section>
<section class="rounded-base border border-success bg-neutral-primary-soft p-6"><h2 id="with" class="mb-3 flex items-center gap-2 text-xl font-bold text-heading">With it</h2><ul class="space-y-3">${f.points.map(([name, ...words]) => `<li class="flex items-start gap-3 leading-7"><span class="mt-1 text-fg-success-strong">${icon('check')}</span><span><strong class="font-semibold text-heading">${esc(name)}.</strong> ${esc(words.join(', ').replace(/^[a-z]/, (c) => c.toUpperCase()).replace(/[^.?!]$/, '$&.'))}<span class="mt-1 block text-base"><span class="sr-only">Proved by </span>${f.proofs[name].map((t) => proved(root, proof(t, d))).join('')}</span></span></li>`).join('')}</ul></section></div>
<h2 class="${css.h2}" id="how">How it works</h2>${f.answer.map((p) => `<p class="my-4 max-w-3xl leading-7">${rich(p, root, matrix)}</p>`).join('')}${f.flow ? diagram(f.flow, `${f.title}, step by step`, root, d.leads) : ''}
<h2 class="${css.h2}" id="try">Try it</h2>${figures[f.figure](d, f)}
${f.operations?.length ? `<h2 class="${css.h2}" id="operations">Operations</h2>${table('Operations of this feature', ['Operation', 'What it does', 'Effect', 'HTTP'], f.operations.map((id) => { const o = matrix.operations.find((x) => x.id === id); return [a(`${root}operations/${id}/`, mono(id), 'row'), esc(o.summary), badge(o.effect, o.effect === 'network' ? 'bad' : 'none'), `<span class="tabular-nums">${d.bench.operations[id].http.p50} ms</span>`]; }))}` : ''}
${f.switches?.length ? `<h2 class="${css.h2}" id="switches">Switches of the operator</h2>${table('Switches of this feature', ['Switch', 'Meaning'], f.switches.map((s) => [a(`${root}switches/${s}/`, mono(`--${s}`), 'row'), esc(matrix.switches.find((x) => x.name === s).summary)]))}` : ''}
<h2 class="${css.h2}" id="read">Read on</h2><div class="grid gap-4 md:grid-cols-2">${[['Documents', to(root, 'docs', f.documents)], ['Examples', to(root, 'examples', f.examples)], ['Options', to(root, 'options', f.options, (n) => `--${n}`)], ['Source', list(f.source.map((path) => a(`${repository}/blob/master/${path}`, mono(path), 'row')))]].filter(([, html]) => html.includes('<li>')).map(([name, html]) => card(name, html)).join('')}</div>
<h2 class="${css.h2}" id="proof">Proof</h2><p class="max-w-3xl leading-7">Each point above names the test that proves it. ${a(`${root}claims/`, 'Every claim of this site, with its test')}. ${plural(tests.length, 'test')} of the fork call${tests.length === 1 ? 's' : ''} an operation of this feature.</p>${accordion([[`The ${plural(tests.length, 'test')}`, `<ul class="space-y-1">${tests.map((t) => `<li>${a(`${repository}/blob/master/${t.file}#L${t.line}`, esc(t.name), 'row')}</li>`).join('')}</ul>`]])}
<nav class="mt-12 border-t border-default pt-6" aria-label="Features"><p class="text-base">Next feature</p>${a(`${root}features/${next.id}/`, `${esc(next.title)}: ${esc(next.claim)} ${arrow}`, 'row')}</nav>`,
    });
  });

  pages.push({
    kind: 'tutorial', route: 'tutorial/', title: 'Tutorial', lead: `From nothing to a scan an agent plans, in ${tutorial.length} steps. Only the last one sends packets.`, toc: true,
    html: (root) => stepper(tutorial.map((s) => ({ id: s.id, title: s.title, html: `<p class="max-w-3xl leading-7">${rich(s.why, root, matrix)}</p>${code((s.run ?? s.show).trim(), s.language ?? 'sh')}${s.said ? `<details class="mb-4">${summary('What it answers')}${code(s.said, 'json')}</details>` : ''}${s.note ? note(rich(s.note)) : ''}`, next: s.learn ? a(root + s.learn[0], `${esc(s.learn[1])} ${arrow}`, 'row') : '' }))),
  });

  const effects = { read: 'Reads the state of the server', process: 'Runs masscan here, sends nothing', state: 'Changes jobs', network: 'May transmit' };
  pages.push({
    kind: 'claude', route: 'claude/', title: 'Use it in Claude', lead: 'Install it with one command, choose what it may scan, and ask. Every configuration below is made from your own values, in your browser.', toc: true,
    html: (root) => `
<h2 class="${css.h2}" id="install">Install it</h2><p class="max-w-3xl leading-7">The script checks for git, make, a C compiler and Rust, builds both programs into your home directory and, with ${mono('--claude')}, registers the server with Claude Code. It asks for no administrator and allows no network but the one you name.</p>${code(oneliner(site), 'sh')}
<p>${a(`${root}install.sh`, 'Read the script', 'row')}</p>
<h2 class="${css.h2}" id="watch">Watch it</h2>${play.cinema(d)}
<details class="my-4">${summary('The whole session as text')}<div class="mt-4 space-y-8">${demo.scenes.map((s, i) => `<section><h3 class="${css.h3}">${i + 1}. ${esc(s.title)}</h3><p class="mb-3 max-w-3xl">${esc(s.about)}</p>${play.transcript(s, root)}</section>`).join('')}</div></details>
<h2 class="${css.h2}" id="configure">Configure it</h2>
<div x-data="setup(${esc(JSON.stringify(usual))}, ${esc(JSON.stringify(matrix.operations.map(({ mcp, effect }) => ({ mcp, effect }))))})">
<div x-cloak class="${css.card} grid gap-5 md:grid-cols-2"><label class="block"><span class="mb-1 block font-medium text-heading">Networks you are authorised to scan</span><input type="text" x-model="allow" spellcheck="false" autocomplete="off" :aria-invalid="String(Boolean(fault))" class="${css.field} font-mono"><span x-show="fault" x-text="fault" role="alert" class="mt-1 block font-medium text-fg-danger-strong"></span></label>
<label class="block"><span class="mb-1 block font-medium text-heading">Most packets a second</span><input type="number" min="1" x-model.number="rate" class="${css.field}"></label>
<label class="block"><span class="mb-1 block font-medium text-heading">Where masscan is</span><input type="text" x-model="command" spellcheck="false" autocomplete="off" class="${css.field} font-mono"></label>
<label class="flex min-h-11 items-center gap-3 self-end"><input type="checkbox" x-model="http" class="size-5 rounded-xs border border-default-medium text-brand"><span class="font-medium text-heading">Use a server that runs already, over HTTP</span></label></div>${serving('http')}
<div x-cloak class="mt-4 grid items-start gap-4 lg:grid-cols-[16rem_1fr]"><div role="group" aria-label="Client" class="flex flex-wrap gap-2 lg:flex-col">${configs.map((c) => pill(`chosen === '${c.id}'`, `chosen = '${c.id}'`, esc(c.client))).join('')}</div>
<div class="${css.card} min-w-0"><p class="text-base" x-text="file.about"></p><p class="mt-1 font-medium text-heading">Goes to <span class="font-mono text-sm" x-text="file.file"></span></p>${block('<span x-text="file.name"></span>', '<code x-text="file.text"></code>', 'role="group" aria-label="The configuration"')}</div></div></div>
<h3 class="${css.h3}" id="files">The same as files</h3>${table('Configurations', ['Client', 'File', 'Goes to'], configs.map((c) => [esc(c.client), a(`${root}configs/${c.name}`, mono(c.name), 'row'), esc(c.file)]))}
<h2 class="${css.h2}" id="permissions">What the agent may do without asking</h2><p class="max-w-3xl leading-7">Each tool says what it does, in its MCP annotations and here. The permissions file above lets the first two kinds run and asks before the others.</p>${table('Tools by effect', ['Effect', 'Claude Code', 'Tools'], Object.entries(effects).map(([effect, words]) => [words, badge(['read', 'process'].includes(effect) ? 'runs' : 'asks first', ['read', 'process'].includes(effect) ? 'good' : 'info'), list(matrix.operations.filter((o) => o.effect === effect).map((o) => a(`${root}operations/${o.id}/`, mono(o.mcp), 'row')))]))}
<h2 class="${css.h2}" id="prompts">Prompts to start from</h2><p class="max-w-3xl leading-7">Each names the operations it should use. Change the network to yours.</p>${accordion(prompts.map((p) => [`${esc(p.title)} ${badge(p.sends ? 'may transmit, after your yes' : 'sends nothing', p.sends ? 'bad' : 'good')}`, `<p>${esc(p.about)}</p>${code(p.text.trim(), 'text')}${list(p.uses.map((id) => a(`${root}operations/${id}/`, mono(id), 'row')))}`]))}
<h2 class="${css.h2}" id="questions">Questions</h2>${accordion([
    ['Can the agent scan something I did not allow?', `<p>No. The network, the rate and the budget are arguments of the server. The agent talks to the server and cannot change them, and a request outside them is refused before masscan starts. ${a(`${root}features/scope/`, 'How the scope works')}.</p>`],
    ['Does it send anything while I try it?', `<p>Plans, lists and scans with ${mono('offline')} send nothing. A scan that transmits needs the right to send raw packets, which the installer does not give it.</p>`],
    ['Who can read what it finds?', `<p>The results go to the client that asked, and from there to the model it uses. Treat them like any other output of your network. ${a(`${root}features/results/`, 'How results are kept')}.</p>`],
    ['How do I remove it?', `${code(`curl -fsSL ${site}install.sh | sh -s -- --uninstall --claude`, 'sh')}`],
  ])}`,
  });

  for (const [route, title, lead, figure, under] of [
    ['compose/', 'Compose a call', `Choose one of ${matrix.operations.length} operations, fill in its input, and take the same call for ${Object.values(surfaces).slice(0, 4).join(', ')} or the command line.`, () => play.compose(d), (root) => `<p class="max-w-3xl leading-7">The form comes from the schema of the operation, the checks are those of the server, and the address of this page holds what you filled in. ${a(`${root}operations/`, 'All operations as a table')}.</p>`],
    ['plan/', 'Would it run?', 'Put a request beside the limits of an operator, and see the verdict, the number of probes and the time.', play.plan, (root) => `<h2 class="${css.h2}">How the server decides</h2>${diagram(byId.get('scope').flow, 'From a request to a verdict', root, d.leads)}<p class="max-w-3xl leading-7">This page computes what ${a(`${root}operations/scan.plan/`, mono('scan.plan'))} answers, and a test compares the two. ${a(`${root}features/scope/`, 'How the scope works')}.</p>`],
    ['job/', 'Follow a job', 'A scan is a job with numbered events. Drive one, lose the connection, and see why nothing is lost.', play.job, (root) => `<h2 class="${css.h2}">The states of a job</h2>${written(root, section(d, 'jobs', 'States'))}`],
  ]) pages.push({ kind: 'simulator', route, title, lead, html: (root) => `${figure(d)}${under(root)}` });
  return pages;
}

/** Everything the sources name must exist, and everything the contract has must be told somewhere. */
export function unknown(d) {
  const { matrix, features, prompts, documents, samples, demo } = d;
  const known = { operations: matrix.operations.map((o) => o.id), options: matrix.options.map((o) => o.name), switches: matrix.switches.map((s) => s.name), documents: documents.map((x) => x.name), examples: samples.map((s) => s.name) };
  const faults = features.flatMap((f) => [
    ...f.points.filter(([name]) => !f.proofs?.[name]?.length).map(([name]) => `the feature ${f.id} claims "${name}" and names no test of it`),
    ...Object.keys(f.proofs ?? {}).filter((name) => !f.points.some(([point]) => point === name)).map((name) => `the feature ${f.id} proves "${name}", which it does not claim`),
    ...Object.entries(f.proofs ?? {}).flatMap(([name, tests]) => tests.map((t) => [name, t, proof(t, d).test?.state])).filter(([, , state]) => state !== 'passed').map(([name, t, state]) => `the feature ${f.id} claims "${name}", and its test ${state ? state : 'does not exist'}: ${t}`),
    ...Object.entries(known).flatMap(([kind, names]) => (f[kind] ?? []).filter((n) => !names.includes(n)).map((n) => `the feature ${f.id} names ${n}, which is none of the ${kind}`)),
    ...(figures[f.figure] ? [] : [`the feature ${f.id} has no figure ${f.figure}`]),
    ...f.source.filter((path) => !d.exists(path)).map((path) => `the feature ${f.id} names ${path}, which does not exist`),
  ]);
  for (const kind of ['operations', 'switches']) for (const n of known[kind]) if (!features.some((f) => f[kind]?.includes(n))) faults.push(`no feature tells of ${n}`);
  for (const p of prompts) for (const id of p.uses) if (!known.operations.includes(id)) faults.push(`the prompt ${p.id} names ${id}, which is no operation`);
  for (const s of demo.scenes.flatMap((scene) => scene.steps)) if (s.operation && !known.operations.includes(s.operation)) faults.push(`the demo calls ${s.operation}, which is no operation`);
  return faults;
}
export { flow, grid };
