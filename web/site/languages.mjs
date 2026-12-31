// The pages of the site in its other languages: which there are, what their links mean, and how a
// page and its counterpart name each other. The words come from i18n.mjs and its catalogues.
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { load } from 'js-yaml';
import { catalogue, keyed, orphans, parse, said, translate } from './i18n.mjs';
import { element, inside, named } from './tree.mjs';

const at = (path) => new URL(`i18n/${path}`, import.meta.url);
/** Every file of a language is a map from the English to its translation; { same: true } is the same word in both. */
const entries = (map) => Object.entries(map).map(([en, cs]) => (cs?.same ? { en, cs: en, same: true } : { en, cs }));

export function languages() {
  return Object.entries(load(readFileSync(at('languages.yaml'), 'utf8'))).map(([id, language]) => ({
    id, ...language, words: catalogue(readdirSync(at(`${id}/`)).filter((f) => f.endsWith('.yaml')).sort().map((f) => [`${id}/${f}`, entries(load(readFileSync(at(`${id}/${f}`), 'utf8')))]), id),
  }));
}

const each = (node, run) => { if (element(node)) run(node); for (const child of inside(node)) each(child, run); };
const find = (document, is) => { const found = []; each(document, (n) => { if (is(n)) found.push(n); }); return found; };
const set = (node, name, value) => { const own = node.attrs.find((x) => x.name === name); if (own) own.value = value; else node.attrs.push({ name, value }); };
const written = (node) => (node.nodeName === '#text' ? node.value : inside(node).map(written).join('')).replace(/\s+/g, ' ').trim();
const make = (tagName, attrs, text = '') => { const node = { nodeName: tagName, tagName, attrs: Object.entries(attrs).map(([name, value]) => ({ name, value })), childNodes: [], namespaceURI: 'http://www.w3.org/1999/xhtml' }; if (text) node.childNodes.push({ nodeName: '#text', value: text, parentNode: node }); return node; };
const within = (parent, node) => { node.parentNode = parent; parent.childNodes.push(node); };

/** The texts a script writes: say('…') in the client, $say('…') in the markup, and phrase('…') for what
 *  is said later. {1} is a value. Another kind of quote would hide a text from here, so it is refused. */
export const spoken = (source) => {
  const [hidden] = source.match(/(?<![\w.])\$?(?:say|phrase)\(["`].{0,40}/) ?? [];
  if (hidden) throw new Error(`${hidden}: say takes its text in single quotes`);
  return [...source.matchAll(/(?<![\w.])\$?(?:say|phrase)\('((?:[^'\\]|\\.)+)'/g)].map(([, text]) => text.replace(/\\(.)/g, '$1'));
};
const marked = (text) => text.replace(/\{(\d)\}/g, '<n$1/>');

/** Words a page binds without saying them, which would stay English whatever the language. */
export const unsaid = (document) => find(document, (n) => n.attrs.some(({ name }) => /^(x-text|x-html|(x-bind)?:(aria-label|title|placeholder|alt))$/.test(name))).flatMap((n) => n.attrs
  .filter(({ name }) => /^(x-text|x-html|(x-bind)?:(aria-label|title|placeholder|alt))$/.test(name))
  .flatMap(({ value }) => [...value.replace(/\$say\('(?:[^'\\]|\\.)+'/g, '').matchAll(/'([^']*)'|`([^`]*)`/g)].map(([, text, other]) => text ?? other.replace(/\$\{[^}]*\}/g, '')).filter((text) => /\p{L}{2}/u.test(text) && !/^\w+=$/.test(text))))
  .map((text) => `the words "${text}" are bound and not said`);

/** Where the links of a page lead when it stands in the folder of a language. A page that is there
 *  too keeps its address; an English page and every file is counted from the root of the site. */
export function relink(document, route, { pages, has }) {
  each(document, (node) => {
    for (const attribute of node.attrs.filter(({ name }) => name === 'href' || name === 'src')) {
      const { value } = attribute;
      if (!value || /^([a-z][\w+.-]*:|#|\/)/i.test(value)) continue;
      const to = posix.join(route || './', value.replace(/[?#].*$/, '') || './').replace(/^\.\/$/, '');
      if (has.has(to)) continue;
      attribute.value = `${'../'.repeat(route.split('/').length)}${to}${value.match(/[?#].*$/)?.[0] ?? ''}`;
      if (pages.has(to) && node.tagName === 'a') set(node, 'hreflang', 'en');
    }
  });
}

/** Names the versions of a page to a search engine and to its reader. `versions` are { id, name,
 *  short, href, url }, `own` is the one this is; a page with one version offers nothing. */
export function offer(document, own, versions) {
  const [head] = find(document, (n) => n.tagName === 'head');
  const others = versions.filter((v) => v.id !== own);
  if (others.length) for (const { id, url } of [...versions, { id: 'x-default', url: versions[0].url }]) within(head, make('link', { rel: 'alternate', hreflang: id, href: url }));
  for (const slot of find(document, (n) => named(n, 'data-languages') !== undefined)) {
    if (!others.length) { slot.parentNode.childNodes = slot.parentNode.childNodes.filter((n) => n !== slot); continue; }
    const look = named(slot, 'data-languages');
    slot.attrs = slot.attrs.filter(({ name }) => name !== 'data-languages');
    for (const { id, name, short, href } of others) within(slot, make('a', { href, hreflang: id, lang: id, class: look, 'aria-label': `${short}, ${name}`, title: name, 'data-language': '' }, short));
  }
}

/** The nodes and edges of a drawing, in the words of a language. A label of two lines is, in the text
 *  version beside it, one text with a colon, and has that translation; what names a thing stays. */
export function drawing(parts, say, to) {
  const name = (n) => n.group || n.id === `answer ${n.label}`;
  const lines = (label) => { const text = say(label.replaceAll('\n', ': ')); return label.split('\n').slice(1).reduce((all) => all.replace(': ', '\n'), text); };
  return { ...parts,
    nodes: parts.nodes.map((n) => {
      const label = name(n) ? n.label : lines(n.label);
      const rest = (text) => text.split('\n').slice(1).join(' ');
      return { ...n, label, ...(n.about ? { about: n.about === rest(n.label) ? rest(label) : say(n.about) } : {}), ...(n.href ? { href: to(n.href) } : {}) };
    }),
    edges: parts.edges.map((e) => (e.label ? { ...e, label: say(e.label) } : e)) };
}

/** What is called the same in every language: the tests, the published files, and the names the contract gives. They come
 *  and go with the data, so no catalogue lists them and a new one is no gap. */
export const names = ({ operations, options, switches }, suites, files = []) => new Set([
  ...files,
  ...suites.flatMap(({ coverage = [] }) => coverage.flatMap(({ file }) => [file, file.split('/').pop()])),
  ...suites.flatMap(({ tests }) => tests.flatMap(({ name, file }) => [name, file, file.split('/').pop()])),
  ...operations.flatMap(({ id, http, mcp, webmcp, graphql, cli }) => [id, `operations/${id}/`, http, mcp, webmcp, graphql, cli]),
  ...options.flatMap(({ name, aliases }) => [name, ...aliases ?? []].map((x) => `--${x}`)), ...switches.map(({ name }) => `--${name}`),
].filter(Boolean).map(keyed));

/** The rows of the charts, in the words of a language. */
export function charted({ options, coverage, costs, flow }, say, to) {
  const tree = ({ groups }) => ({ groups: groups.map((g) => ({ name: say(g.name), says: say(g.says), children: g.children.map((c) => ({ ...c, says: say(c.says), href: to(c.href) })) })) });
  return { options: tree(options), coverage: tree(coverage), costs: { ...costs, cells: costs.cells.map((c) => ({ ...c, href: to(c.href) })) },
    flow: { nodes: flow.nodes.map((n) => ({ ...n, name: say(n.name) })), links: flow.links.map((l) => ({ ...l, source: say(l.source), target: say(l.target) })) } };
}

/** The pages of one language, from the finished English ones: [{ route, kind, title, lead, html }].
 *  `either` are the texts of which the results choose one, so that all of them have a translation. */
export function speak(language, pages, { client, graph, maps, names: called = new Set(), either = [] }) {
  const { id, pending } = language;
  const words = { ...language.words, names: called };
  const kinds = new Set(pages.map((p) => p.kind));
  const faults = [...words.faults, ...[...words.known.values()].filter((e) => e.same && called.has(e.en)).map((e) => `${e.name}: "${e.en}" is a name and needs no entry`), ...pending.filter((kind) => !kinds.has(kind)).map((kind) => `languages.yaml: no page is of the kind ${kind}, so take it off the list`)];
  const own = pages.filter((p) => !pending.includes(p.kind));
  const has = new Set(own.map((p) => p.route));
  const all = new Set(pages.map((p) => p.route));
  const lost = new Set();
  const say = (text) => { const found = said(words, text); if (found === undefined) lost.add(`no translation of "${text}"`); return found ?? text; };
  either.forEach(say);
  // Where a script leads, as seen from the folder of the language.
  const to = (href) => (has.has(href.replace(/[?#].*$/, '')) ? href : `../${href}`);
  const phrases = new Set([...client, ...own.flatMap((p) => spoken(p.html.replaceAll('&apos;', "'").replaceAll('&#39;', "'")))]);
  const script = JSON.stringify(Object.fromEntries([...phrases].map((text) => [text, say(marked(text))]))).replaceAll('<', '\\u003c');
  const made = own.map((p) => {
    const document = parse(p.html);
    for (const fault of [...translate(document, words), ...unsaid(document)]) lost.add(fault);
    const [html] = find(document, (n) => n.tagName === 'html');
    set(html, 'lang', id);
    set(html, 'data-files', `../${named(html, 'data-root').replace(/^\.\//, '')}`);
    relink(document, p.route, { pages: all, has });
    for (const parts of find(document, (n) => n.tagName === 'script' && named(n, 'x-ref') === 'parts')) {
      const [text] = inside(parts);
      text.value = JSON.stringify(drawing(JSON.parse(text.value), say, to)).replaceAll('<', '\\u003c');
    }
    const words_ = make('script', { type: 'application/json', id: 'words' });
    within(words_, { nodeName: '#text', value: script });
    within(find(document, (n) => n.tagName === 'body')[0], words_);
    return { route: p.route, document };
  });
  // A page that is still English is found by the name the menu gives it in this language.
  const menu = new Map();
  for (const { route, document } of made) each(document, (n) => { if (n.tagName === 'a' && named(n, 'hreflang') === 'en') { const to = posix.join(`${id}/${route}`, named(n, 'href').replace(/[?#].*$/, '')); menu.set(to, new Set([...menu.get(to) ?? [], written(n)])); } });
  const search = pages.filter((p) => p.route).map(({ route, title, lead }) => (has.has(route) ? { route, title: say(title), lead: say(lead) } : { route: `../${route}`, title, lead, lang: 'en', also: [...menu.get(route) ?? []].join(' ') }));
  // The page of the contract asks for its graph; until there is one, nobody needs its words.
  const contract = has.has('graph/') ? drawing(graph, say, to) : undefined;
  const charts = maps && charted(maps, say, to);
  return { made, has, search, contract, charts, faults: [...faults, ...lost, ...orphans(words)] };
}
