// What a script writes on a page, in the language of the page. A page of another language brings the
// words; {1} is a value, and the first value chooses the form of the word. A number is written as
// the language writes it, and a text that holds one is left as it is. Without a page it is English.
const page = globalThis.document;
const words = JSON.parse(page?.getElementById('words')?.textContent ?? '{}');
const lang = page?.documentElement.lang ?? 'en';

/** A number as the language writes it, with every digit it has. */
export const count = (n) => n.toLocaleString(lang, { maximumFractionDigits: 20 });
/** Marks a text that is said later, by the one who shows it. */
export const phrase = (text) => text;

export function say(text, ...values) {
  const found = words[text] ?? text;
  const form = typeof found === 'string' ? found : found[new Intl.PluralRules(lang).select(Number(values[0]))];
  return form.replace(/<n(\d)\/>|\{(\d)\}/g, (_, a, b) => { const value = values[(a ?? b) - 1]; return typeof value === 'number' ? count(value) : value; });
}
