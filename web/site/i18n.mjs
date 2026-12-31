// The second language. English is the only source: a finished page is read as a tree, cut into the
// texts a reader meets, and each text is replaced by the one a catalogue gives for it. Nothing is
// left in English by accident: a text without a translation, a translation nothing uses and one that
// lost a mark of its English are findings, and the build refuses them.
//
// A text is a run of words between two block borders, or an attribute that is read out. Its key is
// the English itself. An element inside it is a mark, <t1>word</t1>, or <t1/> when it holds no words
// of ours (code, a picture); a number is <n1/>, so a new count is not a new text.
import { element, inside, named, parse, serialize } from './tree.mjs';

const inline = new Set(['a', 'abbr', 'b', 'br', 'button', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'i', 'img', 'kbd', 'mark', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'svg', 'time', 'u', 'wbr']);
/** No words of ours: code, pictures, scripts, what is typed in. */
const closed = new Set(['br', 'canvas', 'code', 'data', 'img', 'kbd', 'pre', 'script', 'style', 'svg', 'textarea', 'wbr']);
const spoken = ['alt', 'aria-label', 'data-label', 'placeholder', 'title'];
const described = new Set(['description']);
const number = /(?<![\w.,/:-])\d+(?:[.,:-]\d+)*(?![\w/]|[.,:-]\w)/g;
/** What the title of a page adds to its name. */
const ending = /^([^]*) - masscan, derived$/;
const words = /\p{L}{2,}/u;

const apart = (node) => closed.has(node.tagName) || named(node, 'translate') === 'no' || (named(node, 'lang') ?? 'en') !== 'en';
const flows = (node) => node.nodeName === '#text' || node.nodeName === '#comment' || (inline.has(node.tagName) && (apart(node) || inside(node).every(flows)));

/** Nothing to read in it, such as an icon in a frame. */
const mute = (node) => element(node) && !['br', 'button', 'code', 'data', 'img', 'kbd', 'wbr'].includes(node.tagName) && (node.tagName === 'svg' || inside(node).every((n) => (n.nodeName === '#text' ? !n.value.trim() : mute(n))));

/** Whether a decimal is no quantity: the version after a name (Rust 1.100, OpenAPI 3.1), or the number
 *  of a heading (2.1 Design). It is kept with a = before it, and written as it is in every language. */
const exact = (n, before, after) => /^\d+\.\d+$/.test(n) && (/\p{Lu}[\p{L}\d+-]*\s$/u.test(before) || (!before.trim() && /^\s\p{Lu}/u.test(after)));

/** One run of nodes, or one attribute, as its key and what its marks stand for. */
function read(nodes) {
  const marks = [];
  const numbers = [];
  const plain = (value) => value.replace(number, (n, at) => { numbers.push(exact(n, value.slice(0, at), value.slice(at + n.length)) ? `=${n}` : n); return `<n${numbers.length}/>`; });
  const said = (node) => {
    if (node.nodeName === '#text') return plain(node.value);
    if (!element(node)) return '';
    marks.push(node);
    const mark = `t${marks.length}`;
    return apart(node) || !inside(node).length ? `<${mark}/>` : `<${mark}>${inside(node).map(said).join('')}</${mark}>`;
  };
  const all = nodes.map(said).join('');
  return { key: all.replace(/\s+/g, ' ').trim(), before: /^\s/.test(all) ? ' ' : '', after: /\s$/.test(all) ? ' ' : '', marks, numbers };
}
const speaks = ({ key }) => words.test(key.replace(/<[^>]+>/g, ' '));

/** Every text of a page: where it stands, and its key. */
export function texts(document) {
  const found = [];
  const run = (parent, nodes) => {
    // Without words of its own between them, the elements of a run are texts of their own: a name
    // in the menu and the same name in the footer are one text, whatever is wrapped around it.
    if (!nodes.some((n) => n.nodeName === '#text' && /[\p{L}\d]/u.test(n.value))) {
      for (const n of nodes) if (element(n) && !apart(n) && inside(n).length) run(n, [...inside(n)]);
      return;
    }
    // An icon beside the words is none of their business, unless words stand on both sides of it.
    const own = [...nodes];
    while (mute(own[0])) own.shift();
    while (mute(own.at(-1))) own.pop();
    const unit = read(own);
    if (speaks(unit)) found.push({ ...unit, parent, nodes: own });
  };
  const visit = (node) => {
    if (element(node)) {
      if (node.tagName === 'script' && named(node, 'type') === 'application/ld+json') facts(node);
      if (node.tagName !== 'html' && apart(node) && node.tagName !== 'textarea') { if (node.tagName !== 'img') return; }
      if (node.tagName === 'title') { const [name] = inside(node); const [, own] = name.value.match(ending) ?? []; const unit = read([{ nodeName: '#text', value: own ?? name.value }]); if (speaks(unit)) found.push({ ...unit, attribute: { set value(text) { name.value = own === undefined ? text : name.value.replace(own, () => text); } } }); return; }
      for (const attribute of node.attrs) {
        if (!spoken.includes(attribute.name) && !(node.tagName === 'meta' && attribute.name === 'content' && described.has(named(node, 'name')))) continue;
        const unit = read([{ nodeName: '#text', value: attribute.value }]);
        if (speaks(unit)) found.push({ ...unit, attribute });
      }
    }
    let open = [];
    const children = [...inside(node)];
    // Words between blocks are a run of their own; so is an element of words that stands alone.
    for (const child of children) {
      if (flows(child)) { open.push(child); continue; }
      if (open.length) run(node.content ?? node, open);
      open = [];
      visit(child);
    }
    if (open.length) run(node.content ?? node, open);
    // What a run holds may have names of its own, such as the label of a link.
    for (const child of children) if (flows(child)) labels(child);
  };
  // What the page tells a search engine about itself says the same as the page.
  const facts = (node) => {
    const [source] = inside(node);
    const all = JSON.parse(source.value);
    const look = (one) => {
      for (const [name, value] of Object.entries(one)) {
        if (value && typeof value === 'object') look(value);
        if (!['name', 'text', 'description'].includes(name) || typeof value !== 'string') continue;
        const unit = read([{ nodeName: '#text', value }]);
        if (speaks(unit)) found.push({ ...unit, attribute: { set value(text) { one[name] = text; source.value = JSON.stringify(all).replaceAll('<', '\\u003c'); } } });
      }
    };
    look(all);
  };
  const labels = (node) => {
    if (!element(node) || (apart(node) && node.tagName !== 'img')) return;
    for (const attribute of node.attrs.filter((x) => spoken.includes(x.name))) {
      const unit = read([{ nodeName: '#text', value: attribute.value }]);
      if (speaks(unit)) found.push({ ...unit, attribute });
    }
    inside(node).forEach(labels);
  };
  visit(document);
  return found;
}

const tokens = (said) => said.split(/(<\/?[tn]\d+\/?>)/).filter(Boolean);
const signs = (said) => tokens(said).filter((x) => /^<[tn]/.test(x)).sort().join(' ');

/** What is wrong with one entry of a catalogue. */
export function entry({ en, cs, same }, forms) {
  const all = cs && typeof cs === 'object' ? Object.values(cs) : [cs];
  if (!all.length || !all.every((x) => typeof x === 'string' && x.trim())) return [`no translation of "${en}"`];
  const faults = [];
  if (typeof cs === 'object') {
    const lacks = forms.filter((form) => !(form in cs));
    if (lacks.length) faults.push(`"${en}" lacks the form ${lacks.join(', ')}`);
    if (!/<n1\/>/.test(en)) faults.push(`"${en}" has forms and no number`);
  }
  for (const said of all) {
    if (signs(said) !== signs(en)) faults.push(`"${said}" has other marks than "${en}"`);
    const open = [];
    for (const token of tokens(said)) {
      const [, closes, mark, alone] = token.match(/^<(\/?)(t\d+)(\/?)>$/) ?? [];
      if (!mark || alone) continue;
      if (!closes) open.push(mark); else if (open.pop() !== mark) { faults.push(`"${said}" closes ${mark} where it is not open`); break; }
    }
    if (said === en && !same) faults.push(`"${en}" is the same in both languages and does not say so`);
  }
  return faults;
}

/** The entry of a text. One of a thing (<n1/> file) is found under many of it (<n1/> files), which has
 *  the form for one: how many there are is up to the data, and no build may depend on it. */
const several = (key) => (/^<n1\/> \w/.test(key) ? [`${key}s`, `${key}es`, key.replace(/^(<n1\/> \w+)/, '$1s')] : []);
const entryOf = (known, key) => known.get(key) ?? several(key).map((many) => known.get(many)).find(Boolean);

/** The catalogues of a language as one: `files` are [name, entries]. */
export function catalogue(files, language = 'cs') {
  const forms = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
  const known = new Map();
  const faults = [];
  for (const [name, entries] of files) for (const one of entries) {
    if (known.has(one.en)) faults.push(`${name}: "${one.en}" is translated in ${known.get(one.en).name} already`);
    faults.push(...entry(one, forms).map((fault) => `${name}: ${fault}`));
    known.set(one.en, { ...one, name, used: false });
  }
  for (const { en, name } of known.values()) { const many = several(en).find((key) => known.has(key)); if (many) faults.push(`${name}: "${en}" is found under "${many}" and needs no entry`); }
  return { language, known, faults };
}

/** The entries nothing asked for: their English is gone or has changed. */
export const orphans = ({ known }) => [...known.values()].filter((e) => !e.used).map((e) => `${e.name}: no page says "${e.en}"`);

const distance = (a, b) => { const of = (s) => new Set(s.toLowerCase().match(/\p{L}+/gu)); const [x, y] = [of(a), of(b)]; return [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size, 1); };

/** A number as the language writes it; a date, a year or an address stays. */
const local = (n, language) => (n.startsWith('=') ? n.slice(1) : /^\d+(,\d{3})*(\.\d+)?$/.test(n) ? new Intl.NumberFormat(language, { minimumFractionDigits: n.split('.')[1]?.length ?? 0, maximumFractionDigits: 20, useGrouping: n.includes(',') ? 'always' : false }).format(Number(n.replaceAll(',', ''))) : n);
const form = (cs, numbers, language) => (typeof cs === 'string' ? cs : cs[new Intl.PluralRules(language).select(Number(numbers[0].replace(/[=,]/g, '')))]);
const fill = (cs, numbers, language) => form(cs, numbers, language).replace(/<n(\d+)\/>/g, (_, at) => local(numbers[at - 1], language));

/** What a catalogue calls a text, with its numbers taken out. */
export const keyed = (text) => read([{ nodeName: '#text', value: text }]).key;

/** Replaces the texts of a page in place and returns those it has no translation for. */
export function translate(document, { language, known, names }) {
  const lost = [];
  for (const unit of texts(document)) {
    const found = entryOf(known, unit.key);
    if (!found && names?.has(unit.key)) continue;
    if (!found) {
      const near = [...known.values()].map((e) => [distance(e.en, unit.key), e.en]).sort(([a], [b]) => b - a)[0];
      lost.push(`no translation of "${unit.key}"${near?.[0] > 0.6 ? `; it was "${near[1]}"` : ''}`);
      continue;
    }
    found.used = true;
    const { cs } = found;
    if (unit.attribute) { unit.attribute.value = fill(cs, unit.numbers, language); continue; }
    const said = form(cs, unit.numbers, language);
    const top = { childNodes: [] };
    const open = [top];
    const put = (node) => { node.parentNode = open.at(-1); (open.at(-1).childNodes).push(node); };
    const write = (text) => { const last = open.at(-1).childNodes.at(-1); if (last?.nodeName === '#text') last.value += text; else put({ nodeName: '#text', value: text }); };
    write(unit.before);
    for (const token of tokens(said)) {
      const [, closes, kind, at, alone] = token.match(/^<(\/?)([tn])(\d+)(\/?)>$/) ?? [];
      if (!kind) write(token);
      else if (kind === 'n') write(local(unit.numbers[at - 1], language));
      else if (closes) open.pop();
      else { const node = unit.marks[at - 1]; put(node); if (!alone) { node.childNodes = []; open.push(node); } }
    }
    write(unit.after);
    const at = unit.parent.childNodes.indexOf(unit.nodes[0]);
    unit.parent.childNodes.splice(at, unit.nodes.length, ...top.childNodes.filter((n) => n.nodeName !== '#text' || n.value));
    for (const node of unit.parent.childNodes) node.parentNode = unit.parent;
  }
  return lost;
}

/** One text on its own, such as the title of a page in the search, or nothing without a translation. */
export function said({ language, known, names }, text) {
  const unit = read([{ nodeName: '#text', value: text }]);
  if (!speaks(unit)) return text;
  const found = entryOf(known, /<n\d\/>/.test(text) ? text : unit.key);
  if (!found) return names?.has(unit.key) ? text : undefined;
  found.used = true;
  if (/<n\d\/>/.test(text)) return found.cs;
  return fill(found.cs, unit.numbers, language);
}

export { parse, serialize };
