// What the scripts of the site say, in the language of the page. The catalogue is loaded only where
// the page is not in English; the build refuses one that lacks a sentence a script can say.
import { filled, keyed, renamed } from '../key.mjs';

const page = globalThis.document?.documentElement;
export const language = page?.lang ?? 'en';
const words = language === 'en' ? {} : await (await fetch(`${page.dataset.root}data/words.json`)).json();

export const number = (n) => n.toLocaleString(language === 'en' ? 'en-US' : language);
/** A sentence with its values at {1}, {2}. */
export const say = (text, ...values) => filled(words[text] ?? text, values.map((v) => (typeof v === 'number' ? number(v) : v)));
/** Whatever a chart was about to write. */
export const translated = (option) => renamed(option, (text) => { const { key, values } = keyed(text); return key in words ? filled(words[key], values) : text; });
