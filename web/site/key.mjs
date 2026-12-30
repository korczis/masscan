// How a sentence is looked up, the same when the site is built and in the reader's browser: what
// stays as it is in every language becomes {1}, {2}, and the rest is the key of the catalogue.

/** A name of an option in its title, a switch, a name of the contract or of a file, a number. */
const constant = /(?<=^Option )[\w-]+$|(?<![\w-])--[a-z][\w-]*|\b[a-z]+[.][a-z_]{2,}\b|\d[\d,.]*\d|\d/g;
const [open, close] = ['\u2774', '\u2775'];

/** The words without the constants, which go into `values`. Braces of the text are not places. */
export const keyed = (words, values = []) => ({ key: words.replace(/[{}]/g, (c) => (c === '{' ? open : close)).replace(constant, (n) => `{${values.push(n)}}`), values });
export const unbraced = (words) => words.replaceAll(open, '{').replaceAll(close, '}');

/** A number as the language writes it: 32,768 and 97.8 % are 32 768 and 97,8 % in Czech. */
export const local = (value, after = '') => (/^\d{1,3}(,\d{3})+$/.test(value) ? value.replaceAll(',', '\u00a0') : /^\d+\.\d+$/.test(value) && /^\s?(%|ms\b|milli)/.test(after) ? value.replace('.', ',') : value);

/** The words of a translation with the constants back in their places. */
export const filled = (said, values) => unbraced(said.replace(/\{(\d+)\}/g, (_, n, at) => local(String(values[n - 1]), said.slice(at + n.length + 2))));

/** Every string a chart or a data file shows, replaced in place. */
const shown = new Set(['title', 'lead', 'label', 'about', 'says', 'description', 'what', 'text', 'name', 'source', 'target']);
export function renamed(value, turn, under = '') {
  if (typeof value === 'string') return shown.has(under) || under === 'data' ? turn(value, under) : value;
  if (Array.isArray(value)) return value.map((v) => renamed(v, turn, typeof v === 'string' ? under : ''));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, v]) => [name, renamed(v, turn, name)]));
  return value;
}
