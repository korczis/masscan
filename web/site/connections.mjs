// How the pages hold together, read from the links they already hold: which pages speak of this one,
// and which stand beside it. Nobody writes a list of related pages, so none can be forgotten.
import { a, css, esc, summary } from './html.mjs';
import { mastheads } from './mastheads.mjs';

/** Each kind of page about one thing: what many of them are called, and the page that lists them. */
const kinds = {
  feature: ['Features', 'features/'], document: ['Documents', 'docs/'], example: ['Examples', 'examples/'], operation: ['Operations', 'operations/'], option: ['Options', 'options/'],
  switch: ['Switches', 'switches/'], suite: ['Test suites', 'tests/'], reason: ['Reasons', 'why/'], reader: ['Readers', 'for/'], word: ['Words', 'learn/'], question: ['Questions', 'questions/'],
  claim: ['Claims', 'claims/'], part: ['Parts of documents', 'docs/'], step: ['Steps', 'tutorial/'], prompt: ['Prompts', 'prompts/'], scene: ['Scenes', 'session/'],
};
/** Stands for the root of the site while the links of a page are read. */
const mark = 'site:/';

/** The links between pages of one thing each, both ways. A link in a <nav> says where, not what. */
export function connections(pages, d) {
  const at = new Map(pages.map((p) => [p.route, p]));
  const out = new Map(pages.map((p) => [p.route, new Set([...`${p.html(mark)}${p.subject ? mastheads[p.kind].figure(p.subject, d, mark) : ''}`.replace(/<nav[\s\S]*?<\/nav>/g, '').matchAll(/href="site:\/([^"?#]*)/g)].map(([, to]) => to).filter((to) => at.has(to) && to !== p.route && kinds[at.get(to).kind]))]));
  const into = new Map(pages.map((p) => [p.route, []]));
  for (const p of pages) for (const to of kinds[p.kind] ? out.get(p.route) : []) into.get(to).push(p.route);
  return { pages, at, out, into };
}

/** Pages of one thing that no other such page speaks of, and that lead to no other. */
export const islands = ({ pages, out, into }) => pages.filter((p) => kinds[p.kind] && !out.get(p.route).size && !into.get(p.route).length).map((p) => `the page ${p.route} is an island: it leads to no other subject and none leads to it`);

const most = 12;
/** What stands under a page of one thing: who speaks of it and is not named on it, and its neighbours. */
export function neighbours({ pages, at, out, into }, p) {
  if (!kinds[p.kind]) return '';
  const root = '../'.repeat(p.route.split('/').length - 1);
  const link = (route) => `<li>${a(root + route, esc(at.get(route).title), 'button')}</li>`;
  const spoken = Object.entries(Object.groupBy(into.get(p.route).filter((from) => !out.get(p.route).has(from)), (from) => at.get(from).kind));
  // Beside a part of a document stand the other parts of that document, not those of the next one.
  const within = (x) => x.trail?.at(-1)?.[0];
  const row = pages.filter((x) => x.kind === p.kind && within(x) === within(p));
  const i = row.indexOf(p);
  const [before, next] = [row[i - 1], row[i + 1]];
  const way = (x, text) => (x ? `<a href="${root}${x.route}" class="${css.card} group flex min-h-11 flex-col hover:border-brand focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium"><span class="text-sm text-body">${text}</span><span class="wrap-anywhere font-semibold text-heading group-hover:text-fg-brand">${esc(x.title)}</span></a>` : '');
  return `${spoken.length ? `<section class="mt-12"><h2 class="${css.h2}" id="mentions">${a('#mentions', 'Where it is mentioned', 'lead')}</h2>${spoken.map(([kind, all]) => `<div class="mb-4"><h3 class="mb-2 text-base font-semibold text-heading">${a(root + kinds[kind][1], kinds[kind][0], 'lead')}</h3><ul class="flex flex-wrap gap-2">${all.slice(0, most).map(link).join('')}</ul>${all.length > most ? `<details class="mt-2">${summary(`${all.length - most} more`)}<ul class="mt-2 flex flex-wrap gap-2">${all.slice(most).map(link).join('')}</ul></details>` : ''}</div>`).join('')}</section>` : ''}
${p.kind === 'feature' ? '' : `<nav class="mt-12 grid gap-4 border-t border-default pt-8 sm:grid-cols-2" aria-label="${kinds[p.kind][0]}">${way(before, 'Before it')}${way(next, 'After it')}</nav>`}`;
}
