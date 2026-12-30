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
const words = /\p{L}{2,}/u;

const apart = (node) => closed.has(node.tagName) || named(node, 'translate') === 'no' || (named(node, 'lang') ?? 'en') !== 'en';
const flows = (node) => node.nodeName === '#text' || node.nodeName === '#comment' || (inline.has(node.tagName) && (apart(node) || inside(node).every(flows)));

/** Nothing to read in it, such as an icon in a frame. */
const mute = (node) => element(node) && !['br', 'button', 'code', 'data', 'img', 'kbd', 'wbr'].includes(node.tagName) && (node.tagName === 'svg' || inside(node).every((n) => (n.nodeName === '#text' ? !n.value.trim() : mute(n))));

/** One run of nodes, or one attribute, as its key and what its marks stand for. */
function read(nodes) {
  const marks = [];
  const numbers = [];
  const plain = (value) => value.replace(number, (n) => { numbers.push(n); return `<n${numbers.length}/>`; });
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
      if (node.tagName !== 'html' && apart(node) && node.tagName !== 'textarea') { if (node.tagName !== 'img') return; }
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
  return { language, known, faults };
}

/** The entries nothing asked for: their English is gone or has changed. */
export const orphans = ({ known }) => [...known.values()].filter((e) => !e.used).map((e) => `${e.name}: no page says "${e.en}"`);

const distance = (a, b) => { const of = (s) => new Set(s.toLowerCase().match(/\p{L}+/gu)); const [x, y] = [of(a), of(b)]; return [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size, 1); };

/** Replaces the texts of a page in place and returns those it has no translation for. */
export function translate(document, { language, known }) {
  const lost = [];
  const plural = new Intl.PluralRules(language);
  const local = (n) => (/^\d+(,\d{3})*(\.\d+)?$/.test(n) ? new Intl.NumberFormat(language, { minimumFractionDigits: n.split('.')[1]?.length ?? 0, maximumFractionDigits: 20, useGrouping: n.includes(',') ? 'always' : false }).format(Number(n.replaceAll(',', ''))) : n);
  for (const unit of texts(document)) {
    const found = known.get(unit.key);
    if (!found) {
      const near = [...known.values()].map((e) => [distance(e.en, unit.key), e.en]).sort(([a], [b]) => b - a)[0];
      lost.push(`no translation of "${unit.key}"${near?.[0] > 0.6 ? `; it was "${near[1]}"` : ''}`);
      continue;
    }
    found.used = true;
    const { cs } = found;
    const said = typeof cs === 'string' ? cs : cs[plural.select(Number(unit.numbers[0].replaceAll(',', '')))];
    const value = (token) => local(unit.numbers[Number(token.match(/\d+/)[0]) - 1]);
    if (unit.attribute) { unit.attribute.value = tokens(said).map((x) => (x.startsWith('<n') ? value(x) : x)).join(''); continue; }
    const top = { childNodes: [] };
    const open = [top];
    const put = (node) => { node.parentNode = open.at(-1); (open.at(-1).childNodes).push(node); };
    const write = (text) => { const last = open.at(-1).childNodes.at(-1); if (last?.nodeName === '#text') last.value += text; else put({ nodeName: '#text', value: text }); };
    write(unit.before);
    for (const token of tokens(said)) {
      const [, closes, kind, at, alone] = token.match(/^<(\/?)([tn])(\d+)(\/?)>$/) ?? [];
      if (!kind) write(token);
      else if (kind === 'n') write(value(token));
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

export { parse, serialize };
