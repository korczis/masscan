// A finished page as a tree, for whoever reads or changes it after it was written.
import { parse, serialize } from 'parse5';

/** Text that is no words of ours: code, pictures, scripts, and whatever says so itself. */
const closed = new Set(['code', 'pre', 'script', 'style', 'svg', 'kbd', 'canvas']);

export const element = (node) => Boolean(node.tagName);
/** The children of an element; those of a template stand in a document of their own. */
export const inside = (node) => (node.content ?? node).childNodes ?? [];
export const named = (node, name) => node.attrs?.find((x) => x.name === name)?.value;
const silent = (node) => closed.has(node.tagName) || named(node, 'translate') === 'no';
/** The words of a heading, without its code. */
export const text = (node) => (node.nodeName === '#text' ? node.value : silent(node) ? '' : inside(node).map(text).join(''));
export { parse, serialize };
