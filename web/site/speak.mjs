// A finished page in another language. The English page is the source: this reads its sentences,
// looks each one up in a catalogue (locales/cs.json) and puts the translation in its place. No page
// and no component knows about languages, so a page that is added is translated or refused, and
// never half English.
//
// A sentence is everything inside one block of text. Its inline elements are numbered, so a
// translation may move them: `Read <1>the paper</1> first`. Code, numbers and names of the contract
// are `{1}`, so one entry serves every page that says the same about something else.
import { parse, serialize } from 'parse5';
import { filled, keyed, local, unbraced } from './key.mjs';

/** Text nobody translates: code, pictures, scripts, and whatever says so itself. */
const closed = new Set(['code', 'pre', 'script', 'style', 'svg', 'kbd', 'canvas']);
/** Elements that stand inside a sentence. Everything else begins a new one. */
const inline = new Set(['a', 'abbr', 'b', 'br', 'cite', 'code', 'em', 'i', 'kbd', 'mark', 'small', 'span', 'strong', 'sub', 'sup', 'svg', 'time', 'u']);
/** Attributes a reader sees or hears, and expressions of the page's script that hold words. */
const spoken = new Set(['aria-label', 'alt', 'title', 'placeholder', 'data-label', 'aria-roledescription']);
const scripted = new Set(['x-text', ':aria-label', ':placeholder']);
export const suffix = ' - masscan, derived';

export const element = (node) => Boolean(node.tagName);
/** The children of an element; those of a template stand in a document of their own. */
export const inside = (node) => (node.content ?? node).childNodes ?? [];
export const named = (node, name) => node.attrs?.find((x) => x.name === name)?.value;
const silent = (node) => closed.has(node.tagName) || named(node, 'translate') === 'no';
export const text = (node) => (node.nodeName === '#text' ? node.value : silent(node) ? '' : inside(node).map(text).join(''));
/** Something to say has two letters in a row; `443`, `→` and `x` have not. */
export const worded = (said) => /\p{L}{2}/u.test(keyed(said).key);
/** Whether something inside begins a block of its own, so that the element is no part of a sentence. */
const blocks = (node) => inside(node).some((c) => element(c) && !closed.has(c.tagName) && (!inline.has(c.tagName) || blocks(c)));

/** Inline nodes as a key, with what the key leaves out and how to put other words in their place. */
function sentence(nodes, children, parent) {
  const tags = [];
  const values = [];
  const write = (node) => {
    if (node.nodeName === '#text') return keyed(node.value.replace(/\s+/g, ' '), values).key;
    if (!element(node)) return '';
    if (silent(node) || !worded(text(node))) return `{${values.push(node)}}`;
    const n = tags.push(node);
    return `<${n}>${inside(node).map(write).join('')}</${n}>`;
  };
  const whole = nodes.map(write).join('');
  const key = whole.trim();
  const spell = (said, into, under) => {
    for (const { index, 0: part, 1: tag, 2: within, 3: value } of said.matchAll(/<(\d+)>([\s\S]*?)<\/\1>|\{(\d+)\}|[^<{]+/g)) {
      let node = tags[tag - 1] ?? values[value - 1];
      if (tag) { (node.content ?? node).childNodes = []; spell(within, inside(node), node); } else if (typeof node !== 'object') node = { nodeName: '#text', value: value ? local(node, said.slice(index + part.length)) : unbraced(part) };
      node.parentNode = under;
      into.push(node);
    }
  };
  return { key, put(said) {
    const out = [];
    spell(whole.replace(key, () => said), out, parent);
    children.splice(children.indexOf(nodes[0]), nodes.length, ...out);
  } };
}

/** Plain words of an attribute or an expression as a key. */
const phrase = (said, put) => {
  const { key, values } = keyed(said.trim());
  return { key, put: (words) => put(said.replace(said.trim(), () => filled(words, values))) };
};

/** Every sentence of a document: its key, and how to say it in other words. Inner ones come first. */
export function* sentences(node) {
  if (element(node)) {
    for (const at of node.attrs) {
      if ((spoken.has(at.name) && named(node, 'translate') !== 'no') || (at.name === 'content' && named(node, 'name') === 'description')) { if (worded(at.value)) yield phrase(at.value, (said) => { at.value = said; }); }
      if (scripted.has(at.name)) {
        for (const [quoted, said] of at.value.matchAll(/'([^']*)'/g)) {
          // A word the script compares with, like 'cancelled', begins small and stands alone.
          if (worded(said) && /^[A-Z]|\s/.test(said)) yield phrase(said, (words) => { at.value = at.value.replace(quoted, () => `'${words.replaceAll("'", '’')}'`); });
        }
      }
    }
  }
  if (silent(node)) return;
  const children = inside(node);
  if (node.tagName === 'title') {
    const [whole] = children;
    const [said] = whole.value.split(suffix);
    yield phrase(said, (words) => { whole.value = whole.value.replace(said, () => words); });
    return;
  }
  for (const child of [...children]) yield* sentences(child, true);
  const runs = [];
  let run;
  for (const child of children) {
    if (child.nodeName === '#text' || (element(child) && inline.has(child.tagName) && !blocks(child))) { if (run) run.push(child); else runs.push(run = [child]); } else run = undefined;
  }
  // Inside a sentence nothing is read alone, so this is asked of the block that holds it.
  if (element(node) && inline.has(node.tagName) && !alone(node)) return;
  for (const nodes of runs) {
    const said = nodes.filter((n) => worded(text(n)));
    // One element that holds all the words is read by itself, so its wrapping is in no key.
    if (said.length && !(said.length === 1 && element(said[0]))) yield sentence(nodes, children, node);
  }
}

/** Whether an inline element holds all the words of the block it stands in. */
function alone(node) {
  const { parentNode: parent } = node;
  if (!parent || !parent.childNodes) return true;
  if (blocks(node)) return true;
  const all = (parent.content ?? parent).childNodes;
  let [from, to] = [all.indexOf(node), all.indexOf(node)];
  const joined = (n) => n && (n.nodeName === '#text' || (element(n) && inline.has(n.tagName) && !blocks(n)));
  while (joined(all[from - 1])) from -= 1;
  while (joined(all[to + 1])) to += 1;
  if (all.slice(from, to + 1).some((n) => n !== node && worded(text(n)))) return false;
  return !inline.has(parent.tagName) || alone(parent);
}

/**
 * The document in the language of `catalogue`, changed in place. `lost` gets every key without a
 * translation, `used` every key that was looked up.
 */
export function speak(document, catalogue, { lost, used }) {
  for (const { key, put } of [...sentences(document)]) {
    used.add(key);
    if (catalogue[key] === undefined) lost.add(key); else put(catalogue[key]);
  }
  return document;
}

/** Every element of a document, for whoever changes attributes. */
export function* elements(node) {
  for (const child of inside(node)) { if (element(child)) yield child; yield* elements(child); }
}

/** A translation holds exactly the places of its key, so that no link and no number is lost. */
export function unfaithful(catalogue) {
  const places = (said) => [...said.matchAll(/<(\d+)>|\{(\d+)\}/g)].map(([m]) => m).sort().join();
  return Object.entries(catalogue).filter(([key, said]) => places(key) !== places(said)).map(([key]) => key);
}
export { parse, serialize };
