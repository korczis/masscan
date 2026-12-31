// Builds the public site from the generated documents: one more derived surface. It refuses to
// build one with a gap in the matrix, old numbers, a private word or a dead link.
//
//   node web/site/build.mjs [--out DIR] [--commit SHA]     default: web/public, HEAD
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build as bundle } from 'esbuild';
import { buildSchema, getNamedType } from 'graphql';
import { gaps, naming, operations as existence, options as optionsExist } from '../existence.mjs';
import { load as parse } from 'js-yaml';
import { document, plain } from './parts.mjs';
import { figures } from '../figures.mjs';
import { clients, usual } from './clients.mjs';
import { background, maps } from './maps.mjs';
import { either } from './mastheads.mjs';
import { installer } from './installer.mjs';
import { languages, names, offer, speak, spoken } from './languages.mjs';
import { leaks } from './leaks.mjs';
import { routes } from './pages.mjs';
import { unknown } from './showcase.mjs';
import { serialize } from './tree.mjs';
import { astray } from './topics.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const text = (path) => readFileSync(resolve(root, path), 'utf8');
const json = (path) => JSON.parse(text(path));
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();

/** The whole contract as nodes and edges: surface, engine, operation, answer. */
export function graph(matrix, answers, surfaces) {
  const nodes = [{ id: 'engine', kind: 'engine', label: 'One engine', about: 'One policy, one plan, one handler for each operation.', href: 'docs/' },
    { id: 'options', kind: 'options', label: `${matrix.options.length} options`, about: 'What masscan itself understands, typed.', href: 'options/' },
    ...Object.entries(surfaces).map(([id, label]) => ({ id, kind: 'surface', label, about: 'A way in. It carries a request and an answer and decides nothing.', href: 'docs/integrate/' })),
    ...matrix.operations.map((o) => ({ id: o.id, kind: o.effect, label: o.id, about: o.summary, href: `operations/${o.id}/`, group: o.id.split('.')[0] })),
    ...[...new Set(Object.values(answers))].map((name) => ({ id: `answer ${name}`, kind: 'answer', label: name, about: 'A type of the GraphQL schema.', href: 'graphiql/' }))];
  const edges = [...Object.keys(surfaces).map((from) => ({ from, to: 'engine' })),
    ...matrix.operations.flatMap((o) => [{ from: 'engine', to: o.id }, { from: o.id, to: `answer ${answers[o.id]}` }, ...(o.options ? [{ from: 'options', to: o.id }] : [])])];
  return { nodes, edges };
}

/** Everything the pages show, read from the repository; `evidence` holds the results to show. */
export function read({ commit = git('rev-parse', 'HEAD'), evidence = 'docs/generated' } = {}) {
  const generated = Object.fromEntries(['matrix', 'openapi', 'mcp-tools', 'webmcp', 'verified', 'tests', 'benchmarks'].map((name, i) => [name, text(`${i < 4 ? 'docs/generated' : evidence}/${name}.json`)]));
  const [matrix, openapi, mcp, webmcp, verified, tests, bench] = Object.values(generated).map((t) => JSON.parse(t));
  const schema = text('docs/generated/schema.graphql');
  const typed = buildSchema(schema);
  const roots = { query: typed.getQueryType(), mutation: typed.getMutationType(), subscription: typed.getSubscriptionType() };
  const answers = Object.fromEntries(matrix.operations.map((o) => {
    const [root, name] = o.graphql.split(' ');
    return [o.id, getNamedType(roots[root].getFields()[name].type).name];
  }));
  const suites = Object.entries(json('web/suites.json')).map(([id, about]) => ({ id, ...about, ...tests[id] }));
  const integrate = text('docs/surfaces/integrate.md');
  const samples = [...text('README.md').matchAll(/^\| \d \| \[(.+?)\]\((examples\/surfaces\/(.+?)\.(\w+))\) \| (.+?) \|$/gm)].map(([, title, path, name, language, waits], i) => ({
    title, path, name, language, waits, text: text(path).replace(/^#!.*\n/, '').trim(), about: integrate.match(new RegExp(`^## ${i + 1}\\. .*\\n([\\s\\S]*?)<!-- begin example`, 'm'))[1],
  }));
  const documents = readdirSync(join(root, 'docs/surfaces')).filter((f) => f !== 'README.md').map((file) => {
    const { title, body, first, rest } = document(text(`docs/surfaces/${file}`));
    return { path: `docs/surfaces/${file}`, name: basename(file, '.md'), title, text: body, rest, lead: plain(first) };
  });
  const yaml = (name) => parse(text(`web/site/${name}.yaml`));
  const features = yaml('features').map((f) => ({ ...f, points: f.points.map((p) => p.map(String)) }));
  const demo = json('docs/generated/demo.json');
  // A card of a flow chart leads to the page of what it names.
  const pagesOf = new Map([...features.map((f) => [f.title.toLowerCase(), `features/${f.id}/`]), ...documents.map((x) => [x.title.toLowerCase(), `docs/${x.name}/`]), ...matrix.operations.map((o) => [o.id, `operations/${o.id}/`]),
    ...Object.entries({ contract: 'features/one-contract/', surfaces: 'docs/integrate/', http: 'features/http-api/', 'web page': 'features/webmcp/', 'command line': 'options/', masscan: 'features/separation/', masscand: 'features/separation/', policy: 'features/scope/', plan: 'features/plans/', job: 'features/jobs/', documents: 'data/', 'one engine': 'graph/', records: 'features/results/', error: 'features/errors/' })]);
  const tested = ['rust/masscand/tests', 'tests/surfaces', 'tests/web'].flatMap((dir) => readdirSync(join(root, dir)).filter((f) => /\.(rs|test\.mjs)$/.test(f)).map((f) => `${dir}/${f}`));
  const source = { table: text('src/crypto-blackrock.c').match(/sbox\[256\] = \{([\s\S]*?)\};/)[1], rounds: Number(text('src/main.c').match(/blackrock_rounds = (\d+);/)[1]) };
  const { body: overview } = document(text('docs/surfaces/README.md'));
  return {
    features, topics: yaml('topics'), prompts: yaml('prompts'), tutorial: yaml('tutorial'), demo, leads: (label) => pagesOf.get(label.toLowerCase()), exists: (path) => existsSync(join(root, path)),
    config: json('web/site/site-kit.json'), build: { commit, date: git('show', '-s', '--format=%cs', commit) },
    matrix, openapi, mcp, webmcp, verified, suites, bench, schema, answers, samples, documents, overview: { path: 'docs/surfaces/README.md', text: overview },
    named: naming(Object.fromEntries(tested.map((path) => [path, text(path)])), matrix), figures: figures(matrix, bench), rounds: source.rounds, table: [...source.table.matchAll(/0x([0-9a-f]{2})/g)].map(([, byte]) => parseInt(byte, 16)),
    data: {
      'openapi.json': ['The HTTP API, OpenAPI 3.1', generated.openapi], 'mcp-tools.json': ['Every MCP tool with its schemas', generated['mcp-tools']], 'webmcp.json': ['Every WebMCP tool with its route', generated.webmcp],
      'api.d.ts': ['The types of the HTTP API for TypeScript', text('docs/generated/api.d.ts')], 'schema.graphql': ['The GraphQL schema', schema], 'matrix.json': ['The contract: options, switches, operations', generated.matrix], 'verified.json': ['What the tests proved', generated.verified],
      'tests.json': ['Every test and the coverage of every file', generated.tests], 'benchmarks.json': ['What each surface costs', generated.benchmarks],
      'features.json': ['The features of the fork, with what each touches', JSON.stringify(features, null, 1)], 'demo.json': ['An example session in Claude Code: written sentences, and commands, calls and answers recorded from the programs', JSON.stringify(demo)], 'maps.json': ['The rows of the maps on this site', JSON.stringify(maps({ matrix, suites, bench }))],
      'graph.json': ['The contract as nodes and edges', JSON.stringify(graph(matrix, answers, { http: 'HTTP', mcp: 'MCP', webmcp: 'WebMCP', graphql: 'GraphQL', cli: 'Command line' }))],
    },
  };
}

/** p5 asks two hosts for translated error messages as soon as it is loaded. This site asks nobody. */
const offline = {
  name: 'p5-offline',
  setup: ({ onLoad }) => onLoad({ filter: /p5[\\/]dist[\\/]fes-[^\\/]+\.js$/ }, ({ path }) => {
    const whole = readFileSync(path, 'utf8');
    const contents = whole.replace(/let translationPromise = new Promise\([\s\S]*?\n\}\);/, 'let translationPromise = Promise.resolve();');
    if (contents === whole) throw new Error('p5 loads its translations in another way now');
    return { contents, loader: 'js' };
  }),
};

const days = (since) => (Date.now() - new Date(since).getTime()) / 86_400_000;

/** Numbers older than the policy allows. */
export function old({ bench, verified }, policy) {
  return [['benchmarks', bench.measured], ['tests', verified.date]].filter(([name, since]) => days(since) > policy[`${name}-older-than-days`]).map(([name, since]) => `the ${name} are from ${since}, and the policy allows ${policy[`${name}-older-than-days`]} days`);
}

/** What a page counts short of the whole, such as "88 of 149", without a word about the others: its
 *  reader takes it for work left undone. */
export function short(route, html) {
  // What is bold or a link stands in the same sentence; every other tag ends one.
  const texts = html.replace(/<(script|style|template|pre)\b[\s\S]*?<\/\1>/g, ' <br> ').replace(/<\/?(a|b|code|em|i|span|strong)\b[^>]*>/g, '').split(/<[^>]+>/);
  const number = (n) => Number(n.replaceAll(',', ''));
  const silent = (text) => [...text.matchAll(/(?<![\d.,])(\d[\d,]*) (?:out )?of (?:[\w’']+ ){0,2}?(\d[\d,]*)(?![\d.])/g)]
    .some((m) => number(m[1]) < number(m[2]) && !/^[^.]*[;,:][^.]*\b(others?|rest|only|skipped)\b/.test(text.slice(m.index + m[0].length)));
  return texts.filter(silent).map((t) => `the page ${route || '/'} says "${t.trim().slice(0, 80)}" and nothing of the rest`);
}

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

export async function build({ out = join(root, 'web/public'), commit, data = read({ commit }) } = {}) {
  const policy = json('web/site/policy.json');
  const silent = [...data.suites.filter((suite) => !suite.tests?.length).map((suite) => `${suite.id}: has no results`), ...unknown(data)];
  if (silent.length) throw new Error(silent.join('\n'));
  const paths = new Set(routes({ ...data, existence: [] }).map((p) => p.route));
  const found = { ...data, graphql: data.schema, reference: text('docs/generated/operations.md'), pages: paths };
  const rows = existence(found);
  const faults = [...gaps(rows), ...gaps(optionsExist(found)), ...old(data, policy)];
  if (data.verified.contract !== data.matrix.fingerprint) faults.push('the test results belong to another contract');
  for (const suite of data.suites) for (const t of suite.tests) if (t.state === 'failed') faults.push(`${suite.id}: ${t.name}`);
  faults.push(...astray(data, paths));
  if (faults.length) throw new Error(faults.join('\n'));
  const pages = routes({ ...data, existence: rows });
  const mute = pages.faults();
  if (mute.length) throw new Error(mute.join('\n'));

  rmSync(out, { recursive: true, force: true });
  const put = (path, content) => { mkdirSync(dirname(join(out, path)), { recursive: true }); writeFileSync(join(out, path), content); };
  const lost = [];
  for (const p of pages) {
    p.document = p.render(lost);
    p.html = serialize(p.document);
    lost.push(...short(p.route, p.html));
  }
  const client = [...readdirSync(join(here, 'client')).map((file) => join(here, 'client', file)), join(here, 'clients.mjs'), join(here, '../figures.mjs')].flatMap((file) => spoken(readFileSync(file, 'utf8')));
  const named = names(data.matrix, data.suites, [...Object.keys(data.data), ...clients(usual, data.matrix.operations).map(({ name }) => name), ...data.samples.map(({ path }) => path.split('/').pop()), ...data.documents.map(({ path }) => path.split('/').pop())]);
  const others = languages().map((language) => ({ ...language, ...speak(language, pages, { client, names: named, either: Object.values(either), graph: JSON.parse(data.data['graph.json'][1]), maps: JSON.parse(data.data['maps.json'][1]) }) }));
  lost.push(...others.flatMap(({ faults: found }) => found));
  for (const p of pages) {
    const { site } = data.config;
    const back = '../'.repeat(p.route.split('/').length - 1);
    const versions = [{ id: 'en', name: 'English', short: 'EN', folder: '' }, ...others.filter(({ has }) => has.has(p.route)).map((o) => ({ id: o.id, name: o.name, short: o.short, folder: `${o.id}/` }))];
    for (const own of versions) {
      const up = back + (own.folder && '../');
      const document = own.folder ? others.find(({ id }) => id === own.id).made.find(({ route }) => route === p.route).document : p.document;
      offer(document, own.id, versions.map((v) => ({ ...v, url: site + v.folder + p.route, href: `${up}${v.folder}${p.route}` || './' })));
      put(`${own.folder}${p.route}index.html`, serialize(document));
    }
  }
  if (lost.length) throw new Error(lost.join('\n'));
  for (const [name, [, content]] of Object.entries(data.data)) put(`data/${name}`, content);
  put('data/search.json', JSON.stringify(pages.filter((p) => p.route).map(({ route, title, lead }) => ({ route, title, lead }))));
  for (const { id, search, contract, charts } of others) {
    put(`data/search.${id}.json`, JSON.stringify(search));
    put(`data/maps.${id}.json`, JSON.stringify(charts));
    if (contract) put(`data/graph.${id}.json`, JSON.stringify(contract));
  }
  // The installer builds the commit this site was built from, and the configurations are files too.
  put('install.sh', installer(text('scripts/install.sh'), data.build.commit));
  for (const { name, text: content } of clients(usual, data.matrix.operations)) put(`configs/${name}`, content);
  Object.assign(globalThis, { SBOX: data.table, ROUNDS: data.rounds });
  const { shuffle } = await import('./client/order.mjs');
  put('assets/background.svg', background(shuffle(64 * 28, 1)));
  put('revision.txt', `${data.build.commit}\n`);
  // Pages serves the branch as it is, without Jekyll.
  put('.nojekyll', '');
  cpSync(join(root, 'docs/figures'), join(out, 'figures'), { recursive: true });

  const modules = join(root, 'web/node_modules');
  for (const name of ['flowbite.js', 'swagger-ui.js', 'swagger-ui.css', 'graphiql-ui.css']) cpSync(join(root, 'web/dist', name), join(out, 'assets', name));
  cpSync(join(root, 'web/src/icon.svg'), join(out, 'assets/icon.svg'));
  cpSync(join(modules, 'elkjs/lib/elk-worker.min.js'), join(out, 'assets/elk-worker.js'));
  await bundle({
    entryPoints: [join(here, 'client/app.mjs')], outdir: join(out, 'assets'), bundle: true, splitting: true, minify: true, format: 'esm', legalComments: 'linked', chunkNames: 'parts/[name]-[hash]', sourcemap: 'linked', sourcesContent: false,
    plugins: [offline], define: { IS_MINIFIED: 'true', SBOX: JSON.stringify(data.table), ROUNDS: String(data.rounds), 'process.env.NODE_ENV': '"production"' }, nodePaths: [modules], logLevel: 'error',
  });
  // A map names its sources as seen from web/, so a site is the same wherever it was built and tells
  // nobody the folders of that machine. What is no file, an address or <define:NAME>, stays.
  for (const file of walk(join(out, 'assets')).filter((f) => f.endsWith('.map'))) {
    const map = JSON.parse(readFileSync(file, 'utf8'));
    const sources = map.sources.map((source) => (/^(<|\w+:)/.test(source) ? source : relative(join(root, 'web'), resolve(dirname(file), source))));
    writeFileSync(file, JSON.stringify({ ...map, sources }));
  }
  execFileSync(join(modules, '.bin/tailwindcss'), ['-i', join(here, 'site.css'), '-o', join(out, 'assets/site.css'), '--minify'], { cwd: join(root, 'web'), stdio: 'ignore' });

  const kit = (tool) => execFileSync(process.execPath, [join(here, 'kit', tool), out, '--config', join(here, 'site-kit.json'), '--commit', data.build.commit], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  kit('seo.mjs');
  const said = kit('links.mjs').trim();
  const first = ['index.html', 'assets/site.css', 'assets/flowbite.js', 'assets/app.js'].reduce((n, f) => n + statSync(join(out, f)).size, 0);
  const late = [...walk(out).filter((f) => /\.(html|json|graphql|txt|xml|svg|map)$/.test(f)).flatMap((f) => leaks(relative(out, f), readFileSync(f, 'utf8'))),
    ...(first / 1024 > policy['first-load-kilobytes'] ? [`the first page loads ${Math.round(first / 1024)} KB, and the policy allows ${policy['first-load-kilobytes']}`] : [])];
  if (late.length) throw new Error(late.join('\n'));
  return { pages: pages.length, first: Math.round(first / 1024), said };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { out: { type: 'string' }, commit: { type: 'string' } } });
  try {
    const { pages, first, said } = await build(values);
    console.log(`site: ${pages} pages, ${first} KB on the first load; ${said}`);
  } catch (error) {
    console.error(`site: ${error.stdout ?? ''}${error.stderr ?? error.message}`);
    process.exit(1);
  }
}
