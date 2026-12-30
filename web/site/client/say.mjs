// What a script writes on a page, in the language of the page. A page of another language brings the
// words; {1} is a value, and the first value chooses the form of the word.
import { lang } from './address.mjs';

const words = JSON.parse(document.getElementById('words')?.textContent ?? '{}');
export function say(text, ...values) {
  const found = words[text] ?? text;
  const form = typeof found === 'string' ? found : found[new Intl.PluralRules(lang).select(values[0])];
  return form.replace(/<n(\d)\/>|\{(\d)\}/g, (_, a, b) => { const value = values[(a ?? b) - 1]; return typeof value === 'number' ? value.toLocaleString(lang) : value; });
}
